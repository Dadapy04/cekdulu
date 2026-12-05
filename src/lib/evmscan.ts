// The EVM quick check: honeypot, taxes and liquidity — and nothing this app
// cannot see on that chain.
//
// A Solana token can be read deeply here: mint and freeze authority, holder
// distribution, pool vaults. An EVM token cannot, so this never pretends the
// same depth. What it can prove is the honeypot question — can you sell it, and
// what tax would you pay — plus the market DexScreener already knows. The UI
// says exactly that, and a chain or token this check cannot read shows the
// market basics with "full risk check is not available", never an invented
// score.
//
// honeypot.is and DexScreener are both CORS-open (verified live), so no Worker
// is involved and there is no key anywhere.

import {
  EVM_CHAINS,
  chainLabel,
  isScoredChain,
  parseSearchRows,
  sameAddress,
  tokenKey,
  type SearchRow,
} from './namesearch';
import { isBase58Pubkey } from './mintinput';

/** Every fact is `null` when this check could not learn it — an unknown fact
 *  is never scored as if it were bad. */
export interface HoneypotFacts {
  isHoneypot: boolean | null;
  simulationSuccess: boolean | null;
  buyTaxPct: number | null;
  sellTaxPct: number | null;
  transferPausable: boolean | null;
  openSource: boolean | null;
  holderCount: number | null;
}

export type EvmVerdict = 'Safe' | 'Caution' | 'High Risk';

export interface EvmMarket {
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  priceUsd: number | null;
  pairAgeDays: number | null;
}

export interface EvmCheck {
  address: string;
  /** DexScreener's chain id, so adding one re-runs the same check. */
  chain: string;
  chainLabel: string;
  chainId: number;
  score: number;
  verdict: EvmVerdict;
  facts: HoneypotFacts;
  market: EvmMarket;
  reasons: string[];
  checkedAt: string;
}

/** A chain this check cannot read: the market basics, no score at all. */
export interface EvmBasics {
  address: string;
  chain: string;
  chainLabel: string;
  market: EvmMarket | null;
}

export type EvmResult =
  | { kind: 'check'; check: EvmCheck }
  | { kind: 'basics'; basics: EvmBasics; note: string };

const num = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && /^-?[0-9]+(\.[0-9]+)?$/.test(value.trim())) {
    return Number(value.trim());
  }
  return null;
};

const flag = (value: unknown): boolean | null =>
  typeof value === 'boolean' ? value : null;

/** Read one honeypot.is v2 answer. Null when the answer carries no honeypot
 *  verdict at all — "unreadable", never "clean". */
export function parseHoneypot(json: unknown): HoneypotFacts | null {
  if (json == null || typeof json !== 'object') return null;
  const o = json as Record<string, unknown>;
  const honeypot = o.honeypotResult as { isHoneypot?: unknown } | undefined;
  const simulation = o.simulationResult as
    | { buyTax?: unknown; sellTax?: unknown }
    | undefined;
  if (honeypot == null && simulation == null) return null;
  const contract = o.contractCode as { openSource?: unknown } | undefined;
  const holders = o.holderAnalysis as { totalHolders?: unknown } | undefined;
  return {
    isHoneypot: flag(honeypot?.isHoneypot),
    simulationSuccess: flag(o.simulationSuccess),
    buyTaxPct: num(simulation?.buyTax),
    sellTaxPct: num(simulation?.sellTax),
    transferPausable: flag(o.transferPausable),
    openSource: flag(contract?.openSource),
    holderCount: num(holders?.totalHolders),
  };
}

/** Read one GoPlus token_security answer for one address. Null when the
 *  answer carries no honeypot verdict at all — a record that names the token
 *  but says nothing about selling it is "unreadable", never "clean". GoPlus
 *  reports no simulation and no pause flag, so those facts stay unknown
 *  (unknown deducts nothing) instead of being guessed. */
