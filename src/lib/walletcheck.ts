// The wallet check itself: read the holdings, price them, then run the
// existing token check on the largest ones — one token at a time, so a slow
// scan never turns into a burst of requests.
//
// Three things used to make it look stuck: the public RPCs sometimes do not
// answer the holdings read at all, one slow token could hold the screen for
// half a minute with no way out, and a failure said only "could not read".
// So: the holdings fall back to the last reading (with its age), the scan has
// a time budget, the user can stop it, and whatever was read is still shown
// with a note saying what is missing.

import { fetchDexPrices, getWalletTokens } from './proxy';
import { scanToken } from './scan';
import { fmtAge } from './format';
import { isAbort } from './net';
import {
  drainRisk,
  rankHoldings,
  summariseWallet,
  type DrainReport,
  type Holding,
  type ScoredHolding,
  type WalletSummary,
} from './walletscan';

/** How many holdings get a full token check. Each one is a complete scan,
 *  and this has to finish on a phone. */
export const WALLET_SCAN_LIMIT = 5;

/** A wallet check has to finish before a phone user gives up. When the budget
 *  runs out, the tokens already read are shown and the rest are not scored. */
export const WALLET_BUDGET_MS = 45_000;

export interface WalletReport {
  address: string;
  /** Every token with a balance, biggest first. */
  holdings: Holding[];
  /** The holdings that were checked, in the order they were checked. */
  rows: ScoredHolding[];
  summary: WalletSummary;
  /** True when the check stopped or ran out of time: the verdict then covers
   *  only what was read, and the card says so with a "Partial" badge. */
  partial: boolean;
  /** Approvals that would let someone else move the balance. */
  drain: DrainReport;
  /** What was missing, in plain words: a stale list, a stop, a timeout. */
  notes: string[];
}

export interface WalletScanOptions {
  /** The user's cancel signal: a stop keeps whatever was already read. */
  signal?: AbortSignal | null;
  /** Ignore the two-minute cache: the user asked to check again. */
  fresh?: boolean;
  /** (done, total, the mint being read now — null between tokens). */
  onProgress?: (done: number, total: number, mint: string | null) => void;
}

/** A wallet read that failed, with one short line per route tried, so the card
 *  can answer "why" instead of only "could not read". */
export class WalletReadError extends Error {
  readonly details: string[];
  constructor(message: string, details: string[]) {
    super(message);
    this.name = 'WalletReadError';
    this.details = details;
  }
}

export async function scanWallet(
  address: string,
  options: WalletScanOptions = {},
): Promise<WalletReport> {
  const read = { fresh: options.fresh === true, signal: options.signal ?? null };
  const found = await getWalletTokens(address, read);
  if (found.failed && found.tokens.length === 0) {
    throw new WalletReadError(
      options.signal?.aborted === true
        ? 'The check was stopped before the wallet could be read.'
        : 'The wallet could not be read: no route that can answer a wallet read was reachable. Check a single token in Check Token (that still works), or Retry in a few seconds.',
      found.failures,
    );
  }
  const notes: string[] = [];
  if (found.staleAgeMs != null) {
    notes.push(
      `The live read did not answer, so the holdings list is the reading from ${fmtAge(
        found.staleAgeMs,
      )} — a balance may have moved since.`,
    );
  }
  if (found.approvals.unverified > 0) {
    const total = found.tokens.length;
    notes.push(
      found.approvals.read > 0
        ? `Approvals were read for ${found.approvals.read} of ${total} tokens — the other ${found.approvals.unverified} are unverified, not safe.`
        : 'Approvals could not be read for this wallet — unverified, never "nothing can move them".',
    );
  }

  // No token with a balance is a real answer, not a failure: a wallet
  // holding only SOL gets a result card saying so, not a red error box
  // with a Retry button.
  if (found.tokens.length === 0) {
    notes.push(
      'This wallet holds no tokens with a balance — or this is a token mint, not a wallet.',
    );
    return {
      address,
      holdings: [],
      rows: [],
      summary: summariseWallet([]),
      partial: false,
      drain: drainRisk([], found.approvals.unverified),
      notes,
    };
  }

  const holdings = found.tokens;
  const prices = await fetchDexPrices(
    holdings.map((holding) => holding.mint),
    read,
  );
  const ranked = rankHoldings(holdings, prices);
  const targets = ranked.slice(0, WALLET_SCAN_LIMIT);

  const started = Date.now();
  let stopped = false;
  const rows: ScoredHolding[] = [];
  options.onProgress?.(0, targets.length, targets[0]?.mint ?? null);
  for (const holding of targets) {
    if (options.signal?.aborted === true) {
      stopped = true;
      break;
    }
    if (Date.now() - started > WALLET_BUDGET_MS) {
      stopped = true;
      break;
    }
    options.onProgress?.(rows.length, targets.length, holding.mint);
    try {
      // A light scan: the sell test and RugCheck do not score anything, and
      // they would double the time this takes on a phone.
      const scan = await scanToken(holding.mint, {
        light: true,
        fresh: read.fresh,
        signal: read.signal,
      });
      const price = prices[holding.mint];
      rows.push({
        ...holding,
        symbol: scan.symbol,
        name: scan.name,
        score: scan.score,
        verdict: scan.verdict,
        valueUsd: price != null && Number.isFinite(price) ? holding.amount * price : null,
        // The light scan runs the Token-2022 check: a Permanent Delegate
        // lowers the score, and the wallet card must say why.
        token2022: scan.token2022,
      });
    } catch (err) {
      if (isAbort(err)) {
        stopped = true;
        break;
      }
      // A token the token check could not score stays unscored.
      rows.push({
        ...holding,
        symbol: null,
        name: null,
        score: null,
        verdict: null,
        valueUsd: null,
        token2022: null,
      });
    }
    options.onProgress?.(rows.length, targets.length, null);
  }

  if (stopped) {
    if (rows.length === 0) {
      throw new Error(
        options.signal?.aborted === true
          ? 'The check was stopped before any token was read.'
          : 'The check ran out of time before any token was read — try again.',
      );
    }
    notes.push(
      options.signal?.aborted === true
        ? `Stopped after ${rows.length} of ${targets.length} tokens — the rest are not scored, and this verdict covers only what was read.`
        : `The check ran out of time after ${rows.length} of ${targets.length} tokens — the rest are not scored, and this verdict covers only what was read.`,
    );
  }
  // Only say "checked the five largest" when all five really were checked: after
  // a stop that sentence contradicted "stopped after 4 of 5".
  if (!stopped && ranked.length > targets.length) {
    notes.push(
      `Checked the ${targets.length} largest of ${ranked.length} tokens this wallet holds; the rest are not scored.`,
    );
  }

  const scored = rows.filter((row) => row.score != null).length;
  const summary = summariseWallet(rows);

  return {
    address,
    holdings: ranked,
    rows,
    // "Not scored" counts every holding the wallet has, not only the ones
    // this check tried: a token left out of the five is not scored either.
    summary: { ...summary, counts: { ...summary.counts, unscored: ranked.length - scored } },
    partial: stopped,
    drain: drainRisk(holdings, found.approvals.unverified),
    notes,
  };
}
