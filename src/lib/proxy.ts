// Data layer for CheckFirst (original code).
//
// On-chain reads go through the existing Cloudflare Worker proxy — the
// API key lives server-side as a Worker secret and is NEVER in this
// bundle. Public RPC / DexScreener / Jupiter are only fallbacks or
// public endpoints that need no key at all.

import {
  USDC_DECIMALS,
  assessSell,
  parseQuote,
  type Quote,
  type SellReport,
} from './sellquote';
import { cacheGet, cachePeek, cacheSet, cached } from './cache';
import {
  readApprovalAnswers,
  readApprovalEntry,
  type ApprovalRead,
} from './approvalread';
import {
  abortError,
  canRetry,
  classifyFailure,
  isAbort,
  timeoutSignal,
  withBackoff,
  type FailureKind,
} from './net';
import { supplyFromMint } from './supply';

export const PROXY_URL = 'https://rugradar-proxy.dadapy04.workers.dev';
const PROXY_RPC = `${PROXY_URL}/rpc`;
/** Public RPCs, tried in order when the proxy cannot answer. Two, because one
 *  busy endpoint should not be the end of a check. */
const PUBLIC_RPCS = [
  'https://solana-rpc.publicnode.com',
  'https://api.mainnet-beta.solana.com',
  'https://solana.drpc.org',
];
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

/** How long a read stays usable. Two minutes: fresh enough that a re-check
 *  shows a real move, short enough that nothing is badly stale. The score is
 *  always recomputed from these reads — it is never itself cached. */
export const CACHE_TTL_MS = 120_000;

export interface ReadOptions {
  /** Skip the cache: the user asked to check again, so read live. */
  fresh?: boolean;
  /** The user's cancel signal, so a new input can drop the old requests. */
  signal?: AbortSignal | null;
}

/** One JSON-RPC call to one endpoint, with its own timeout. A timeout is
 *  reported as a timeout (so it is retried) and only a real cancellation is
 *  reported as an abort.
 *
 *  `plain` sends the JSON with Content-Type text/plain: a browser then skips
 *  the CORS preflight entirely, which is why a public RPC that refuses an
 *  OPTIONS request can still answer the POST. The body is JSON either way. */
async function rpcCall<T>(
  endpoint: string,
  method: string,
  params: unknown[],
  signal?: AbortSignal | null,
  plain = false,
): Promise<T> {
  const { signal: timed, done } = timeoutSignal(10_000, signal);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': plain ? 'text/plain' : 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: timed,
    });
    if (!res.ok) throw new Error(`RPC HTTP ${res.status}`);
    const json = (await res.json()) as { result?: T; error?: { message?: string } };
    if (json.error) throw new Error(json.error.message ?? 'RPC error');
    if (json.result == null) throw new Error('Empty RPC result');
    return json.result;
  } catch (err) {
    if (isAbort(err)) {
      if (signal?.aborted === true) throw abortError();
      throw new Error('The RPC endpoint took too long to answer.');
    }
    throw err;
  } finally {
    done();
  }
}

/** JSON-RPC through the proxy first, then each public RPC in turn. Each
 *  endpoint gets its own retry with exponential backoff, so a 429 is waited
 *  out before the next one is tried. An answer that will not change — "this
 *  is not a token mint" — is never retried and never sent anywhere else. */