export function parseGoPlus(json: unknown, address: string): HoneypotFacts | null {
  if (json == null || typeof json !== 'object') return null;
  const o = json as Record<string, unknown>;
  if (o.code !== 1) return null;
  const result = o.result as Record<string, unknown> | undefined;
  if (result == null || typeof result !== 'object') return null;
  const entry = result[address.toLowerCase()] as Record<string, unknown> | undefined;
  if (entry == null || typeof entry !== 'object') return null;
  const honeypot = entry.is_honeypot;
  if (honeypot !== '0' && honeypot !== '1') return null;
  const tax = (value: unknown): number | null => {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim() !== '' && /^-?[0-9]+(\.[0-9]+)?$/.test(value.trim())) {
      return Number(value.trim());
    }
    return null;
  };
  const bool01 = (value: unknown): boolean | null =>
    value === '1' ? true : value === '0' ? false : null;
  return {
    isHoneypot: honeypot === '1',
    simulationSuccess: null,
    buyTaxPct: tax(entry.buy_tax),
    sellTaxPct: tax(entry.sell_tax),
    transferPausable: null,
    openSource: bool01(entry.is_open_source),
    holderCount: num(entry.holder_count),
  };
}
export function marketFromPairs(
  rows: SearchRow[],
  address: string,
  chain: string,
  now = Date.now(),
): EvmMarket | null {
  const target = chain.toLowerCase();
  const own = rows.filter(
    (row) =>
      row.chain.toLowerCase() === target &&
      sameAddress(row.address, address),
  );
  if (own.length === 0) return null;
  own.sort((a, b) => (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0));
  const best = own[0];
  // The price is the base token's price, so a quote-side deepest pair has
  // none: USDT's deepest Ethereum pair is USDS/USDT, with USDT on the quote
  // side, and its card read "Price —" for a $1 stablecoin. The price then
  // comes from the deepest pair where the token is the base; liquidity and
  // volume stay the deepest pair's. Null only when no pair prices it.
  const priced = best.priceUsd != null ? best : own.find((row) => row.priceUsd != null);
  return {
    liquidityUsd: best.liquidityUsd,
    volume24hUsd: best.volume24hUsd,
    priceUsd: priced?.priceUsd ?? null,
    pairAgeDays:
      best.pairCreatedAt != null
        ? Math.max(0, (now - best.pairCreatedAt) / 86_400_000)
        : null,
  };
}

export function verdictFor(score: number): EvmVerdict {
  if (score >= 80) return 'Safe';
  if (score >= 50) return 'Caution';
  return 'High Risk';
}

/**
 * Score an EVM token, 0-100, from the facts this check could read:
 *
 *   start ............................ 100
 *   honeypot ......................... 0   (nothing else matters)
 *   cannot sell (simulation failed) ... 0
 *   sell tax above 25% ............... −40
 *   buy tax above 10% ................ −20
 *   transfers can be paused .......... −20
 *   liquidity under $10K ............. −15
 *   pair younger than a day .......... −10
 *   not open source .................. −5
 *   floor ............................ 0
 *
 * A fact this check could not read deducts nothing: an unknown is not a
 * problem. The verdict bands are the Solana ones, so the UI stays consistent.
 */
