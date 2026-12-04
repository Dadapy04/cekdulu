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
  type SearchRow,
} from './namesearch';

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

/** Market data for one token on one chain, from the pairs the app already
 *  reads. Another chain's pair is a different asset and never counts. */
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
      row.address.toLowerCase() === address.toLowerCase(),
  );
  if (own.length === 0) return null;
  own.sort((a, b) => (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0));
  const best = own[0];
  return {
    liquidityUsd: best.liquidityUsd,
    volume24hUsd: best.volume24hUsd,
    priceUsd: best.priceUsd,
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

/** The same note, naming the chain, so a Polygon token does not read as a
 *  generic failure. */
export function evmUnavailableNote(chain: string): string {
  return (
    `Full risk check is not available for ${chainLabel(chain)} yet — these are ` +
    'the market basics only, not a score. The scored quick check covers ' +
    'Ethereum, BSC, Base and Arbitrum.'
  );
}

// ---------- Network ----------

const DEX_SEARCH = 'https://api.dexscreener.com/latest/dex/search?q=';
const DEX_PAIRS = 'https://api.dexscreener.com/latest/dex/tokens/';
const HONEYPOT = 'https://api.honeypot.is/v2/IsHoneypot';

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

/** DexScreener search by name or ticker — one request, direct from the
 *  browser. No answer means "not found", never a guess. */
export async function searchByName(query: string): Promise<SearchRow[]> {
  const json = await getJson<unknown>(DEX_SEARCH + encodeURIComponent(query));
  return json == null ? [] : parseSearchRows(json);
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
    (row) => row.address.toLowerCase() === address.toLowerCase() && row.chain !== '',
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
 *  when DexScreener has no pair for it on any chain. */
export async function resolveEvmChain(address: string): Promise<string | null> {
  return bestChainForAddress(await fetchPairs(address), address);
}

/** Market data for one token on one EVM chain. */
export async function fetchEvmMarket(
  address: string,
  chain: string,
): Promise<EvmMarket | null> {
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

/** Check one EVM token. An unsupported chain, or an unanswered honeypot test,
 *  gives the market basics and an honest note — never a made-up score. */
export async function checkEvm(address: string, chain: string): Promise<EvmResult> {
  const key = chain.toLowerCase();
  const [market, facts] = await Promise.all([
    fetchEvmMarket(address, key),
    fetchHoneypotFacts(address, key),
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