export async function rpcProxyFirst<T>(
  method: string,
  params: unknown[],
  opts: ReadOptions = {},
): Promise<T> {
  let lastError: unknown = null;
  for (const endpoint of [PROXY_RPC, ...PUBLIC_RPCS]) {
    try {
      return await withBackoff(() => rpcCall<T>(endpoint, method, params, opts.signal), {
        attempts: 3,
        signal: opts.signal ?? null,
      });
    } catch (err) {
      lastError = err;
      if (isAbort(err) || !canRetry(err)) throw err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('The RPC endpoints did not answer.');
}

/** The AI Worker also relays a small JSON-RPC allowlist server-side: a Worker
 *  has no CORS to satisfy, so getTokenAccountsByOwner works there even though
 *  a browser cannot call it on a public RPC. */
const AI_RPC = 'https://cekdulu-ai.dadapy04.workers.dev/rpc';

interface WalletEndpoint {
  url: string;
  /** A public endpoint gets both bodies: JSON (what an RPC expects) and
   *  text/plain (which skips the browser's CORS preflight). A Worker route
   *  only takes JSON. */
  plainToo: boolean;
}

/** Where a wallet read may go, in order. The Worker routes come first: a
 *  browser cannot read a wallet's token accounts from most public RPCs — they
 *  refuse the method, the origin, or the preflight — while a Worker has no
 *  CORS at all. The public endpoints are the last resort. */
const WALLET_ENDPOINTS: WalletEndpoint[] = [
  { url: PROXY_RPC, plainToo: false },
  { url: AI_RPC, plainToo: false },
  ...PUBLIC_RPCS.map((url) => ({ url, plainToo: true })),
];

async function walletAccounts(
  owner: string,
  programId: string,
  opts: ReadOptions,
  failures: string[],
  /** Routes that refused this wallet read during one check: both token
   *  programs read the same route, so it is not paid twice in one run. It is
   *  never kept across runs — Retry must really try again. */
  blocked: Set<string>,
): Promise<WalletToken[] | null> {
  const key = `wallet:${owner}:${programId}`;
  if (opts.fresh !== true) {
    const hit = cacheGet<WalletToken[]>(key, CACHE_TTL_MS);
    if (hit != null) return hit;
  }
  for (const endpoint of WALLET_ENDPOINTS) {
    if (blocked.has(endpoint.url)) continue;
    const variants = endpoint.plainToo ? [false, true] : [false];
    let refused = true;
    for (const plain of variants) {
      try {
        const res = await withBackoff(
          () =>
            rpcCall<{ value?: unknown[] }>(
              endpoint.url,
              'getTokenAccountsByOwner',
              [owner, { programId }, { encoding: 'jsonParsed', commitment: 'confirmed' }],
              opts.signal,
              plain,
            ),
          { attempts: 1, signal: opts.signal ?? null },
        );
        const tokens = parseWalletAccounts(res?.value ?? []);
        cacheSet(key, tokens);
        return tokens;
      } catch (err) {
        if (isAbort(err)) return null;
        const kind = classifyFailure(err);
        if (kind !== 'client') refused = false;
        const suffix = endpoint.plainToo && plain ? ' (text/plain body)' : '';
        failures.push(`${hostOf(endpoint.url)}: ${reasonText(err, kind)}${suffix}`);
        // A preflight rejection is not the endpoint's own answer: the plain
        // body still gets its turn.
      }
    }
    if (refused) blocked.add(endpoint.url);
  }
  return null;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function reasonText(err: unknown, kind: FailureKind): string {
  const msg = err instanceof Error ? err.message : '';
  if (kind === 'client') return msg !== '' ? msg : 'refused the request';
  if (kind === 'rate-limit') return 'rate-limited (429)';
  if (kind === 'timeout') return 'timed out';
  if (kind === 'network') return 'blocked by the browser (no CORS)';
  if (kind === 'server') return msg !== '' ? msg : 'server error';
  return msg !== '' ? msg : 'did not answer';
}

/** A cached JSON-RPC read: the same call repeats only after the TTL. */
async function rpcRead<T>(
  method: string,
  params: unknown[],
  key: string,
  opts: ReadOptions = {},
): Promise<T> {
  const value = await cached<T>(
    key,
    CACHE_TTL_MS,
    () => rpcProxyFirst<T>(method, params, opts),
    opts.fresh === true,
  );
  if (value == null) throw new Error('The RPC endpoints did not answer.');
  return value;
}

// ---------- Mint account ----------

export interface MintInfo {
  decimals: number;
  supplyUi: number;
  /** The mint's own supply in base units, as getTokenSupply would answer it.
   *  It is the same account field, so a second read is never needed — which
   *  is one fewer request on a public RPC. Empty when unreadable. */
  supplyRaw: string;
  mintAuthorityRevoked: boolean;
  freezeAuthorityRevoked: boolean;
  /** The wallet that may still mint, when the authority is active. The
   *  deeper checks use it as the creator's address. */
  mintAuthority: string | null;
  freezeAuthority: string | null;
}

type JsonParsedAccount = {
  value: {
    data:
      | {
          parsed: {
            info: {
              decimals?: number;
              supply?: string;
              mintAuthority?: string | null;
              freezeAuthority?: string | null;
            };
            type: string;
          };
          program: string;
          space: number;
        }
      | [string, string];
  } | null;
};

export async function readMint(mint: string, opts: ReadOptions = {}): Promise<MintInfo> {
  const res = await rpcRead<JsonParsedAccount>(
    'getAccountInfo',
    [mint, { encoding: 'jsonParsed', commitment: 'confirmed' }],
    `acct-json:${mint}`,
    opts,
  );
  if (res.value == null) throw new Error('This address is not a Solana account (mint not found).');
  const data = res.value.data;
  if (Array.isArray(data) || data.parsed?.type !== 'mint') {
    throw new Error('This address exists, but it is not a token mint.');
  }
  const info = data.parsed.info;
  if (info?.decimals == null || info?.supply == null) {
    throw new Error('This address exists, but it is not a token mint.');
  }
  const supplyRaw = supplyFromMint(info.supply);
  return {
    decimals: info.decimals,
    supplyUi: Number(info.supply) / 10 ** info.decimals,
    supplyRaw: supplyRaw != null ? supplyRaw.toString() : '',
    mintAuthorityRevoked: info.mintAuthority == null,
    freezeAuthorityRevoked: info.freezeAuthority == null,
    mintAuthority: info.mintAuthority ?? null,
    freezeAuthority: info.freezeAuthority ?? null,
  };
}

/** Raw (base64) account bytes + owner program. Used for Token-2022
 *  extension parsing and AMM pool-state reads. */
export async function fetchRawAccount(
  address: string,
  opts: ReadOptions = {},
): Promise<{ data: Uint8Array; owner: string } | null> {
  const res = await rpcRead<{
    value: { data: [string, string]; owner: string } | null;
  }>(
    'getAccountInfo',
    [address, { encoding: 'base64', commitment: 'confirmed' }],
    `acct-b64:${address}`,
    opts,
  );
  if (res.value == null) return null;
  const [b64] = res.value.data;
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { data: bytes, owner: res.value.owner };
}

/** The mint a token account holds (jsonParsed). Used to verify a pool
 *  vault really holds the scanned token before excluding it. */
export async function getTokenAccountMint(
  address: string,
  opts: ReadOptions = {},
): Promise<string | null> {
  try {
    const res = await rpcRead<JsonParsedAccount>(
      'getAccountInfo',
      [address, { encoding: 'jsonParsed', commitment: 'confirmed' }],
      `acct-json:${address}`,
      opts,
    );
    const data = res.value?.data;
    if (data == null || Array.isArray(data)) return null;
    return (data.parsed.info as { mint?: string }).mint ?? null;
  } catch {
    return null;
  }
}

// ---------- Holders ----------

export interface LargestAccount {
  address: string;
  amount: bigint;
}

export async function getLargestAccounts(
  mint: string,
  opts: ReadOptions = {},
): Promise<LargestAccount[] | null> {
  try {
    const result = await rpcRead<{ value: { address: string; amount: string }[] }>(
      'getTokenLargestAccounts',
      [mint, { commitment: 'confirmed' }],
      `largest:${mint}`,
      opts,
    );
    return result.value.map((a) => ({ address: a.address, amount: BigInt(a.amount) }));
  } catch {
    return null;
  }
}

export async function getTokenSupplyRaw(
  mint: string,
  opts: ReadOptions = {},
): Promise<bigint | null> {
  try {
    const result = await rpcRead<{ value: { amount: string } }>(
      'getTokenSupply',
      [mint, { commitment: 'confirmed' }],
      `supply:${mint}`,
      opts,
    );
    return BigInt(result.value.amount);
  } catch {
    return null;
  }
}

// ---------- DexScreener (public, CORS-open, no key) ----------

export interface DexPair {
  pairAddress: string;
  dexId: string;
  /** True when the scanned mint is this pair's base token. A pair where the
   *  mint is only the quote token reports the OTHER token's name, price and
   *  market cap, so those fields must not be attributed to the mint. */
  mintIsBase: boolean;
  baseToken: { address: string; name: string; symbol: string };
  quoteToken: { address: string };
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  marketCapUsd: number | null;
  priceUsd: number | null;
  priceChange24hPct: number | null;
  txns24hBuys: number | null;
  txns24hSells: number | null;
  pairCreatedAt: number | null;
  imageUrl: string | null;
}

/** The pair data for a mint, cached for two minutes. */
export async function fetchDexPair(mint: string, opts: ReadOptions = {}): Promise<DexPair | null> {
  return cached<DexPair>(
    `dex:${mint}`,
    CACHE_TTL_MS,
    () => fetchDexPairLive(mint),
    opts.fresh === true,
  );
}

async function fetchDexPairLive(mint: string): Promise<DexPair | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${mint}`, {
      headers: { Accept: 'application/json' },
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`DexScreener HTTP ${res.status}`);
    const json = (await res.json()) as { pairs?: Record<string, unknown>[] };
    const all = (json.pairs ?? []) as unknown as {
      pairAddress: string;
      dexId: string;
      baseToken?: { address: string; name: string; symbol: string };
      quoteToken?: { address: string };
      liquidity?: { usd?: number };
      volume?: { h24?: number };
      marketCap?: number;
      fdv?: number;
      priceUsd?: string;
      priceChange?: { h24?: number };
      txns?: { h24?: { buys?: number; sells?: number } };
      pairCreatedAt?: number;
      info?: { imageUrl?: string };
    }[];
    // Keep pairs with USD liquidity, plus bonding-curve pairs (Pump.fun /
    // Moonshot) which report no liquidity.usd at all.
    const bonding = new Set(['pumpfun', 'moonshot']);
    const pairs = all.filter(
      (p) => p.liquidity?.usd != null || bonding.has(p.dexId ?? ''),
    );
    if (pairs.length === 0) return null;
    pairs.sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0));
    // Prefer the deepest pair where this mint is the base token. Falling
    // back to a quote-side pair keeps its liquidity, volume and age (pair
    // level, still valid) but marks it, so the caller never shows the
    // other token's identity as this token's.
    const asBase = pairs.find((p) => p.baseToken?.address === mint);
    const asQuote = pairs.find((p) => p.quoteToken?.address === mint);
    const raw = asBase ?? asQuote;
    if (raw == null) return null;
    return {
      pairAddress: raw.pairAddress,
      dexId: raw.dexId,
      mintIsBase: asBase != null,
      baseToken: raw.baseToken ?? { address: mint, name: 'Unknown', symbol: '???' },
      quoteToken: raw.quoteToken ?? { address: '' },
      liquidityUsd: raw.liquidity?.usd ?? null,
      volume24hUsd: raw.volume?.h24 ?? null,
      marketCapUsd: raw.marketCap ?? raw.fdv ?? null,
      priceUsd: raw.priceUsd != null ? Number(raw.priceUsd) : null,
      priceChange24hPct: raw.priceChange?.h24 ?? null,
      txns24hBuys: raw.txns?.h24?.buys ?? null,
      txns24hSells: raw.txns?.h24?.sells ?? null,
      pairCreatedAt: raw.pairCreatedAt ?? null,
      imageUrl: raw.info?.imageUrl ?? null,
    };
  } finally {
    clearTimeout(timer);
  }
}

// ---------- RugCheck (via proxy, informational only) ----------

export interface RugCheckInfo {
  score: number | null;
  riskNames: string[];
  lockerPct: number | null;
}

export async function fetchRugCheck(
  mint: string,
  opts: ReadOptions = {},
): Promise<RugCheckInfo | null> {
  return cached<RugCheckInfo>(
    `rugcheck:${mint}`,
    CACHE_TTL_MS,
    () => fetchRugCheckLive(mint),
    opts.fresh === true,
  );
}

async function fetchRugCheckLive(mint: string): Promise<RugCheckInfo | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(`${PROXY_URL}/rugcheck/${mint}`, {
      headers: { Accept: 'application/json' },
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      score?: number;
      risks?: { name?: string }[];
      lockers?: Record<string, { pct?: number }>;
    };
    let lockerPct: number | null = null;
    if (json.lockers) {
      let sum = 0;
      let seen = false;
      for (const v of Object.values(json.lockers)) {
        if (v?.pct != null) {
          sum += v.pct;
          seen = true;
        }
      }
      lockerPct = seen ? sum : null;
    }
    return {
      score: json.score ?? null,
      riskNames: (json.risks ?? []).map((r) => r.name ?? '').filter(Boolean),
      lockerPct,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// ---------- Jupiter quotes: the sell simulation (via proxy, read-only) ----------

/** Size of the simulated buy. A quote costs nothing — no trade is ever
 *  signed or sent, not even a test one. */
const TEST_BUY_USD = 1;
const TEST_BUY_RAW = BigInt(TEST_BUY_USD) * 10n ** BigInt(USDC_DECIMALS);
/** Tokens to try selling when the buy direction gave no quote at all. */
/** Tokens the sell side is quoted for when the buy quote came back empty. */
export const FALLBACK_SELL_TOKENS = 100;

/** One read-only Jupiter quote. Null means "no usable quote", and the caller
 *  must treat that as unknown — never as "cannot sell". */
export async function fetchJupiterQuote(
  inputMint: string,
  outputMint: string,
  amount: bigint,
  slippageBps = 50,
  opts: ReadOptions = {},
): Promise<Quote | null> {
  if (amount <= 0n) return null;
  return cached<Quote>(
    `quote:${inputMint}:${outputMint}:${amount.toString()}:${slippageBps}`,
    CACHE_TTL_MS,
    () => fetchJupiterQuoteLive(inputMint, outputMint, amount, slippageBps),
    opts.fresh === true,
  );
}

async function fetchJupiterQuoteLive(
  inputMint: string,
  outputMint: string,
  amount: bigint,
  slippageBps: number,
): Promise<Quote | null> {
  const url =
    `${PROXY_URL}/jupiter/quote?inputMint=${inputMint}` +
    `&outputMint=${outputMint}&amount=${amount.toString()}&slippageBps=${slippageBps}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: ctrl.signal });
    if (!res.ok) return null;
    return parseQuote(await res.json());
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** The sell simulation, in two quotes: buy a small USDC amount, then sell
 *  exactly the tokens that buy would have returned. Nothing is executed. */
export async function simulateSell(
  mint: string,
  decimals: number,
  opts: ReadOptions = {},
): Promise<SellReport> {
  const buy = await fetchJupiterQuote(USDC_MINT, mint, TEST_BUY_RAW, 50, opts);
  // Without a buy quote, still ask the sell side for a fixed token amount:
  // a working token→USDC route must not be called unknown just because the
  // USDC→token direction failed.
  const fallback =
    Number.isInteger(decimals) && decimals >= 0 && decimals <= 18
      ? BigInt(Math.floor(FALLBACK_SELL_TOKENS * 10 ** decimals))
      : 0n;
  const sellAmount = buy != null ? buy.outAmount : fallback;
  const sell = await fetchJupiterQuote(mint, USDC_MINT, sellAmount, 50, opts);
  return assessSell({ testUsd: TEST_BUY_USD, decimals, buy, sell });
}

// ---------- Signatures, transactions and wallet accounts ----------
//
// The deeper token checks (bundles, creator history, the LP lock proof) need
// more than the four reads the score uses. Everything here is best-effort:
// null means "could not read", and every caller says so on screen instead of
// inventing an answer.

export interface SignatureInfo {
  signature: string;
  blockTime: number | null;
}

/** Signatures of an address, newest first, or null when they cannot be read. */
export async function getSignatures(
  address: string,
  limit = 60,
  opts: ReadOptions = {},
): Promise<SignatureInfo[] | null> {
  try {
    const rows = await rpcRead<{ signature?: string; blockTime?: number | null }[]>(
      'getSignaturesForAddress',
      [address, { limit, commitment: 'confirmed' }],
      `sigs:${address}:${limit}`,
      opts,
    );
    const out: SignatureInfo[] = [];
    for (const row of rows) {
      if (typeof row?.signature === 'string') {
        out.push({ signature: row.signature, blockTime: row.blockTime ?? null });
      }
    }
    return out;
  } catch {
    return null;
  }
}

/** The oldest signature an address has, and whether that really is its
 *  beginning: only a page that was not full means genesis was reached. */
export async function getOldestActivity(
  address: string,
  limit = 60,
  opts: ReadOptions = {},
): Promise<{ signature: string; blockTime: number | null; complete: boolean } | null> {
  const rows = await getSignatures(address, limit, opts);
  if (rows == null || rows.length === 0) return null;
  const oldest = rows[rows.length - 1];
  return { signature: oldest.signature, blockTime: oldest.blockTime, complete: rows.length < limit };
}

/** The wallet that controls a token account. */
export async function getTokenAccountOwner(
  address: string,
  opts: ReadOptions = {},
): Promise<string | null> {
  try {
    const res = await rpcRead<JsonParsedAccount>(
      'getAccountInfo',
      [address, { encoding: 'jsonParsed', commitment: 'confirmed' }],
      `acct-json:${address}`,
      opts,
    );
    const data = res.value?.data;
    if (data == null || Array.isArray(data)) return null;
    const owner = (data.parsed.info as { owner?: string }).owner;
    return typeof owner === 'string' ? owner : null;
  } catch {
    return null;
  }
}

/** Raw amount a token account holds, or null. */
export async function getAccountAmountRaw(
  address: string,
  opts: ReadOptions = {},
): Promise<bigint | null> {
  try {
    const res = await rpcRead<JsonParsedAccount>(
      'getAccountInfo',
      [address, { encoding: 'jsonParsed', commitment: 'confirmed' }],
      `acct-json:${address}`,
      opts,
    );
    const data = res.value?.data;
    if (data == null || Array.isArray(data)) return null;
    const amount = (data.parsed.info as { tokenAmount?: { amount?: string } }).tokenAmount?.amount;
    return typeof amount === 'string' && /^[0-9]+$/.test(amount) ? BigInt(amount) : null;
  } catch {
    return null;
  }
}

export interface TxFacts {
  feePayer: string | null;
  blockTime: number | null;
  /** Mints whose initializeMint instruction is in this transaction. */
  createdMints: string[];
  /** Wallets that sent SOL to the fee payer in this transaction. */
  funders: string[];
}

type ParsedInstruction = { parsed?: { type?: string; info?: Record<string, unknown> } };

/** What one transaction says: who paid, what it created, who funded it. */
export async function getTransactionFacts(
  signature: string,
  opts: ReadOptions = {},
): Promise<TxFacts | null> {
  try {
    const res = await rpcRead<{
      blockTime?: number | null;
      transaction?: {
        message?: { accountKeys?: { pubkey?: string; signer?: boolean }[]; instructions?: unknown[] };
      };
      meta?: { innerInstructions?: { instructions?: unknown[] }[] };
    }>(
      'getTransaction',
      [
        signature,
        { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0, commitment: 'confirmed' },
      ],
      `tx:${signature}`,
      opts,
    );
    const message = res?.transaction?.message;
    const keys = message?.accountKeys ?? [];
    const feePayer = keys.find((k) => k?.signer)?.pubkey ?? keys[0]?.pubkey ?? null;
    const flat: unknown[] = [...(message?.instructions ?? [])];
    for (const inner of res?.meta?.innerInstructions ?? []) {
      flat.push(...(inner?.instructions ?? []));
    }
    const createdMints: string[] = [];
    const funders: string[] = [];
    for (const ix of flat) {
      const parsed = (ix as ParsedInstruction).parsed;
      const info = parsed?.info;
      if (parsed?.type == null || info == null) continue;
      if (parsed.type === 'initializeMint' || parsed.type === 'initializeMint2') {
        if (typeof info.mint === 'string') createdMints.push(info.mint);
      } else if (parsed.type === 'transfer' && feePayer != null && info.destination === feePayer) {
        if (typeof info.source === 'string') funders.push(info.source);
      }
    }
    return { feePayer, blockTime: res?.blockTime ?? null, createdMints, funders };
  } catch {
    return null;
  }
}

export interface WalletToken {
  mint: string;
  /** Whole tokens, from the account's own decimals. */
  amount: number;
  /** The balance in base units, exactly as the RPC or Jupiter answered it —
   *  null when the answer carried no usable raw amount. It is what the
   *  approval comparison uses, so a balance past 2^53 still compares
   *  exactly instead of through a rounded float. */
  amountRaw: string | null;
  /** An address this account has been approved for (an SPL delegate). */
  delegate: string | null;
  /** How much the delegate may move, in whole tokens; null with a delegate
   *  means it was approved for everything. */
  delegatedAmount: number | null;
  /** The delegated amount in base units, exactly as the RPC answered it —
   *  null when no approval was read, or the amount was unparseable. */
  delegatedRaw: string | null;
  /** True when another address can close the account and take its rent. */
  closable: boolean;
  /** The token accounts behind this token, for the approval reads. */
  accounts: string[];
}

/** A wallet's token accounts, the approvals read for them, and what could not
 *  be read. */
export interface WalletTokensRead {
  tokens: WalletToken[];
  /** How old the holdings list is when the live read failed, else null. */
  staleAgeMs: number | null;
  /** One short line per route that refused the wallet read, for "Why?". */
  failures: string[];
  /** True when nothing answered and nothing was remembered. */
  failed: boolean;
  /** How many tokens got their approvals read, and how many did not. */
  approvals: { read: number; unverified: number };
}

const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';

/** A holdings list this old still beats "cannot check" — as long as the card
 *  says how old it is, so a balance that moved since is visible. */
const STALE_TTL_MS = 10 * 60_000;

function mergeToken(map: Map<string, WalletToken>, token: WalletToken): void {
  const existing = map.get(token.mint);
  if (existing == null) {
    map.set(token.mint, { ...token, accounts: [...token.accounts] });
    return;
  }
  existing.amount += token.amount;
  // The merged raw balance is the exact sum, so the approval comparison
  // stays exact even when two accounts hold the same mint.
  existing.amountRaw =
    existing.amountRaw != null && token.amountRaw != null
      ? (BigInt(existing.amountRaw) + BigInt(token.amountRaw)).toString()
      : null;
  if (existing.delegate == null && token.delegate != null) {
    existing.delegate = token.delegate;
    existing.delegatedAmount = token.delegatedAmount;
    existing.delegatedRaw = token.delegatedRaw;
  }
  existing.closable = existing.closable || token.closable;
  for (const account of token.accounts) {
    if (!existing.accounts.includes(account)) existing.accounts.push(account);
  }
}

/** One token account, as a token with its approval. Null when the entry does
 *  not carry a balance (a zero balance is not a holding, and a delegate on an
 *  empty account cannot move anything). */
function parseWalletAccount(entry: unknown): WalletToken | null {
  const accountAddress = (entry as { pubkey?: string })?.pubkey;
  const info = (
    entry as {
      account?: {
        data?: {
          parsed?: {
            info?: {
              mint?: string;
              owner?: string;
              delegate?: string;
              closeAuthority?: string;
              tokenAmount?: { amount?: string; decimals?: number };
              delegatedAmount?: { amount?: string };
            };
          };
        };
      };
    }
  )?.account?.data?.parsed?.info;
  const mint = info?.mint;
  const raw = info?.tokenAmount?.amount;
  const decimals = info?.tokenAmount?.decimals;
  if (typeof mint !== 'string' || typeof raw !== 'string') return null;
  if (typeof decimals !== 'number' || !/^[0-9]+$/.test(raw)) return null;
  const amount = Number(raw) / 10 ** decimals;
  if (!(amount > 0)) return null;

  const delegate = typeof info?.delegate === 'string' ? info.delegate : null;
  const delegatedRaw = info?.delegatedAmount?.amount;
  const delegatedAmount =
    typeof delegatedRaw === 'string' && /^[0-9]+$/.test(delegatedRaw)
      ? Number(delegatedRaw) / 10 ** decimals
      : null;
  const closeAuthority = typeof info?.closeAuthority === 'string' ? info.closeAuthority : null;
  const accountOwner = typeof info?.owner === 'string' ? info.owner : null;
  const closable = closeAuthority != null && closeAuthority !== accountOwner;
  const accounts = typeof accountAddress === 'string' ? [accountAddress] : [];
  return {
    mint,
    amount,
    amountRaw: raw,
    delegate,
    delegatedAmount,
    delegatedRaw:
      delegate != null && typeof delegatedRaw === 'string' && /^[0-9]+$/.test(delegatedRaw)
        ? delegatedRaw
        : null,
    closable,
    accounts,
  };
}

function parseWalletAccounts(entries: unknown[]): WalletToken[] {
  const merged = new Map<string, WalletToken>();
  for (const entry of entries) {
    const token = parseWalletAccount(entry);
    if (token != null) mergeToken(merged, token);
  }
  return [...merged.values()];
}

// ---------- Jupiter holdings: the route a browser can actually call ----------
//
// getTokenAccountsByOwner has no route a browser can use today: the RPC proxy's
// allowlist does not have it, the AI Worker relay needs a redeploy, and every
// public RPC refuses the method or the origin. Jupiter's own holdings endpoint
// is keyless and made for a browser, and it answers a whole wallet in one
// request. It carries the token accounts and balances but no approvals, so the
// approvals are read afterwards for the largest ones and everything else is
// reported as unverified — never as "nothing can move them".

const JUPITER_HOLDINGS = [
  'https://lite-api.jup.ag/ultra/v1/holdings/',
  'https://api.jup.ag/ultra/v1/holdings/',
];

/** How many token accounts get their approvals read when only the single read
 *  is available: a wallet usually holds well under this, and the rest are said
 *  to be unverified instead of being called safe. */
export const APPROVAL_LIMIT = 25;
/** How many accounts one getMultipleAccounts request reads (the RPC maximum),
 *  and the most this check reads in total: 200 accounts covers every wallet a
 *  phone user has, in two requests. */
const APPROVAL_BATCH = 100;
const APPROVAL_TOTAL = 200;
/** How many single approval reads are in flight at once: four keeps a public RPC
 *  happy while still finishing a wallet in a couple of seconds. */
const APPROVAL_CONCURRENCY = 4;

interface JupiterHoldingEntry {
  account?: string;
  amount?: string;
  /** Jupiter's own human amount — the figure the answer already divided. */
  uiAmount?: number | null;
  uiAmountString?: string;
  decimals?: number;
}

function parseJupiterHolding(mint: string, entry: JupiterHoldingEntry): WalletToken | null {
  const raw = entry.amount;
  const decimals = entry.decimals;
  // Jupiter's own human amount wins: it already applied the token's decimals,
  // and a missing decimals field would otherwise leave the raw integer as if
  // the token had none — a balance a million times too big.
  let amount: number | null = null;
  if (typeof entry.uiAmount === 'number' && Number.isFinite(entry.uiAmount)) {
    amount = entry.uiAmount;
  } else if (
    typeof raw === 'string' &&
    typeof decimals === 'number' &&
    /^[0-9]+$/.test(raw)
  ) {
    amount = Number(raw) / 10 ** decimals;
  }
  if (amount == null || !(amount > 0)) return null;
  const account = typeof entry.account === 'string' ? entry.account : null;
  return {
    mint,
    amount,
    amountRaw:
      typeof raw === 'string' && /^[0-9]+$/.test(raw) ? raw : null,
    delegate: null,
    delegatedAmount: null,
    delegatedRaw: null,
    closable: false,
    accounts: account != null ? [account] : [],
  };
}

async function jupiterHoldings(
  owner: string,
  opts: ReadOptions,
  failures: string[],
): Promise<WalletToken[] | null> {
  const key = `wallet:${owner}:jupiter`;
  if (opts.fresh !== true) {
    const hit = cacheGet<WalletToken[]>(key, CACHE_TTL_MS);
    if (hit != null) return hit;
  }
  for (const base of JUPITER_HOLDINGS) {
    const { signal: timed, done } = timeoutSignal(12_000, opts.signal ?? null);
    try {
      const res = await fetch(base + owner, {
        headers: { Accept: 'application/json' },
        signal: timed,
      });
      if (!res.ok) {
        failures.push(`${hostOf(base)}: RPC HTTP ${res.status}`);
        continue;
      }
      const json = (await res.json()) as { tokens?: Record<string, unknown> };
      if (json?.tokens == null || typeof json.tokens !== 'object') {
        failures.push(`${hostOf(base)}: no holdings in the answer`);
        continue;
      }
      const merged = new Map<string, WalletToken>();
      for (const [mint, entries] of Object.entries(json.tokens)) {
        if (!Array.isArray(entries)) continue;
        for (const entry of entries as JupiterHoldingEntry[]) {
          const token = parseJupiterHolding(mint, entry);
          if (token != null) mergeToken(merged, token);
        }
      }
      // An answer with no token at all is a real answer: the wallet is empty.
      const list = [...merged.values()];
      cacheSet(key, list);
      return list;
    } catch (err) {
      if (isAbort(err)) {
        if (opts.signal?.aborted === true) return null;
        failures.push(`${hostOf(base)}: timed out`);
      } else {
        failures.push(`${hostOf(base)}: ${reasonText(err, classifyFailure(err))}`);
      }
    } finally {
      done();
    }
  }
  return null;
}

/** The approvals on one token account, as jsonParsed answers them. */
async function readApproval(
  address: string,
  opts: ReadOptions,
): Promise<ApprovalRead | null> {
  try {
    const res = await rpcRead<JsonParsedAccount>(
      'getAccountInfo',
      [address, { encoding: 'jsonParsed', commitment: 'confirmed' }],
      `acct-json:${address}`,
      opts,
    );
    return readApprovalEntry(res.value);
  } catch {
    return null;
  }
}

/** The approvals on up to 100 token accounts in ONE request. Null when the
 *  method is refused (a Worker that predates it), so the caller can fall back
 *  to reading them one at a time. */
async function readApprovalsBatch(
  addresses: string[],
  opts: ReadOptions,
): Promise<(ApprovalRead | null)[] | null> {
  try {
    const res = await rpcRead<{ value?: unknown }>(
      'getMultipleAccounts',
      [addresses, { encoding: 'jsonParsed', commitment: 'confirmed' }],
      `accts-json:${addresses.length}:${addresses[0] ?? ''}`,
      opts,
    );
    return readApprovalAnswers(res.value);
  } catch {
    return null;
  }
}

/** Every token account the wallet owns, keyed by its address, with the approval
 *  it carries. One `getTokenAccountsByOwner` per token program answers all of
 *  them at once (jsonParsed carries delegate, delegated amount and close
 *  authority), so a wallet holding 95 tokens is covered by two requests — and
 *  the answer is the same cached read the fallback list already uses, so this
 *  never pays twice. Null when no route answered. */
async function approvalIndex(
  owner: string,
  opts: ReadOptions,
): Promise<Map<string, ApprovalRead> | null> {
  const index = new Map<string, ApprovalRead>();
  const failures: string[] = [];
  const blocked = new Set<string>();
  let answered = false;
  for (const programId of [TOKEN_PROGRAM, TOKEN_2022_PROGRAM]) {
    const tokens = await walletAccounts(owner, programId, opts, failures, blocked);
    if (tokens == null) continue;
    answered = true;
    for (const token of tokens) {
      const approval: ApprovalRead = {
        delegate: token.delegate,
        delegatedAmount: token.delegatedAmount,
        delegatedRaw: token.delegatedRaw,
        closable: token.closable,
      };
      for (const account of token.accounts) index.set(account, approval);
    }
  }
  return answered ? index : null;
}

/** Read the approvals for every token account Jupiter named. Returns how many
 *  tokens got theirs read, and how many did not — an unread approval is
 *  unverified, never "nothing can move it".
 *
 *  Three layers, cheapest first: the whole wallet in one or two requests, then
 *  `getMultipleAccounts` 100 accounts at a time, then one read per account for
 *  the largest few. Whatever none of them reached is counted as unverified. */
async function readApprovals(
  tokens: WalletToken[],
  owner: string,
  opts: ReadOptions,
): Promise<{ read: number; unverified: number }> {
  const readTokens = new Set<WalletToken>();
  /** Accounts whose approval was actually read — per account, not per
   *  token: a mint can have two accounts and only one of them answered. */
  const answeredAccounts = new Set<string>();
  const apply = (token: WalletToken, approval: ApprovalRead, account: string): void => {
    readTokens.add(token);
    answeredAccounts.add(account);
    // First non-null delegate wins: an approval on any account of the mint
    // is the mint's approval, and a later account must not overwrite it
    // with a different delegate — or hide it behind a clean account.
    if (approval.delegate != null && token.delegate == null) {
      token.delegate = approval.delegate;
      token.delegatedAmount = approval.delegatedAmount;
      token.delegatedRaw = approval.delegatedRaw;
    }
    token.closable = token.closable || approval.closable;
  };

  const wholeWallet = await approvalIndex(owner, opts);
  if (wholeWallet != null) {
    for (const token of tokens) {
      // Every account is consulted: stopping at the first entry would miss
      // an approval on a second account of the same mint when the first
      // account is clean.
      for (const account of token.accounts) {
        const approval = wholeWallet.get(account);
        if (approval != null) apply(token, approval, account);
      }
    }
  }

  const missing = (): { token: WalletToken; account: string }[] => {
    const out: { token: WalletToken; account: string }[] = [];
    for (const token of tokens) {
      for (const account of token.accounts) {
        if (answeredAccounts.has(account)) continue;
        if (out.length >= APPROVAL_TOTAL) return out;
        out.push({ token, account });
      }
    }
    return out;
  };

  // Accounts the whole-wallet read did not name: 100 per request.
  const batch = missing();
  for (let start = 0; start < batch.length; start += APPROVAL_BATCH) {
    const slice = batch.slice(start, start + APPROVAL_BATCH);
    const answers = await readApprovalsBatch(
      slice.map((item) => item.account),
      opts,
    );
    if (answers == null) break;
    slice.forEach((item, index) => {
      const approval = answers[index];
      if (approval != null) apply(item.token, approval, item.account);
    });
  }

  // Whatever is still missing: one read per account, the largest first,
  // capped honestly at APPROVAL_LIMIT.
  const queue: { token: WalletToken; account: string }[] = [];
  for (const item of missing()) {
    if (queue.length >= APPROVAL_LIMIT) break;
    queue.push(item);
  }
  let next = 0;
  const lane = async (): Promise<void> => {
    while (next < queue.length) {
      const item = queue[next];
      next += 1;
      const approval = await readApproval(item.account, opts);
      if (approval != null) apply(item.token, approval, item.account);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(APPROVAL_CONCURRENCY, queue.length) }, lane),
  );

  const read = tokens.filter((token) => readTokens.has(token)).length;
  return { read, unverified: tokens.length - read };
}

