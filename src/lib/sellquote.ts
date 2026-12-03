// Sell simulation for CheckFirst — the honeypot proof.
//
// A honeypot token lets you buy and refuses to let you sell. No trade is ever
// executed here: the app asks Jupiter for two read-only quotes — a small buy,
// then the matching sell of exactly the tokens that buy would return — and
// reports the round trip in plain numbers.
//
// Honesty rules this module enforces:
//  * A missing sell quote is "sellability unknown", NEVER "sellable".
//  * A quote that returns nothing is "cannot sell".
//  * A round trip that loses most of its value, or an extreme price impact,
//    is reported as extreme slippage / a hidden transfer tax.
//  * Nothing here decides a score: it is evidence for the reader.
//
// This file has no imports on purpose: the offline self-test
// (scripts/test-logic.ts) checks it without loading web3.js or the network.

export interface Quote {
  /** Raw input units the quote asks for. */
  inAmount: bigint;
  /** Raw output units the quote would return. */
  outAmount: bigint;
  /** Jupiter's price impact, already converted to percent. */
  impactPct: number | null;
}

export type SellStatus = 'ok' | 'blocked' | 'no-quote' | 'unknown';

export interface SellReport {
  status: SellStatus;
  /** Size of the simulated buy, in USDC. */
  testUsd: number;
  /** Tokens the simulated buy would return (human units). */
  buyTokens: number | null;
  /** USDC the matching sell would return. */
  sellUsd: number | null;
  buyImpactPct: number | null;
  sellImpactPct: number | null;
  /** Loss across the round trip, in percent of the money put in. */
  roundTripLossPct: number | null;
  /** One line shown in amber when the sell side looks dangerous. */
  warning: string | null;
  /** Why the test could not answer — or null. */
  note: string | null;
}

/** USDC is the yardstick for both quotes. */
export const USDC_DECIMALS = 6;

/** A round trip that loses this much is extreme. */
export const EXTREME_LOSS_PCT = 25;
/** Fallback rule when a round trip cannot be measured. */
export const EXTREME_IMPACT_PCT = 10;

const round = (n: number, places: number): number => {
  const f = 10 ** places;
  return Math.round(n * f) / f;
};

/** Jupiter answers priceImpactPct as a decimal fraction ("0.0001" = 0.01%).
 *  A value above 1 is already a percent, so it is kept as it is. Anything
 *  unreadable is null — never a guess. */
export function readImpactPct(raw: unknown): number | null {
  const n =
    typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw.trim()) : Number.NaN;
  if (!Number.isFinite(n) || n < 0) return null;
  return round(n <= 1 ? n * 100 : n, 4);
}

function toBigInt(v: unknown): bigint | null {
  if (typeof v === 'bigint') return v >= 0n ? v : null;
  if (typeof v === 'string' && /^[0-9]{1,40}$/.test(v.trim())) return BigInt(v.trim());
  if (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0) return BigInt(v);
  return null;
}

/** Read one Jupiter quote answer. Null means "no usable quote", which the
 *  caller must treat as unknown — not as a failed sell. */
export function parseQuote(json: unknown): Quote | null {
  if (json == null || typeof json !== 'object') return null;
  const o = json as Record<string, unknown>;
  const inAmount = toBigInt(o.inAmount);
  const outAmount = toBigInt(o.outAmount);
  if (inAmount == null || outAmount == null || inAmount === 0n) return null;
  return { inAmount, outAmount, impactPct: readImpactPct(o.priceImpactPct) };
}

