// The liquidity lock proof.
//
// "LP locked 45%" on its own proves nothing. The question a trader actually
// has is whether the liquidity can be pulled at all, so this module answers it
// from the strongest evidence down:
//   burned   — the LP tokens were sent to the incinerator; the pool can never
//              be drained;
//   locked   — a locker program reports the LP as locked (with the unlock date
//              when one is published);
//   partial  — some of the LP is burned or locked, the rest is still held;
//   unlocked — none of it is burned and no lock was reported;
//   unverified — the LP mint or its holders could not be read, which is said
//              in those words. Missing data is never called "locked".
//
// This file has no imports on purpose: the offline self-test
// (scripts/test-logic.ts) checks it without loading web3.js or the network.

export type LockStatus = 'burned' | 'locked' | 'partial' | 'unlocked' | 'unverified';

export interface LockInput {
  lpMint: string | null;
  /** Share of the LP supply sitting in the incinerator. */
  burnedPct: number | null;
  /** Share of the LP supply a locker program reports as locked. */
  lockedPct: number | null;
  /** The largest LP holder that is not the incinerator. */
  largestHolderPct: number | null;
  /** Unlock date, only when a locker publishes one. */
  unlockAt: string | null;
}

export interface LockReport {
  status: LockStatus;
  lpMint: string | null;
  burnedPct: number | null;
  lockedPct: number | null;
  largestHolderPct: number | null;
  unlockAt: string | null;
  /** One sentence that says what the evidence supports. */
  summary: string;
  /** What could not be checked, in plain words. */
  note: string | null;
}

/** Everything at or above this counts as the whole supply. */
const WHOLE_PCT = 99.5;

const clamp = (n: number): number => Math.min(100, Math.max(0, Math.round(n * 100) / 100));

/** part / whole as a percentage, in exact integer maths on raw amounts so an
 *  LP mint's decimals never matter. Null when either side is unknown. */
export function pctOf(part: bigint | null, whole: bigint | null): number | null {
  if (part == null || whole == null || whole <= 0n) return null;
  const millionths = Number((part * 1_000_000n) / whole);
  return clamp(millionths / 10_000);
}

export function lpLockState(input: LockInput): LockReport {
  const burnedPct = input.burnedPct == null ? null : clamp(input.burnedPct);
  const lockedPct = input.lockedPct == null ? null : clamp(input.lockedPct);
  const base = {
    lpMint: input.lpMint,
    burnedPct,
    lockedPct,
    largestHolderPct: input.largestHolderPct,
    unlockAt: input.unlockAt,
  };

  if (burnedPct != null && burnedPct >= WHOLE_PCT) {
    return {
      ...base,
      status: 'burned',
      summary: 'The LP tokens are burned — the pool can never be drained.',
      note: null,
    };
  }
  // A locker percentage is only ever reported, never trusted as proof on
  // its own: without the LP mint there is no on-chain supply to check it
  // against, so even a 100% locker figure stays unverified.
  if (lockedPct != null && lockedPct >= WHOLE_PCT) {
    if (input.lpMint == null) {
      return {
        ...base,
        status: 'unverified',
        summary: `A locker reports ${lockedPct.toFixed(1)}% locked, but the LP mint could not be derived, so it is unverified.`,
        note: 'The pool vault is not derived for this exchange yet, so the LP mint is unknown.',
      };
    }
    return {
      ...base,
      status: 'locked',
      summary:
        input.unlockAt != null
          ? `The LP is locked in a locker until ${input.unlockAt}.`
          : 'The LP is locked in a locker program.',
      note: input.unlockAt != null ? null : 'The locker did not publish an unlock date, so it is unverified.',
    };
  }
  if (burnedPct == null && lockedPct == null) {
    return {
      ...base,
      status: 'unverified',
      summary: 'Lock unverified — the LP mint or its holders could not be read.',
      note:
        input.lpMint == null
          ? 'The pool vault is not derived for this exchange yet, so the LP mint is unknown.'
          : 'The LP mint was found but its supply or holders did not answer.',
    };
  }

  const protectedPct = clamp((burnedPct ?? 0) + (lockedPct ?? 0));
  // Burned plus locked can reach the whole supply even when neither part
  // alone does: 100% protected has no rest left to withdraw, so it is
  // fully protected, never "partial".
  if (protectedPct >= WHOLE_PCT) {
    return {
      ...base,
      status: 'locked',
      summary: `${protectedPct.toFixed(1)}% of the LP is burned or locked — the pool cannot be drained.`,
      note: null,
    };
  }
  if (protectedPct > 0) {
    return {
      ...base,
      status: 'partial',
      summary: `${protectedPct.toFixed(1)}% of the LP is burned or locked — the rest can still be withdrawn.`,
      note: null,
    };
  }
  return {
    ...base,
    status: 'unlocked',
    summary:
      input.largestHolderPct != null
        ? `No lock reported and nothing burned: ${input.largestHolderPct.toFixed(1)}% of the LP sits in the largest wallet.`
        : 'No lock reported and nothing burned — the liquidity can be pulled.',
    note: null,
  };
}

export function lockLabel(status: LockStatus): string {
  switch (status) {
    case 'burned':
      return 'LP burned';
    case 'locked':
      return 'LP locked';
    case 'partial':
      return 'Partly locked';
    case 'unlocked':
      return 'Not locked';
    default:
      return 'Unverified';
  }
}
