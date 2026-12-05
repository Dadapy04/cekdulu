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
  /** Token-2022 extensions the light scan found; null when it did not run. */
  token2022?: { is2022: boolean; penalty: number; found: string[] } | null;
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


// ---------- Drain risk: can someone else move these tokens? ----------

export interface HeldToken {
  mint: string;
  amount: number;
  /** The balance in base units, exactly as answered — null when the route
   *  carried no usable raw amount. */
  amountRaw?: string | null;
  delegate: string | null;
  delegatedAmount: number | null;
  /** The delegated amount in base units, exactly as answered — null when
   *  no approval was read, or the amount was unparseable. */
  delegatedRaw?: string | null;
  closable: boolean;
}

export interface DrainApproval {
  mint: string;
  delegate: string;
  /** How much the approval can move; null when it is unlimited. */
  delegatedAmount: number | null;
  /** True when the approval covers the whole balance. */
  coversAll: boolean;
  /** True when the delegated amount could not be read at all: the approval
   *  is still treated as covering the whole balance (fail-safe), but the
   *  card says "unknown amount" instead of claiming it is the whole balance. */
  amountUnknown: boolean;
}

export interface DrainReport {
  approvals: DrainApproval[];
  /** Accounts another address can close, taking their rent. */
  closable: number;
  /** Token accounts whose approvals were not read. */
  unverified: number;
  level: 'high' | 'medium' | 'none';
  summary: string;
}

/** Read the approvals off the token accounts.
 *
 *  This is the drain vector a rug check cannot see: an SPL "approve" lets
 *  another address move a balance without asking again, and a drainer's whole
 *  job is to get that one signature. An approval covering the whole balance,
 *  or an account someone else can close, is as bad as it gets. `unverified`
 *  counts the accounts whose approvals could not be read: those are called
 *  unverified, never safe. */
export function drainRisk(tokens: HeldToken[], unverified = 0): DrainReport {
  const approvals: DrainApproval[] = tokens
    .filter((token) => token.delegate != null)
    .map((token) => {
      // The exact comparison, when both raw strings survived: base units
      // compare with BigInt, so a balance past 2^53 cannot round into
      // "covers the whole balance" by accident. Without raw strings the
      // old float comparison stands; with no amount at all the approval
      // is still treated as whole-balance — and flagged as unknown.
      const raw = token.delegatedRaw ?? null;
      const balRaw = token.amountRaw ?? null;
      let coversAll: boolean;
      let amountUnknown = false;
      if (
        raw != null &&
        balRaw != null &&
        /^[0-9]+$/.test(raw) &&
        /^[0-9]+$/.test(balRaw)
      ) {
        coversAll = BigInt(raw) >= BigInt(balRaw);
      } else if (token.delegatedAmount != null) {
        coversAll = token.amount > 0 && token.delegatedAmount >= token.amount;
      } else {
        coversAll = true;
        amountUnknown = true;
      }
      return {
        mint: token.mint,
        delegate: token.delegate ?? '',
        delegatedAmount: token.delegatedAmount,
        coversAll,
        amountUnknown,
      };
    });
  const closable = tokens.filter((token) => token.closable).length;
  const unread =
    unverified > 0
      ? `${unverified} token account${unverified === 1 ? ' was' : 's were'} not read for approvals — unverified, not safe.`
      : null;

  if (approvals.length === 0 && closable === 0) {
    if (unread != null) {
      return { approvals, closable, unverified, level: 'medium', summary: unread };
    }
    return {
      approvals,
      closable,
      unverified: 0,
      level: 'none',
      summary:
        'No approval is active on these token accounts — nothing here can move them without a new signature from you.',
    };
  }

  const whole = approvals.filter((approval) => approval.coversAll).length;
  const unknown = approvals.filter((approval) => approval.amountUnknown).length;
  const sentences: string[] = [];
  if (approvals.length > 0) {
    sentences.push(
      `${approvals.length} token account${approvals.length === 1 ? ' is' : 's are'} approved to another address` +
        (whole > 0
          ? `, and ${whole === 1 ? 'it covers' : 'they cover'} the whole balance`
          : '') +
        (unknown > 0
          ? ` (${unknown} approval${unknown === 1 ? '' : 's'} had an unreadable amount and ${unknown === 1 ? 'is' : 'are'} counted as whole-balance)`
          : ''),
    );
  }
  if (closable > 0) {
    sentences.push(
      `${closable} account${closable === 1 ? '' : 's'} can be closed by another address`,
    );
  }
  return {
    approvals,
    closable,
    unverified,
    level: whole > 0 || closable > 0 ? 'high' : 'medium',
    summary: `${sentences.join(' · ')}. If you did not set that up yourself, it is a drain waiting to happen.${unread != null ? ` ${unread}` : ''}`,
  };
}
