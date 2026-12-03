// The wallet check itself: read the holdings, price them, then run the
// existing token check on the largest ones — one token at a time, so a slow
// scan never turns into a burst of requests.

import { fetchDexPrices, getWalletTokens } from './proxy';
import { scanToken } from './scan';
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

export interface WalletReport {
  address: string;
  /** Every token with a balance, biggest first. */
  holdings: Holding[];
  /** The holdings that were checked, in the order they were checked. */
  rows: ScoredHolding[];
  summary: WalletSummary;
  /** Approvals that would let someone else move the balance. */
  drain: DrainReport;
  note: string | null;
}

export async function scanWallet(
  address: string,
  onProgress?: (done: number, total: number) => void,
): Promise<WalletReport> {
  const holdings = await getWalletTokens(address);
  if (holdings == null) {
    throw new Error('The wallet could not be read right now. Check the address and try again.');
  }
  if (holdings.length === 0) {
    throw new Error('This wallet holds no tokens with a balance.');
  }

  const prices = await fetchDexPrices(holdings.map((holding) => holding.mint));
  const ranked = rankHoldings(holdings, prices);
  const targets = ranked.slice(0, WALLET_SCAN_LIMIT);

  const rows: ScoredHolding[] = [];
  onProgress?.(0, targets.length);
  for (const holding of targets) {
    try {
      // A light scan: the sell test and RugCheck do not score anything, and
      // they would double the time this takes on a phone.
      const scan = await scanToken(holding.mint, { light: true });
      const price = prices[holding.mint];
      rows.push({
        ...holding,
        symbol: scan.symbol,
        name: scan.name,
        score: scan.score,
        verdict: scan.verdict,
        valueUsd: price != null && Number.isFinite(price) ? holding.amount * price : null,
      });
    } catch {
      // A token the token check could not score stays unscored.
      rows.push({
        ...holding,
        symbol: null,
        name: null,
        score: null,
        verdict: null,
        valueUsd: null,
      });
    }
    onProgress?.(rows.length, targets.length);
  }

  return {
    address,
    holdings: ranked,
    rows,
    summary: summariseWallet(rows),
    drain: drainRisk(holdings),
    note:
      ranked.length > targets.length
        ? `Checked the ${targets.length} largest of ${ranked.length} tokens this wallet holds; the rest are not scored.`
        : null,
  };
}
