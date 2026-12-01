// Data layer for CheckFirst (original code).
//
// On-chain reads go through the existing Cloudflare Worker proxy — the
// API key lives server-side as a Worker secret and is NEVER in this
// bundle. Public RPC / DexScreener / Jupiter are only fallbacks or
// public endpoints that need no key at all.

export const PROXY_URL = 'https://rugradar-proxy.dadapy04.workers.dev';
const PROXY_RPC = `${PROXY_URL}/rpc`;
const PUBLIC_RPC = 'https://solana-rpc.publicnode.com';
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function isRateLimit(err: unknown): boolean {
  return err instanceof Error && /429|rate limit/i.test(err.message);
}

/** One raw JSON-RPC call with a hard timeout and no retries. */
async function rpcCall<T>(
  endpoint: string,
  method: string,
  params: unknown[],
  timeoutMs = 10_000,
): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`RPC HTTP ${res.status}`);
    const json = (await res.json()) as { result?: T; error?: { message?: string } };
    if (json.error) throw new Error(json.error.message ?? 'RPC error');
    if (json.result == null) throw new Error('Empty RPC result');
    return json.result;
  } finally {
    clearTimeout(timer);
  }
}

/** JSON-RPC via the proxy first, then the public RPC as a fallback.
 *  One proxy retry on a transient failure (429 waits 2s). */
export async function rpcProxyFirst<T>(method: string, params: unknown[]): Promise<T> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await rpcCall<T>(PROXY_RPC, method, params);
    } catch (err) {
      lastError = err;
      await sleep(isRateLimit(err) ? 2000 : 700);
    }
  }
  try {
    return await rpcCall<T>(PUBLIC_RPC, method, params);
  } catch (err) {
    throw lastError instanceof Error ? lastError : err;
  }
}

// ---------- Mint account ----------

export interface MintInfo {
  decimals: number;
  supplyUi: number;
  mintAuthorityRevoked: boolean;
  freezeAuthorityRevoked: boolean;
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

export async function readMint(mint: string): Promise<MintInfo> {
  const res = await rpcProxyFirst<JsonParsedAccount>('getAccountInfo', [
    mint,
    { encoding: 'jsonParsed', commitment: 'confirmed' },
  ]);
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
  };
}

/** Raw (base64) account bytes + owner program. Used for Token-2022
 *  extension parsing and AMM pool-state reads. */
export async function fetchRawAccount(
  address: string,
): Promise<{ data: Uint8Array; owner: string } | null> {
  const res = await rpcProxyFirst<{
    value: { data: [string, string]; owner: string } | null;
  }>('getAccountInfo', [address, { encoding: 'base64', commitment: 'confirmed' }]);
  if (res.value == null) return null;
  const [b64] = res.value.data;
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { data: bytes, owner: res.value.owner };
}

/** The mint a token account holds (jsonParsed). Used to verify a pool
 *  vault really holds the scanned token before excluding it. */
export async function getTokenAccountMint(address: string): Promise<string | null> {
  try {
    const res = await rpcProxyFirst<JsonParsedAccount>('getAccountInfo', [
      address,
      { encoding: 'jsonParsed', commitment: 'confirmed' },
    ]);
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

export async function getLargestAccounts(mint: string): Promise<LargestAccount[] | null> {
  try {
    const result = await rpcProxyFirst<{
      value: { address: string; amount: string }[];
    }>('getTokenLargestAccounts', [mint, { commitment: 'confirmed' }]);
    return result.value.map((a) => ({ address: a.address, amount: BigInt(a.amount) }));
  } catch {
    return null;
  }
}

export async function getTokenSupplyRaw(mint: string): Promise<bigint | null> {
  try {
    const result = await rpcProxyFirst<{ value: { amount: string } }>('getTokenSupply', [
      mint,
      { commitment: 'confirmed' },
    ]);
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

export async function fetchDexPair(mint: string): Promise<DexPair | null> {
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

export async function fetchRugCheck(mint: string): Promise<RugCheckInfo | null> {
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

// ---------- Jupiter sellability (via proxy, informational only) ----------

/** True when a small test sell actually returns a quote. */
export async function checkSellable(
  mint: string,
  decimals: number,
): Promise<boolean | null> {
  const amount = Math.floor(100 * 10 ** decimals); // sell 100 tokens
  const url =
    `${PROXY_URL}/jupiter/quote?inputMint=${mint}` +
    `&outputMint=${USDC_MINT}&amount=${amount}&slippageBps=50`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: ctrl.signal });
    if (!res.ok) return null;
    const json = (await res.json()) as { outAmount?: string };
    // No quote in the answer means "cannot tell", not "cannot sell": a
    // test that never ran must not be reported as a failed sell.
    if (json.outAmount == null) return null;
    return BigInt(json.outAmount) > 0n;
  } catch {
    return null;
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
