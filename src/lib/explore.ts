// The Explore feed: tokens to discover without knowing an address.
//
// Two feeds, both read from DexScreener's public API and both honest about
// what they are:
// - "Most boosted": GET /token-boosts/top/v1 — tokens paying DexScreener for
//   a boost. That is a paid spotlight, NOT an organic trend, and the tab
//   says so. DexScreener has no public per-token trending endpoint.
// - "New": GET /token-profiles/latest/v1 — the newest token profiles.
// Both feeds only hand over a chain and an address; the market numbers
// (price, market cap, volume, age) come from the same pairs endpoint the
// name search already uses, parsed by parseSearchRows — nothing is ever
// invented, and a token with no pairs keeps a placeholder row with no
// numbers instead of vanishing silently.
// Pure: the offline self-test checks the feed parsing and the ordering.

import {
  aggregateByToken,
  chainLabel,
  parseSearchRows,
  type SearchRow,
} from './namesearch';

/** DexScreener's public feed endpoints (rate limit 60 requests a minute). */
export const EXPLORE_BOOSTS_URL = 'https://api.dexscreener.com/token-boosts/top/v1';
export const EXPLORE_PROFILES_URL =
  'https://api.dexscreener.com/token-profiles/latest/v1';
/** The pairs endpoint the name search already uses; up to 30 addresses. */
export const EXPLORE_TOKENS_URL = 'https://api.dexscreener.com/latest/dex/tokens/';

/** How many tokens one feed shows. Ten keeps the pairs call inside
 *  DexScreener's 30-address limit with room to spare. */
export const EXPLORE_LIMIT = 10;

/** One entry from a feed: only the chain and the address survive, because
 *  that is all a feed promises. Anything unreadable is dropped. */
export function parseFeedAddresses(json: unknown): { chain: string; address: string }[] {
  if (!Array.isArray(json)) return [];
  const out: { chain: string; address: string }[] = [];
  for (const entry of json) {
    if (entry == null || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    const chain = typeof e.chainId === 'string' ? e.chainId : null;
    const address = typeof e.tokenAddress === 'string' ? e.tokenAddress : null;
    if (chain == null || address == null) continue;
    out.push({ chain, address });
  }
  return out;
}

/** The Solana addresses from a feed, in feed order, each once. */
export function solanaAddresses(
  entries: { chain: string; address: string }[],
  limit: number = EXPLORE_LIMIT,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of entries) {
    if (entry.chain.toLowerCase() !== 'solana') continue;
    const key = entry.address.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(entry.address);
    if (out.length >= limit) break;
  }
  return out;
}

/** Feed rows from a pairs answer: folded per token, in the feed's own
 *  order. A token the pairs call never answered keeps its feed place at
 *  the end instead of vanishing silently. */
export function orderFeedRows(rows: SearchRow[], addresses: string[]): SearchRow[] {
  const folded = aggregateByToken(rows);
  const rank = new Map(addresses.map((a, i) => [a.toLowerCase(), i]));
  const answered = (r: SearchRow): boolean => r.pairAddress !== '';
  return folded.sort((a, b) => {
    // A token with no pairs sorts after every answered row, even when the
    // feed named it first — its place is a placeholder, not a result.
    if (answered(a) !== answered(b)) return answered(a) ? -1 : 1;
    return (
      (rank.get(a.address.toLowerCase()) ?? Number.MAX_SAFE_INTEGER) -
      (rank.get(b.address.toLowerCase()) ?? Number.MAX_SAFE_INTEGER)
    );
  });
}

/** Newest first: the token whose oldest pair was created most recently
 *  comes first. A token with no known pair age goes last. */
export function sortExploreNewest(rows: SearchRow[]): SearchRow[] {
  return aggregateByToken(rows).sort(
    (a, b) => (b.oldestPairAt ?? 0) - (a.oldestPairAt ?? 0),
  );
}

/** Build feed rows straight from a pairs answer. When the feed's
 *  requested addresses are passed too, a token the pairs call never
 *  answered keeps a placeholder row with no numbers — the feed named it,
 *  so it stays visible instead of vanishing silently. */
export function exploreRowsFromPairs(json: unknown, requested: string[] = []): SearchRow[] {
  const rows = aggregateByToken(parseSearchRows(json));
  const seen = new Set(rows.map((r) => r.address.toLowerCase()));
  for (const address of requested) {
    if (seen.has(address.toLowerCase())) continue;
    seen.add(address.toLowerCase());
    rows.push({
      chain: 'solana',
      chainLabel: chainLabel('solana'),
      dexId: '',
      address,
      symbol: '—',
      name: 'No pairs found yet',
      liquidityUsd: null,
      volume24hUsd: null,
      priceUsd: null,
      marketCapUsd: null,
      pairCreatedAt: null,
      pairAddress: '',
      oldestPairAt: null,
      pairCount: 0,
    });
  }
  return rows;
}
