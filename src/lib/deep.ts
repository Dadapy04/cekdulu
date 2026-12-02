// The deeper checks that run after the score is already on screen.
//
// Everything here is informational: holder groups, the creator's history and
// the liquidity lock proof never change the 0-100 score, and every part
// degrades to an honest "unknown" when the chain does not answer. Each step
// is bounded — a page of signatures, the first few wallets — so a check never
// turns into hundreds of requests.

import { getOldestActivity, getTokenAccountOwner, getTransactionFacts } from './proxy';
import { clusterHolders, type BundleReport, type HolderFact } from './bundle';
import type { TokenScan } from './scan';

export interface DeepCheck {
  /** The top ten holders, grouped where they look like one buyer. */
  bundle: BundleReport | null;
  /** What could not be done, in plain words. */
  notes: string[];
}

/** How many holder wallets get their funding history read. Each one costs
 *  two RPC calls, and a bundle shows up at the top of the list. */
const ORIGIN_LIMIT = 5;

/**
 * Cluster the ten largest holders into wallets that look like one buyer.
 */
async function bundleHolders(scan: TokenScan): Promise<BundleReport | null> {
  const holders = scan.top10Holders;
  if (holders.length === 0) return null;

  const owners = await Promise.all(holders.map((h) => getTokenAccountOwner(h.address)));
  const facts: HolderFact[] = holders.map((h, index) => ({
    address: h.address,
    owner: owners[index],
    sharePct: h.sharePct,
    funder: null,
    firstSeenAt: null,
  }));

  // A wallet's origin is only claimed when its whole history fit in one page:
  // otherwise the oldest transaction we can see is just an old one, not the
  // wallet's first, and calling it the funder would be a guess.
  const origins = await Promise.all(
    facts.slice(0, ORIGIN_LIMIT).map(async (fact) => {
      if (fact.owner == null) return null;
      const oldest = await getOldestActivity(fact.owner);
      if (oldest == null || !oldest.complete) return null;
      const tx = await getTransactionFacts(oldest.signature);
      return {
        funder: tx?.funders[0] ?? null,
        firstSeenAt: tx?.blockTime ?? oldest.blockTime,
      };
    }),
  );
  origins.forEach((origin, index) => {
    if (origin == null) return;
    facts[index].funder = origin.funder;
    facts[index].firstSeenAt = origin.firstSeenAt;
  });

  const report = clusterHolders(facts, scan.mintAuthority);
  report.notes = buildBundleNotes(facts, report);
  return report;
}

function buildBundleNotes(facts: HolderFact[], report: BundleReport): string[] {
  const notes: string[] = [];
  const total = facts.length;
  if (report.missing.owner > 0) {
    notes.push(
      `${report.missing.owner} of ${total} token accounts could not be traced to a wallet, so each is counted as its own holder.`,
    );
  }
  if (report.missing.origin > 0) {
    notes.push(
      `The first transaction of ${report.missing.origin} of ${total} wallets could not be reached (no history, or too long to page through), so those groups rest on balances only.`,
    );
  }
  return notes;
}

/** Everything the deeper pass found. Runs after the score, on its own. */
export async function deepenToken(scan: TokenScan): Promise<DeepCheck> {
  const notes: string[] = [];
  const bundle = await bundleHolders(scan).catch(() => {
    notes.push('The holder groups could not be built in this check.');
    return null;
  });
  return { bundle, notes };
}