/** Every token a wallet holds with a non-zero balance, with any approval a
 *  drainer could use. Jupiter's holdings endpoint answers the list; the RPC
 *  routes are the fallback, and the last reading (with its age) is used when
 *  nothing answers, rather than failing the whole check. */
export async function getWalletTokens(
  owner: string,
  opts: ReadOptions = {},
): Promise<WalletTokensRead> {
  const failures: string[] = [];
  const viaJupiter = await jupiterHoldings(owner, opts, failures);
  if (viaJupiter != null) {
    const approvals = await readApprovals(viaJupiter, owner, opts);
    return { tokens: viaJupiter, staleAgeMs: null, failures, failed: false, approvals };
  }

  const blocked = new Set<string>();
  const merged = new Map<string, WalletToken>();
  let answered = false;
  for (const programId of [TOKEN_PROGRAM, TOKEN_2022_PROGRAM]) {
    const tokens = await walletAccounts(owner, programId, opts, failures, blocked);
    if (tokens == null) continue;
    answered = true;
    for (const token of tokens) mergeToken(merged, token);
  }
  if (answered) {
    const tokens = [...merged.values()];
    // An RPC answer already carries each account's approvals.
    return {
      tokens,
      staleAgeMs: null,
      failures,
      failed: false,
      approvals: { read: tokens.length, unverified: 0 },
    };
  }
  // A stop must never be answered from an old list: the user asked to stop.
  if (opts.signal?.aborted === true) {
    return {
      tokens: [],
      staleAgeMs: null,
      failures,
      failed: true,
      approvals: { read: 0, unverified: 0 },
    };
  }

  // The live read failed. The last reading is still this wallet's holdings, as
  // long as the card says how old that reading is.
  let oldest: number | null = null;
  const stale = new Map<string, WalletToken>();
  for (const key of [`wallet:${owner}:jupiter`, `wallet:${owner}:${TOKEN_PROGRAM}`, `wallet:${owner}:${TOKEN_2022_PROGRAM}`]) {
    const peek = cachePeek<WalletToken[]>(key, STALE_TTL_MS);
    if (peek == null) continue;
    if (oldest == null || peek.ageMs > oldest) oldest = peek.ageMs;
    for (const token of peek.value) mergeToken(stale, token);
  }
  if (stale.size > 0) {
    return {
      tokens: [...stale.values()],
      staleAgeMs: oldest,
      failures,
      failed: false,
      approvals: { read: 0, unverified: stale.size },
    };
  }
  return {
    tokens: [],
    staleAgeMs: null,
    failures,
    failed: true,
    approvals: { read: 0, unverified: 0 },
  };
}

