// The creator's other tokens: is there a graveyard behind this dev?
//
// The creator is read two ways, in this order:
//   1. the mint authority, while it is still active — the wallet that can
//      still print tokens;
//   2. otherwise the wallet that paid for the transaction that created the
//      mint, and only when that transaction really does contain the mint's
//      initializeMint. A trader's transaction is never blamed on a dev.
//
// Every other token gets a label from its own market, and "unknown" whenever
// the data did not answer — a failed read is never called a dead token.
//
// This file has no imports on purpose: the offline self-test
// (scripts/test-logic.ts) checks it without loading web3.js or the network.

export type TokenStatus = 'alive' | 'dead' | 'rugged' | 'unknown';

export interface MarketFacts {
  hasPair: boolean;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  change24hPct: number | null;
}

export interface CreatorToken {
  mint: string;
  status: TokenStatus;
  /** One line of evidence under the label. */
  evidence: string;
  liquidityUsd: number | null;
  change24hPct: number | null;
}

export interface CreatorReport {
  creator: string | null;
  source: 'mint-authority' | 'first-minter' | null;
  tokens: CreatorToken[];
  /** How many of the creator's transactions were opened. */
  txScanned: number;
  /** Why the creator or their history is missing; null when all is known. */
  note: string | null;
}

/** A drop this steep with no liquidity left is a rug, not a bad day. */
export const RUG_DROP_PCT = -90;
/** Both must hold for a token to be called alive. */
export const ALIVE_MIN_LIQUIDITY = 5_000;
export const ALIVE_MIN_VOLUME = 100;

export function classifyTokenStatus(market: MarketFacts): TokenStatus {
  const { hasPair, liquidityUsd, volume24hUsd, change24hPct } = market;
  if (!hasPair) return 'dead';
  const dropped = change24hPct != null && change24hPct <= RUG_DROP_PCT;
  // A bonding-curve market reports no USD liquidity at all: judge it by
  // whether it trades, and say unknown when even that is missing.
  if (liquidityUsd == null) {
    if (dropped) return 'rugged';
    if ((volume24hUsd ?? 0) >= ALIVE_MIN_VOLUME) return 'alive';
    return 'unknown';
  }
  if (dropped && liquidityUsd < 10_000) return 'rugged';
  if (liquidityUsd >= ALIVE_MIN_LIQUIDITY && (volume24hUsd ?? 0) >= ALIVE_MIN_VOLUME) return 'alive';
  return 'dead';
}

export function statusLabel(status: TokenStatus): string {
  switch (status) {
    case 'alive':
      return 'alive';
    case 'dead':
      return 'dead';
    case 'rugged':
      return 'rugged';
    default:
      return 'unknown';
  }
}

function usd(n: number | null): string {
  if (n == null) return 'liquidity unknown';
  if (n >= 1_000_000) return `liquidity $${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `liquidity $${(n / 1_000).toFixed(1)}K`;
  return `liquidity $${Math.round(n)}`;
}

/** The one line of evidence written under each token. */
export function statusEvidence(market: MarketFacts): string {
  if (!market.hasPair) return 'no market found on DexScreener';
  const change =
    market.change24hPct == null ? 'change unknown' : `${market.change24hPct.toFixed(1)}% in 24h`;
  return `${usd(market.liquidityUsd)}, ${change}`;
}

/** Assemble the report. Pure, so the wording is checked offline. */
export function summariseCreator(
  creator: string | null,
  source: CreatorReport['source'],
  tokens: CreatorToken[],
  txScanned: number,
  note: string | null = null,
): CreatorReport {
  return {
    creator,
    source,
    tokens,
    txScanned,
    note:
      note ??
      (creator == null ? 'No creator could be identified for this token.' : null),
  };
}
