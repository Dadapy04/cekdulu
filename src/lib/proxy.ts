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
import { cached } from './cache';
import { abortError, canRetry, isAbort, timeoutSignal, withBackoff } from './net';

export const PROXY_URL = 'https://rugradar-proxy.dadapy04.workers.dev';
const PROXY_RPC = `${PROXY_URL}/rpc`;
/** Public RPCs, tried in order when the proxy cannot answer. Two, because one
 *  busy endpoint should not be the end of a check. */
const PUBLIC_RPCS = [
  'https://solana-rpc.publicnode.com',
  'https://api.mainnet-beta.solana.com',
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
 *  reported as an abort. */
async function rpcCall<T>(
  endpoint: string,
  method: string,
  params: unknown[],
  signal?: AbortSignal | null,
): Promise<T> {
  const { signal: timed, done } = timeoutSignal(10_000, signal);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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

/** Methods the Worker proxy does not allow (token accounts by owner) go
 *  straight to the public endpoints, same retry rules. */
async function publicRpc<T>(
  method: string,
  params: unknown[],
  opts: ReadOptions = {},
): Promise<T> {
  let lastError: unknown = null;
  for (const endpoint of PUBLIC_RPCS) {
    try {
      return await withBackoff(() => rpcCall<T>(endpoint, method, params, opts.signal), {
        attempts: 2,
        signal: opts.signal ?? null,
      });
    } catch (err) {
      lastError = err;
      if (isAbort(err) || !canRetry(err)) throw err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('The public RPCs did not answer.');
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
  return {
    decimals: info.decimals,
    supplyUi: Number(info.supply) / 10 ** info.decimals,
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
const FALLBACK_SELL_TOKENS = 100;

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
  /** An address this account has been approved for (an SPL delegate). */
  delegate: string | null;
  /** How much the delegate may move, in whole tokens; null with a delegate
   *  means it was approved for everything. */
  delegatedAmount: number | null;
  /** True when another address can close the account and take its rent. */
  closable: boolean;
}

const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';

/** Every token a wallet holds with a non-zero balance, with any approval a
 *  drainer could use. getTokenAccountsByOwner is not one of the methods the
 *  project's Worker proxy allows, so this reads the public RPC directly. Null
 *  when no read answered, so the caller says so instead of showing nothing. */
export async function getWalletTokens(owner: string): Promise<WalletToken[] | null> {
  const merged = new Map<string, WalletToken>();
  let answered = false;
  for (const programId of [TOKEN_PROGRAM, TOKEN_2022_PROGRAM]) {
    try {
      const res = await publicRpc<{ value?: unknown[] }>('getTokenAccountsByOwner', [
        owner,
        { programId },
        { encoding: 'jsonParsed', commitment: 'confirmed' },
      ]);
      answered = true;
      for (const entry of res?.value ?? []) {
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
        if (typeof mint !== 'string' || typeof raw !== 'string') continue;
        if (typeof decimals !== 'number' || !/^[0-9]+$/.test(raw)) continue;
        const amount = Number(raw) / 10 ** decimals;
        if (!(amount > 0)) continue;

        const delegate = typeof info?.delegate === 'string' ? info.delegate : null;
        const delegatedRaw = info?.delegatedAmount?.amount;
        const delegatedAmount =
          typeof delegatedRaw === 'string' && /^[0-9]+$/.test(delegatedRaw)
            ? Number(delegatedRaw) / 10 ** decimals
            : null;
        const closeAuthority =
          typeof info?.closeAuthority === 'string' ? info.closeAuthority : null;
        const accountOwner = typeof info?.owner === 'string' ? info.owner : null;
        const closable = closeAuthority != null && closeAuthority !== accountOwner;

        const existing = merged.get(mint);
        if (existing == null) {
          merged.set(mint, { mint, amount, delegate, delegatedAmount, closable });
        } else {
          existing.amount += amount;
          if (existing.delegate == null && delegate != null) {
            existing.delegate = delegate;
            existing.delegatedAmount = delegatedAmount;
          }
          existing.closable = existing.closable || closable;
        }
      }
    } catch {
      // Keep going: the other token program may still answer.
    }
  }
  if (!answered) return null;
  return [...merged.values()];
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