/** Latest USD price for a batch of mints, in one DexScreener request.
 *  Only pairs where the mint is the base token count — a pair that lists it
 *  as the quote token carries the other token's price. A mint DexScreener does
 *  not know is simply absent, never priced at 0. */
export async function fetchDexPrices(
  mints: string[],
  opts: ReadOptions = {},
): Promise<Record<string, number>> {
  const key = `prices:${[...new Set(mints)].sort().join(',')}`;
  const value = await cached<Record<string, number>>(
    key,
    CACHE_TTL_MS,
    () => fetchDexPricesLive(mints),
    opts.fresh === true,
  );
  return value ?? {};
}

async function fetchDexPricesLive(mints: string[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  const unique = [...new Set(mints)].slice(0, 30);
  if (unique.length === 0) return out;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const res = await fetch(
      `https://api.dexscreener.com/latest/dex/tokens/${unique.join(',')}`,
      { headers: { Accept: 'application/json' }, signal: ctrl.signal },
    );
    if (!res.ok) return out;
    const json = (await res.json()) as {
      pairs?: {
        baseToken?: { address?: string };
        priceUsd?: string | null;
        liquidity?: { usd?: number };
      }[];
    };
    const best = new Map<string, { price: number; liquidity: number }>();
    for (const pair of json.pairs ?? []) {
      const mint = pair.baseToken?.address;
      const price = pair.priceUsd != null ? Number(pair.priceUsd) : Number.NaN;
      if (mint == null || !Number.isFinite(price) || price <= 0) continue;
      const liquidity = pair.liquidity?.usd ?? 0;
      const current = best.get(mint);
      if (current == null || liquidity > current.liquidity) best.set(mint, { price, liquidity });
    }
    for (const [mint, value] of best) out[mint] = value.price;
    return out;
  } catch {
    return out;
  } finally {
    clearTimeout(timer);
  }
}

// ---------- DexScreener pair → token (pair links) ----------
/** A DexScreener link points at a PAIR, not at a token. Ask DexScreener
 *  which token that pair trades, so pasting a pair link scans something
 *  real instead of failing with "not a token mint". Returns null for
 *  anything DexScreener does not know. */
export async function fetchPairBaseMint(pairAddress: string): Promise<string | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(
      `https://api.dexscreener.com/latest/dex/pairs/solana/${pairAddress}`,
      { headers: { Accept: 'application/json' }, signal: ctrl.signal },
    );
    if (!res.ok) return null;
    const json = (await res.json()) as { pairs?: { baseToken?: { address?: string } }[] };
    const mint = json.pairs?.[0]?.baseToken?.address;
    return typeof mint === 'string' && mint !== '' ? mint : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