export function assessSell(input: {
  testUsd: number;
  decimals: number;
  buy: Quote | null;
  sell: Quote | null;
}): SellReport {
  const { testUsd, decimals, buy, sell } = input;
  const buyTokens =
    buy != null && decimals >= 0 ? round(Number(buy.outAmount) / 10 ** decimals, 4) : null;
  const sellUsd = sell != null ? round(Number(sell.outAmount) / 10 ** USDC_DECIMALS, 6) : null;
  const roundTripLossPct =
    sellUsd != null && buy != null && testUsd > 0
      ? round(((testUsd - sellUsd) / testUsd) * 100, 2)
      : null;

  const base = {
    testUsd,
    buyTokens,
    sellUsd,
    buyImpactPct: buy?.impactPct ?? null,
    sellImpactPct: sell?.impactPct ?? null,
    roundTripLossPct,
  };

  if (buy == null && sell == null) {
    return {
      ...base,
      status: 'unknown',
      warning: null,
      note: 'Jupiter returned no quote in either direction, so the sell test could not run. That is not a pass.',
    };
  }

  if (sell == null) {
    return {
      ...base,
      status: 'no-quote',
      warning: null,
      note: 'Jupiter returned no sell quote for this token. Sellability is unknown — not confirmed.',
    };
  }

  if (sell.outAmount <= 0n) {
    return {
      ...base,
      status: 'blocked',
      warning:
        'Selling this amount returns nothing. A token that quotes a buy but no sell is the classic honeypot.',
      note: null,
    };
  }

  // The round trip is our own measurement, so it wins over the feed's impact
  // figure; price impact is only the fallback when no round trip was measured.
  const extremeLoss = roundTripLossPct != null && roundTripLossPct >= EXTREME_LOSS_PCT;
  const extremeImpact =
    roundTripLossPct == null &&
    ((sell.impactPct ?? 0) >= EXTREME_IMPACT_PCT || (buy?.impactPct ?? 0) >= EXTREME_IMPACT_PCT);

  let warning: string | null = null;
  if (extremeLoss) {
    warning =
      `Selling back would lose ${(roundTripLossPct ?? 0).toFixed(1)}% of the money in a single round trip ` +
      '— extreme slippage, or a hidden transfer tax.';
  } else if (extremeImpact) {
    const worst = Math.max(sell.impactPct ?? 0, buy?.impactPct ?? 0);
    warning = `Price impact is ${worst.toFixed(2)}% on a tiny test trade — the pool is too thin to sell into.`;
  }

  // A sell quote without a buy quote was made on a fixed token amount, not on
  // what a real buy would return, so the card says exactly that instead of
  // showing a matched round trip that never happened.
  const note =
    buy == null
      ? 'The buy side gave no quote, so the sell side was tested on a fixed token amount — not on a matched round trip.'
      : null;

  return { ...base, status: 'ok', warning, note };
}

/** The honest answer when the test could not run at all. */
export const SELL_NOT_RUN: SellReport = {
  status: 'unknown',
  testUsd: 0,
  buyTokens: null,
  sellUsd: null,
  buyImpactPct: null,
  sellImpactPct: null,
  roundTripLossPct: null,
  warning: null,
  note: 'The sell test could not run during this check.',
};

/** The round trip in words. A bare signed number is misread — "−0.06%" looks
 *  like a gain to one reader and a loss to the next — so a loss and a gain are
 *  always spelled out, and an unmeasured round trip stays a dash. */
export function roundTripLabel(lossPct: number | null | undefined): string {
  if (lossPct == null || !Number.isFinite(lossPct)) return '—';
  const abs = Math.abs(lossPct).toFixed(2);
  if (Number(abs) === 0) return '0.00%';
  return lossPct > 0 ? `${abs}% lost` : `${abs}% gained`;
}

/** Short label for the result card. "Sellable" is only ever said when a sell
 *  quote really came back. */
export function sellStatusLabel(status: SellStatus): string {
  switch (status) {
    case 'ok':
      return 'Sell quoted';
    case 'blocked':
      return 'Cannot sell';
    case 'no-quote':
      return 'Unknown (no sell quote)';
    default:
      return 'Not run';
  }
}

/** Token amounts for the sell rows: a big balance stays readable, a tiny one
 *  keeps its significant digits instead of collapsing to 0. */
export function fmtTokens(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  if (n >= 1_000_000_000_000_000) return `${(n / 1_000_000_000_000_000).toFixed(2)}Q`;
  if (n >= 1_000_000_000_000) return `${(n / 1_000_000_000_000).toFixed(2)}T`;
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (n >= 1) return n.toFixed(2);
  if (n > 0) return n.toPrecision(3);
  return '0';
}

/** USDC with enough decimals that a 1% round trip is visible — but a round
 *  number stays a round number ("$1.00", not "$1.000"). */
export function fmtUsdFine(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  if (n >= 1000) return `$${n.toFixed(0)}`;
  const two = n.toFixed(2);
  if (Math.abs(Number(two) - n) < 1e-9) return `$${two}`;
  return `$${n.toFixed(4)}`;
}