export function scoreEvm(
  address: string,
  chain: string,
  facts: HoneypotFacts,
  market: EvmMarket | null,
  checkedAt = new Date().toISOString(),
): EvmCheck {
  const reasons: string[] = [];
  let score = 100;

  if (facts.isHoneypot === true) {
    score = 0;
    reasons.push(
      'The honeypot test says you can buy but cannot sell this token — that is a trap, not an investment.',
    );
  } else if (facts.simulationSuccess === false) {
    score = 0;
    reasons.push(
      'A simulated buy did not complete, so a sell could not be tested — treat it as unsellable.',
    );
  } else {
    if (facts.sellTaxPct != null && facts.sellTaxPct > 25) {
      score -= 40;
      reasons.push(
        `The sell tax is ${facts.sellTaxPct.toFixed(1)}% — more than a quarter of the money is taken when you sell.`,
      );
    }
    if (facts.buyTaxPct != null && facts.buyTaxPct > 10) {
      score -= 20;
      reasons.push(
        `The buy tax is ${facts.buyTaxPct.toFixed(1)}% — you start in the red.`,
      );
    }
    if (facts.transferPausable === true) {
      score -= 20;
      reasons.push(
        'The contract owner can pause transfers — your tokens could stop moving while you hold them.',
      );
    }
    if (market?.liquidityUsd != null && market.liquidityUsd < 10_000) {
      score -= 15;
      reasons.push(
        `Pool liquidity is $${Math.round(market.liquidityUsd).toLocaleString('en-US')} — too thin to sell into.`,
      );
    }
    if (market?.pairAgeDays != null && market.pairAgeDays < 1) {
      score -= 10;
      reasons.push('The pair is less than a day old — not battle-tested yet.');
    }
    if (facts.openSource === false) {
      score -= 5;
      reasons.push(
        'The contract is not open source — nobody outside can verify what it does.',
      );
    }
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  if (reasons.length === 0) {
    reasons.push(
      'No honeypot, tax, pause or liquidity problem was found by this quick check.',
    );
  }

  return {
    address,
    chain,
    chainLabel: chainLabel(chain),
    chainId: EVM_CHAINS[chain]?.id ?? 0,
    score,
    verdict: verdictFor(score),
    facts,
    market: market ?? {
      liquidityUsd: null,
      volume24hUsd: null,
      priceUsd: null,
      pairAgeDays: null,
    },
    reasons,
    checkedAt,
  };
}

/** The honest line every EVM card carries, so nobody reads it as deep as the
 *  Solana check. */
export const EVM_SCOPE_NOTE =
  'EVM quick check — honeypot, buy/sell tax and liquidity only. The full ' +
  'Solana-style checks (mint and freeze authority, holder distribution) do not ' +
  'apply to this chain.';

export const EVM_UNAVAILABLE_NOTE =
  'Full risk check is not available for this chain yet — these are the market ' +
  'basics only, not a score.';

/** The chains the scored quick check covers, in the order the note names
 *  them. */
export const SCORED_CHAIN_LABELS =
  'Ethereum, BSC, Base, Polygon, Optimism, Arbitrum, Avalanche, Fantom and Sonic';

/** The same note, naming the chain, so a token on an unscored chain does not
 *  read as a generic failure. */
export function evmUnavailableNote(chain: string): string {
  return (
    `Full risk check is not available for ${chainLabel(chain)} yet — these are ` +
    'the market basics only, not a score. The scored quick check covers ' +
    `${SCORED_CHAIN_LABELS}.`
  );
}

// ---------- Network ----------

const DEX_SEARCH = 'https://api.dexscreener.com/latest/dex/search?q=';
const DEX_PAIRS = 'https://api.dexscreener.com/latest/dex/tokens/';
const DEX_CHAIN_PAIRS = 'https://api.dexscreener.com/token-pairs/v1/';
const HONEYPOT = 'https://api.honeypot.is/v2/IsHoneypot';
const GOPLUS = 'https://api.gopluslabs.io/api/v1/token_security/';
const COINGECKO_SEARCH = 'https://api.coingecko.com/api/v3/search?query=';
const COINGECKO_COIN = 'https://api.coingecko.com/api/v3/coins/';

async function getJson<T>(url: string, timeoutMs = 8000): Promise<T | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** One retry after a short pause, for the CoinGecko calls only: the free
 *  tier rate-limits bursts, and a name search fires two of its calls at
 *  once — a rapid run lost USDT's canonical rows to a 429 while USDC's
 *  went through. A second failure still falls back to DexScreener-only,
 *  exactly as before. */
async function getJsonRetry<T>(url: string): Promise<T | null> {
  const first = await getJson<T>(url);
  if (first != null) return first;
  await sleep(1500);
  return getJson<T>(url);
}

/** DexScreener search by name or ticker — one request, direct from the
 *  browser — plus the canonical token's own pairs, so the biggest tokens are
 *  offered on every chain they live on. DexScreener's search answers at most
 *  30 pairs, and for a name like USDC the canonical pairs never make the
 *  cut: the picker offered an obscure HyperEVM USDC first and no Ethereum
 *  USDC at all. CoinGecko names the canonical token and its contract
 *  address on each chain; DexScreener then reads that address's pairs.
 *  CoinGecko is keyless and CORS-open; a failure or rate limit falls back
 *  to DexScreener-only, exactly as before. No answer means "not found",
 *  never a guess. */
export async function searchByName(query: string): Promise<SearchRow[]> {
  const [dex, canonical] = await Promise.all([
    getJson<unknown>(DEX_SEARCH + encodeURIComponent(query)).then((json) =>
      json == null ? [] : parseSearchRows(json),
    ),
    fetchCanonicalRows(query).catch(() => [] as SearchRow[]),
  ]);
  return mergeSearchRows(dex, canonical);
}

/** CoinGecko's platform key for a chain, as DexScreener names it. A chain
 *  missing here still works through DexScreener search — it only misses the
 *  canonical shortcut. */
export const COINGECKO_CHAIN: Record<string, string> = {
  ethereum: 'ethereum',
  'binance-smart-chain': 'bsc',
  base: 'base',
  'arbitrum-one': 'arbitrum',
  'polygon-pos': 'polygon',
  'optimistic-ethereum': 'optimism',
  avalanche: 'avalanche',
  fantom: 'fantom',
  sonic: 'sonic',
  solana: 'solana',
  cronos: 'cronos',
  'gnosis-chain': 'gnosis',
  celo: 'celo',
  moonbeam: 'moonbeam',
  linea: 'linea',
  scroll: 'scroll',
  'zksync-era': 'zksync',
  blast: 'blast',
  mode: 'mode',
  'sei-v2': 'sei',
  berachain: 'berachain',
  unichain: 'unichain',
  'world-chain': 'worldchain',
  hyperevm: 'hyperevm',
  ink: 'ink',
  soneium: 'soneium',
  'manta-pacific': 'manta',
  'opbnb-chain': 'opbnb',
  taiko: 'taiko',
  zora: 'zora',
};

/** The CoinGecko coin id for this query, or null. Only an exact ticker or
 *  exact name match counts, and among those the best-ranked coin wins — so
 *  "USDC" finds usd-coin, not a vault or a copycat that happens to share
 *  the letters. Pure. */
export function parseCoinSearch(json: unknown, query: string): string | null {
  if (json == null || typeof json !== 'object') return null;
  const coins = (json as { coins?: unknown }).coins;
  if (!Array.isArray(coins)) return null;
  const q = query.trim().toLowerCase();
  let best: { id: string; rank: number } | null = null;
  for (const entry of coins) {
    if (entry == null || typeof entry !== 'object') continue;
    const coin = entry as Record<string, unknown>;
    const id = typeof coin.id === 'string' ? coin.id : null;
    if (id == null) continue;
    const symbol = typeof coin.symbol === 'string' ? coin.symbol.toLowerCase() : '';
    const name = typeof coin.name === 'string' ? coin.name.toLowerCase() : '';
    if (symbol !== q && name !== q) continue;
    const rank =
      typeof coin.market_cap_rank === 'number' && Number.isFinite(coin.market_cap_rank)
        ? coin.market_cap_rank
        : Number.MAX_SAFE_INTEGER;
    if (best == null || rank < best.rank) best = { id, rank };
  }
  return best?.id ?? null;
}

/** The canonical contract addresses for one CoinGecko coin, one per chain.
 *  Only real addresses count — an EVM address is 0x plus 40 hex digits, a
 *  Solana address is base58 — so a Sui move address or a Hedera account id
 *  is skipped instead of being checked as if it were a token. Pure. */
export function parseCoinPlatforms(json: unknown): { chain: string; address: string }[] {
  if (json == null || typeof json !== 'object') return [];
  const platforms = (json as { platforms?: unknown }).platforms;
  if (platforms == null || typeof platforms !== 'object') return [];
  const out: { chain: string; address: string }[] = [];
  for (const [key, value] of Object.entries(platforms as Record<string, unknown>)) {
    const chain = COINGECKO_CHAIN[key];
    if (chain == null || typeof value !== 'string') continue;
    const address = value.trim();
    if (/^0x[0-9a-fA-F]{40}$/.test(address)) {
      out.push({ chain, address: address.toLowerCase() });
    } else if (chain === 'solana' && isBase58Pubkey(address)) {
      out.push({ chain, address });
    }
  }
  return out;
}

/** DexScreener pairs for the canonical token on every chain it lives on.
 *  Scored chains first, then the rest, at most eight addresses — a name
 *  search must not turn into a request storm. One bad address never fails
 *  the rest. The pairs come from the chain-scoped endpoint, not the
 *  address endpoint: the address endpoint returns one chain's pairs only,
 *  and for an address that also exists on a fork it returns the fork's —
 *  USDT on Ethereum answered with 30 PulseChain pairs and $3.6K of volume,
 *  so the real token vanished from the picker. */
export async function fetchCanonicalRows(query: string): Promise<SearchRow[]> {
  const search = await getJsonRetry<unknown>(COINGECKO_SEARCH + encodeURIComponent(query));
  const id = parseCoinSearch(search, query);
  if (id == null) return [];
  const detail = await getJsonRetry<unknown>(
    `${COINGECKO_COIN}${encodeURIComponent(id)}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false&sparkline=false`,
  );
  const platforms = parseCoinPlatforms(detail);
  if (platforms.length === 0) return [];
  const scoredFirst = (p: { chain: string }): number => (isScoredChain(p.chain) || p.chain === 'solana' ? 0 : 1);
  platforms.sort((a, b) => scoredFirst(a) - scoredFirst(b));
  const rows: SearchRow[] = [];
  for (const platform of platforms.slice(0, 8)) {
    try {
      const chainRows = await fetchChainPairs(platform.address, platform.chain);
      for (const row of chainRows) row.canonical = true;
      rows.push(...chainRows);
    } catch {
      // One chain's pairs failing must not lose the others.
    }
  }
  return rows;
}

/** Fold two row lists into one. The same token on the same chain is offered
 *  once, keeping the deeper pair's row — so a canonical address never
 *  duplicates the search's own hit for it. A canonical row wins the fold
 *  even when the search's row for the same token is deeper: the registry
 *  names the token, the search only found a pair. Pure. */
export function mergeSearchRows(dexRows: SearchRow[], canonicalRows: SearchRow[]): SearchRow[] {
  const byKey = new Map<string, SearchRow>();
  for (const row of [...dexRows, ...canonicalRows]) {
    const key = `${tokenKey(row.address)}|${row.chain.toLowerCase()}`;
    const seen = byKey.get(key);
    if (seen == null) {
      byKey.set(key, row);
      continue;
    }
    if (row.canonical === true && seen.canonical !== true) {
      byKey.set(key, row);
      continue;
    }
    if (seen.canonical === true && row.canonical !== true) continue;
    if ((row.liquidityUsd ?? 0) > (seen.liquidityUsd ?? 0)) byKey.set(key, row);
  }
  return [...byKey.values()];
}

/** Read DexScreener's chain-scoped pairs answer for one token on one chain.
 *  The endpoint returns a bare array, and the token can sit on either side
 *  of a pair — the row takes the side whose address is the one asked for.
 *  The price is kept only when that side is the base, because priceUsd is
 *  always the base token's price; a quote-side pair's price would be the
 *  other token's. A pair naming neither side, or on another chain, is
 *  dropped instead of being attributed to the wrong token. Pure. */
export function parseChainPairs(json: unknown, address: string, chain: string): SearchRow[] {
  const raw = Array.isArray(json) ? json : (json as { pairs?: unknown } | null)?.pairs;
  if (!Array.isArray(raw)) return [];
  const out: SearchRow[] = [];
  for (const entry of raw) {
    if (entry == null || typeof entry !== 'object') continue;
    const pair = entry as Record<string, unknown>;
    const pairChain = typeof pair.chainId === 'string' ? pair.chainId : null;
    if (pairChain == null || pairChain.toLowerCase() !== chain.toLowerCase()) continue;
    const base = pair.baseToken as { address?: unknown; symbol?: unknown; name?: unknown } | undefined;
    const quote = pair.quoteToken as { address?: unknown; symbol?: unknown; name?: unknown } | undefined;
    const baseAddress = typeof base?.address === 'string' ? base.address : null;
    const quoteAddress = typeof quote?.address === 'string' ? quote.address : null;
    const isBase = baseAddress != null && sameAddress(baseAddress, address);
    const isQuote = !isBase && quoteAddress != null && sameAddress(quoteAddress, address);
    if (!isBase && !isQuote) continue;
    const side = isBase ? base : quote;
    const liquidity = (pair.liquidity as { usd?: unknown } | undefined)?.usd;
    const volume = (pair.volume as { h24?: unknown } | undefined)?.h24;
    out.push({
      chain: pairChain,
      chainLabel: chainLabel(pairChain),
      dexId: typeof pair.dexId === 'string' ? pair.dexId : '',
      address: typeof side?.address === 'string' ? side.address : address,
      symbol: typeof side?.symbol === 'string' ? side.symbol : '???',
      name: typeof side?.name === 'string' ? side.name : 'Unknown',
      liquidityUsd: num(liquidity),
      volume24hUsd: num(volume),
      priceUsd: isBase ? num(pair.priceUsd) : null,
      marketCapUsd: isBase ? (num(pair.marketCap) ?? num(pair.fdv)) : null,
      pairCreatedAt: num(pair.pairCreatedAt),
      pairAddress: typeof pair.pairAddress === 'string' ? pair.pairAddress : '',
    });
  }
  return out;
}

async function fetchChainPairs(address: string, chain: string): Promise<SearchRow[]> {
  const json = await getJson<unknown>(`${DEX_CHAIN_PAIRS}${chain.toLowerCase()}/${address}`);
  return json == null ? [] : parseChainPairs(json, address, chain);
}

/** Pairs for this address on every scored chain, probed in parallel. The
 *  address endpoint cannot be trusted to say which chain a token is really
 *  on — see resolveEvmChain — so a fork-ambiguous address is settled here,
 *  one request per chain. */
async function fetchScoredChainPairs(address: string): Promise<SearchRow[]> {
  const all = await Promise.all(
    Object.keys(EVM_CHAINS).map((chain) =>
      fetchChainPairs(address, chain).catch(() => [] as SearchRow[]),
    ),
  );
  return all.flat();
}

async function fetchPairs(address: string): Promise<SearchRow[]> {
  const json = await getJson<unknown>(DEX_PAIRS + address);
  return json == null ? [] : parseSearchRows(json);
}

/** The chain whose market for this address is the real one: the deepest pair
 *  wins, on ANY chain DexScreener knows. Restricting this to the scored
 *  chains made every serverless-chain token ("Polygon", "Avalanche", …) end
 *  in an error, which is a dead end rather than an honest answer. A chain the
 *  quick check cannot score still returns market basics, so this always
 *  resolves to something. Pure. */
export function bestChainForAddress(rows: SearchRow[], address: string): string | null {
  const own = rows.filter(
    (row) => sameAddress(row.address, address) && row.chain !== '',
  );
  if (own.length === 0) return null;
  own.sort((a, b) => (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0));
  return own[0].chain;
}

/** Whether the resolved chain gets a scored check or only the market basics. */
export function chainIsScored(chain: string): boolean {
  return isScoredChain(chain);
}

/** The supported chain with the deepest market for this EVM address, or null
 *  when DexScreener has no pair for it on any chain. The address endpoint
 *  is trusted only when it answers a scored chain: for an address that also
 *  exists on a fork it returns the fork's pairs — USDT on Ethereum answered
 *  with 30 PulseChain pairs, which resolved to "pulsechain" and no score.
 *  An unscored answer is therefore re-checked against the scored chains'
 *  own endpoints before it is believed, and a token on no scored chain
 *  keeps the address endpoint's answer, so its market basics survive. */
export async function resolveEvmChain(address: string): Promise<string | null> {
  const direct = bestChainForAddress(await fetchPairs(address), address);
  if (direct != null && isScoredChain(direct)) return direct;
  const fromScored = bestChainForAddress(await fetchScoredChainPairs(address), address);
  if (fromScored != null) return fromScored;
  return direct;
}

/** Market data for one token on one EVM chain. The chain-scoped endpoint is
 *  read first, because the address endpoint can answer with another chain's
 *  pairs for the same address (USDT on Ethereum answered PulseChain) and
 *  marketFromPairs would then find nothing on the resolved chain. The
 *  address endpoint stays as the fallback, so a chain the scoped endpoint
 *  does not know still answers. */
export async function fetchEvmMarket(
  address: string,
  chain: string,
): Promise<EvmMarket | null> {
  const scoped = await fetchChainPairs(address, chain).catch(() => [] as SearchRow[]);
  const fromScoped = marketFromPairs(scoped, address, chain);
  if (fromScoped != null) return fromScoped;
  return marketFromPairs(await fetchPairs(address), address, chain);
}

/** honeypot.is's answer for one address on one chain. */
export async function fetchHoneypotFacts(
  address: string,
  chain: string,
): Promise<HoneypotFacts | null> {
  const id = EVM_CHAINS[chain.toLowerCase()]?.id;
  if (id == null) return null;
  const json = await getJson<unknown>(
    `${HONEYPOT}?address=${encodeURIComponent(address)}&chainID=${id}`,
  );
  return parseHoneypot(json);
}

/** GoPlus's answer for one address on one chain. */
export async function fetchGoPlusFacts(
  address: string,
  chain: string,
): Promise<HoneypotFacts | null> {
  const id = EVM_CHAINS[chain.toLowerCase()]?.id;
  if (id == null) return null;
  const json = await getJson<unknown>(
    `${GOPLUS}${id}?contract_addresses=${encodeURIComponent(address)}`,
  );
  return parseGoPlus(json, address);
}

/** The honeypot facts for one address on one chain, from whichever source
 *  reads that chain. honeypot.is answers 400 "Invalid chain" for Polygon,
 *  Optimism, Arbitrum, Avalanche, Fantom and Sonic, and GoPlus returns an
 *  empty result for Base — so each chain goes to the source verified live
 *  for it, and a chain with no source returns null. */
export async function fetchEvmFacts(
  address: string,
  chain: string,
): Promise<HoneypotFacts | null> {
  const source = EVM_CHAINS[chain.toLowerCase()]?.source;
  if (source == null) return null;
  return source === 'honeypot'
    ? fetchHoneypotFacts(address, chain)
    : fetchGoPlusFacts(address, chain);
}

/** Check one EVM token. An unsupported chain, or an unanswered honeypot test,
 *  gives the market basics and an honest note — never a made-up score. */
export async function checkEvm(address: string, chain: string): Promise<EvmResult> {
  const key = chain.toLowerCase();
  const [market, facts] = await Promise.all([
    fetchEvmMarket(address, key),
    fetchEvmFacts(address, key),
  ]);
  if (!isScoredChain(key) || facts == null) {
    return {
      kind: 'basics',
      basics: { address, chain: key, chainLabel: chainLabel(key), market },
      note: evmUnavailableNote(key),
    };
  }
  return { kind: 'check', check: scoreEvm(address, key, facts, market) };
}
