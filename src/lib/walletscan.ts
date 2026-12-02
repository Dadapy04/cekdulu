// A whole wallet, checked one token at a time.
//
// The wallet view reuses the token check: each holding is scored with the same
// 0-100 model, and the wallet gets one overall verdict from those scores —
// weighted by what each holding is worth when prices are known, and a plain
// average otherwise. A token that could not be scored is counted as unscored:
// never as safe, and never as risk.
//
// This file has no imports on purpose: the offline self-test
// (scripts/test-logic.ts) checks it without loading web3.js or the network.

/** The same three words the token check uses. */
export type WalletVerdict = 'Safe' | 'Caution' | 'High Risk';

export interface Holding {
  mint: string;
  /** Whole tokens held. */
  amount: number;
}

export interface ScoredHolding extends Holding {
  symbol: string | null;
  name: string | null;
  score: number | null;
  verdict: WalletVerdict | null;
  /** amount × price, when a price was available. */
  valueUsd: number | null;
}

export interface WalletSummary {
  verdict: WalletVerdict | null;
  score: number | null;
  counts: { safe: number; caution: number; risk: number; unscored: number };
  /** The holding with the lowest score, when anything was scored. */
  worst: ScoredHolding | null;
  /** How the overall score was reached. */
  basis: 'value' | 'mean' | 'none';
  totalValueUsd: number | null;
}

/** The token score's own bands: >=80 Safe, 50-79 Caution, below 50 High Risk. */
export function verdictForScore(score: number): WalletVerdict {
  if (score >= 80) return 'Safe';
  if (score >= 50) return 'Caution';
  return 'High Risk';
}

/** Biggest holdings first. A holding with a known price always comes before
 *  one without, so the scored tokens are the ones that matter. */
export function rankHoldings(holdings: Holding[], prices: Record<string, number>): Holding[] {
  const value = (h: Holding): number => {
    const price = prices[h.mint];
    return price == null || !Number.isFinite(price) ? -1 : h.amount * price;
  };
  return [...holdings].sort((a, b) => value(b) - value(a) || b.amount - a.amount);
}

export function summariseWallet(rows: ScoredHolding[]): WalletSummary {
  const scored = rows.filter((row) => row.score != null && row.verdict != null);
  const counts = {
    safe: scored.filter((row) => row.verdict === 'Safe').length,
    caution: scored.filter((row) => row.verdict === 'Caution').length,
    risk: scored.filter((row) => row.verdict === 'High Risk').length,
    unscored: rows.length - scored.length,
  };
  if (scored.length === 0) {
    return {
      verdict: null,
      score: null,
      counts,
      worst: null,
      basis: 'none',
      totalValueUsd: null,
    };
  }

  const valued = scored.filter(
    (row): row is ScoredHolding & { score: number; valueUsd: number } =>
      row.score != null && row.valueUsd != null && row.valueUsd > 0,
  );
  const totalValueUsd =
    valued.length > 0 ? valued.reduce((sum, row) => sum + row.valueUsd, 0) : null;
  const useValue = totalValueUsd != null && valued.length === scored.length && totalValueUsd > 0;

  const score = useValue
    ? Math.round(
        (valued as { score: number; valueUsd: number }[]).reduce(
          (sum, row) => sum + row.score * row.valueUsd,
          0,
        ) / (totalValueUsd ?? 1),
      )
    : Math.round(
        scored.reduce((sum, row) => sum + (row.score ?? 0), 0) / scored.length,
      );

  const worst = scored.reduce((low, row) =>
    (row.score ?? 100) < (low.score ?? 100) ? row : low,
  );

  return {
    verdict: verdictForScore(score),
    score,
    counts,
    worst,
    basis: useValue ? 'value' : 'mean',
    totalValueUsd,
  };
}
