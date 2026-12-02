// How the supply is split for the holder distribution bar.
//
// The score already knows the top-10 share; this splits it into pieces a
// reader can understand (one wallet, the next four, the next five, the rest)
// and keeps the numbers honest: no slice is ever negative, no slice is
// invented, and the four slices always add up to 100.

export interface HolderSplit {
  top1: number;
  next4: number;
  next5: number;
  rest: number;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;
const clampPct = (n: number): number =>
  Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 0;

/** Split the top-10 share. Bad data (top-5 below top-1, shares above 100,
 *  NaN) is clamped rather than drawn as a negative or impossible slice. */
export function splitHolderShares(
  top1: number | null,
  top5: number | null,
  top10: number | null,
): HolderSplit {
  const t10 = clampPct(top10 ?? 0);
  const a1 = round1(Math.min(clampPct(top1 ?? 0), t10));
  const a5 = round1(Math.min(Math.max(clampPct(top5 ?? 0), a1), t10));
  const next4 = round1(Math.max(0, a5 - a1));
  const next5 = round1(Math.max(0, round1(t10 - a5)));
  // The last slice takes whatever is left, so the four always add up to 100.
  const rest = round1(Math.max(0, 100 - (a1 + next4 + next5)));
  return { top1: a1, next4, next5, rest };
}
