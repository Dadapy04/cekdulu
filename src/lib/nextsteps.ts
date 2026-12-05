// What to do next, in plain steps.
//
// A score answers "is this risky". The next question a new trader actually has
// is "so what do I do". This turns the same evidence — the sell test, the
// authorities, the holder groups, the creator's record, the lock — into at most
// four concrete actions, each with the figure that caused it.
//
// These are checks, not advice: every step says what to verify, never what to
// buy. Pure, so the wording and the order are checked offline.
//
// This file imports types only, so the offline self-test can load it without
// web3.js or the network.

import type { DeepCheck } from './deep';
import type { TokenScan } from './scan';

export interface NextStep {
  /** What to do, in the imperative. */
  action: string;
  /** The figure or fact that triggered it. */
  because: string;
  level: 'high' | 'medium' | 'info';
}

/** Four is as many as anyone reads on a phone. */
export const MAX_STEPS = 4;

const RANK: Record<NextStep['level'], number> = { high: 0, medium: 1, info: 2 };

export function nextSteps(
  scan: TokenScan,
  deep: DeepCheck | null,
  /** True while the deeper checks are still being read. */
  pending = false,
): NextStep[] {
  const steps: NextStep[] = [];
  const sell = scan.sell;

  // The sell test comes first: if you cannot sell, nothing else matters.
  if (sell.status === 'blocked') {
    steps.push({
      level: 'high',
      action: 'Do not buy this one',
      because:
        'A buy quote exists but the sell quote returns zero — selling gives back nothing. That is the honeypot pattern.',
    });
  } else if (sell.status === 'no-quote' || sell.status === 'unknown') {
    steps.push({
      level: 'medium',
      action: 'Treat it as unsellable until the sell test answers',
      because: 'No sell quote came back, so nobody has shown that you can get your money out.',
    });
  } else if (sell.roundTripLossPct != null && sell.roundTripLossPct >= 25) {
    steps.push({
      level: 'high',
      action: 'Check the round trip before sizing anything',
      because: `A $${sell.testUsd.toFixed(2)} buy and sell back would lose ${sell.roundTripLossPct.toFixed(1)}%.`,
    });
  }

  // A Token-2022 delegate can move the balance itself — that is a drain, not
  // a rug, and it belongs before anything about the market.
  if (scan.token2022?.is2022 === true && scan.token2022.found.includes('Permanent Delegate')) {
    steps.push({
      level: 'high',
      action: 'Assume these tokens can be taken from your wallet',
      because:
        'A Token-2022 Permanent Delegate lets a third party move or burn your balance without your signature.',
    });
  } else if (scan.token2022?.is2022 === true && scan.token2022.found.includes('Transfer Hook')) {
    steps.push({
      level: 'medium',
      action: 'Expect a hidden rule on every transfer',
      because:
        'A Token-2022 Transfer Hook runs code on each transfer — it can block selling or redirect the funds.',
    });
  }

  // Who can still change the supply or freeze a balance.
  if (!scan.mintAuthorityRevoked && !scan.freezeAuthorityRevoked) {
    steps.push({
      level: 'medium',
      action: 'Assume the supply and your balance can still be changed',
      because: 'Mint and freeze authority are both still active.',
    });
  } else if (!scan.mintAuthorityRevoked) {
    steps.push({
      level: 'medium',
      action: 'Watch for new supply',
      because: 'Mint authority is still active — new tokens can be printed at any time.',
    });
  } else if (!scan.freezeAuthorityRevoked) {
    steps.push({
      level: 'medium',
      action: 'Your balance can be frozen',
      because: 'Freeze authority is still active — your balance can be locked by the developer.',
    });
  }

  // Who really holds it.
  const bundle = deep?.bundle ?? null;
  if (bundle?.flag && bundle.biggest != null) {
    steps.push({
      level: 'high',
      action: 'Treat those wallets as one seller',
      because: `${bundle.biggest.size} wallets look like one buyer and hold ${bundle.biggest.sharePct.toFixed(1)}% of supply.`,
    });
  } else if (scan.top1SharePct != null && scan.top1SharePct > 50) {
    steps.push({
      level: 'high',
      action: 'Assume one wallet can crash the price',
      because: `One holder owns ${scan.top1SharePct.toFixed(1)}% of supply.`,
    });
  } else if (scan.top10SharePct != null && scan.top10SharePct >= 40) {
    steps.push({
      level: 'medium',
      action: 'Expect the price to move on a single seller',
      because: `The top-10 holders own ${scan.top10SharePct.toFixed(1)}% of supply.`,
    });
  }

  // The creator's record.
  const others = deep?.creator?.tokens ?? [];
  const rugged = others.filter((token) => token.status === 'rugged').length;
  const dead = others.filter((token) => token.status === 'dead').length;
  if (rugged > 0) {
    steps.push({
      level: 'high',
      action: 'Look at the creator before you buy',
      because: `${rugged} of the ${others.length} other token${others.length === 1 ? '' : 's'} from this creator look rugged.`,
    });
  } else if (dead >= 2) {
    steps.push({
      level: 'medium',
      action: 'Ask what the creator did with their other tokens',
      because: `${dead} of the ${others.length} other tokens from this creator are dead.`,
    });
  }

  // The liquidity.
  const lock = deep?.lock ?? null;
  if (lock?.status === 'unlocked') {
    steps.push({
      level: 'high',
      action: 'Assume the liquidity can be pulled',
      because: lock.summary,
    });
  } else if (lock?.status === 'unverified') {
    steps.push({
      level: 'info',
      action: 'Ask for the LP lock proof',
      because: 'The lock could not be verified, so "locked" is unproven.',
    });
  } else if (scan.liquidityUsd != null && scan.liquidityUsd < 10_000) {
    steps.push({
      level: 'medium',
      action: 'Small trades will move this price',
      because: `Only $${Math.round(scan.liquidityUsd).toLocaleString('en-US')} of liquidity is in the pool.`,
    });
  }

  if (steps.length === 0) {
    steps.push(
      pending
        ? {
            level: 'info',
            action: 'Waiting on the deeper checks',
            because:
              'Holder groups, the creator and the lock are still being read — this list grows as they land.',
          }
        : {
            level: 'info',
            action: 'Nothing here needs fixing — check the team and the plan next',
            because: scan.holdersUnavailable
              ? 'The authorities are off, but holder data could not be read, so the distribution is still unverified.'
              : 'This check found no red flag: the authorities are off and the distribution and liquidity held up.',
          },
    );
  }

  return steps.sort((a, b) => RANK[a.level] - RANK[b.level]).slice(0, MAX_STEPS);
}
