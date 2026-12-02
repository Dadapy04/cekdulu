// Comparing two token checks side by side.
//
// Pure: both sides are reduced to the facts the app really has, and a row only
// names a winner where "better" is unambiguous — a higher score, or a lower
// top-10 share. Liquidity, volume and age are shown without a winner, and an
// unknown value ties instead of winning.

import type { TokenScan } from './scan';
import { fmtPct, fmtUsd } from './format';

export interface CompareFacts {
  score: number;
  verdict: string;
  top10: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  pairAgeDays: number | null;
}

export type CompareWinner = 'a' | 'b' | 'tie';

export interface CompareRow {
  label: string;
  a: string;
  b: string;
  winner: CompareWinner;
}

export function toFacts(scan: TokenScan): CompareFacts {
  return {
    score: scan.score,
    verdict: scan.verdict,
    top10: scan.top10SharePct,
    liquidityUsd: scan.liquidityUsd,
    volume24hUsd: scan.volume24hUsd,
    pairAgeDays: scan.pairAgeDays,
  };
}

/** Higher is better; an unknown value never wins. */
function higher(a: number | null, b: number | null): CompareWinner {
  if (a == null || b == null || a === b) return 'tie';
  return a > b ? 'a' : 'b';
}

/** Lower is better (a smaller top-10 share is healthier); unknown ties. */
function lower(a: number | null, b: number | null): CompareWinner {
  if (a == null || b == null || a === b) return 'tie';
  return a < b ? 'a' : 'b';
}

function age(days: number | null): string {
  return days == null ? '—' : `${Math.floor(days)} days`;
}

export function compareRows(a: CompareFacts, b: CompareFacts): CompareRow[] {
  return [
    {
      label: 'Score',
      a: `${a.score}/100`,
      b: `${b.score}/100`,
      winner: higher(a.score, b.score),
    },
    { label: 'Verdict', a: a.verdict, b: b.verdict, winner: 'tie' },
    {
      label: 'Top-10 holders',
      a: fmtPct(a.top10),
      b: fmtPct(b.top10),
      winner: lower(a.top10, b.top10),
    },
    {
      label: 'Pool liquidity',
      a: fmtUsd(a.liquidityUsd),
      b: fmtUsd(b.liquidityUsd),
      winner: 'tie',
    },
    {
      label: '24h volume',
      a: fmtUsd(a.volume24hUsd),
      b: fmtUsd(b.volume24hUsd),
      winner: 'tie',
    },
    { label: 'Pair age', a: age(a.pairAgeDays), b: age(b.pairAgeDays), winner: 'tie' },
  ];
}
