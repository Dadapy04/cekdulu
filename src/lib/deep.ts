// The deeper checks that run after the score is already on screen.
//
// Everything here is informational: holder groups, the creator's history and
// the liquidity lock proof never change the 0-100 score, and every part
// degrades to an honest "unknown" when the chain does not answer. Each step
// is bounded — a page of signatures, the first few wallets — so a check never
// turns into hundreds of requests.

import {
  fetchDexPair,
  getAccountAmountRaw,
  getLargestAccounts,
  getOldestActivity,
  getSignatures,
  getTokenAccountOwner,
  getTokenSupplyRaw,
  getTransactionFacts,
} from './proxy';
import { clusterHolders, type BundleReport, type HolderFact } from './bundle';
import {
  classifyTokenStatus,
  statusEvidence,
  summariseCreator,
  type CreatorReport,
  type CreatorToken,
  type MarketFacts,
} from './creator';
import { INCINERATOR, ataAddress, readPoolVaults, type TokenScan } from './scan';
import { lpLockState, pctOf, type LockReport } from './lockproof';

export interface DeepCheck {
  /** The top ten holders, grouped where they look like one buyer. */
  bundle: BundleReport | null;
  /** Who made this token, and what their other tokens look like now. */
  creator: CreatorReport | null;
  /** Whether the liquidity is burned or locked, and what proves it. */
  lock: LockReport | null;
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
  // Origins are only attempted for the first ORIGIN_LIMIT holders, so the
  // unattempted ones are not "unreachable": count only what was tried.
  report.missing.origin = facts
    .slice(0, ORIGIN_LIMIT)
    .filter((fact) => fact.funder == null).length;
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
    const attempted = Math.min(ORIGIN_LIMIT, total);
    notes.push(
      `The first transaction of ${report.missing.origin} of ${attempted} wallets checked could not be reached (no history, or too long to page through), so those groups rest on balances only.`,
    );
  }
  return notes;
}

// ---------- Creator history ----------

/** Signatures read to find the mint's creation transaction. */
const CREATOR_TX_LIMIT = 40;
/** The creator's recent transactions that get opened. */
const CREATOR_TX_READ = 8;
/** How many of the creator's other tokens are checked and listed. */
const OTHER_TOKEN_LIMIT = 5;

interface CreatorLookup {
  creator: string | null;
  source: CreatorReport['source'];
  note: string | null;
}

async function findCreator(scan: TokenScan): Promise<CreatorLookup> {
  // An active mint authority is the creator by definition: that wallet can
  // still print supply.
  if (scan.mintAuthority != null) {
    return { creator: scan.mintAuthority, source: 'mint-authority', note: null };
  }
  const oldest = await getOldestActivity(scan.mint, CREATOR_TX_LIMIT);
  if (oldest == null) {
    return {
      creator: null,
      source: null,
      note: 'The mint history could not be read, so the creator is unknown.',
    };
  }
  if (!oldest.complete) {
    return {
      creator: null,
      source: null,
      note: 'This token has too many transactions to reach its first one, so the creator could not be identified.',
    };
  }
  const tx = await getTransactionFacts(oldest.signature);
  if (tx == null) {
    return {
      creator: null,
      source: null,
      note: 'The transaction that created this mint could not be read, so the creator is unknown.',
    };
  }
  if (!tx.createdMints.includes(scan.mint) || tx.feePayer == null) {
    return {
      creator: null,
      source: null,
      note: 'The first transaction that touches this mint does not create it, so the creator could not be identified.',
    };
  }
  return { creator: tx.feePayer, source: 'first-minter', note: null };
}

async function marketStatus(mint: string): Promise<CreatorToken> {
  try {
    // fetchDexPair throws when DexScreener does not answer, and returns null
    // when it answers that there is no market. The two are not the same.
    const pair = await fetchDexPair(mint);
    const market: MarketFacts =
      pair == null
        ? { hasPair: false, liquidityUsd: null, volume24hUsd: null, change24hPct: null }
        : {
            hasPair: true,
            liquidityUsd: pair.liquidityUsd,
            volume24hUsd: pair.volume24hUsd,
            change24hPct: pair.priceChange24hPct,
          };
    return {
      mint,
      status: classifyTokenStatus(market),
      evidence: statusEvidence(market),
      liquidityUsd: market.liquidityUsd,
      change24hPct: market.change24hPct,
    };
  } catch {
    return {
      mint,
      status: 'unknown',
      evidence: 'the market data did not answer',
      liquidityUsd: null,
      change24hPct: null,
    };
  }
}

async function creatorHistory(scan: TokenScan): Promise<CreatorReport> {
  const found = await findCreator(scan);
  if (found.creator == null) return summariseCreator(null, null, [], 0, found.note);

  const signatures = await getSignatures(found.creator, CREATOR_TX_LIMIT);
  if (signatures == null) {
    return summariseCreator(found.creator, found.source, [], 0, "The creator's transactions could not be read.");
  }

  const opened = await Promise.all(
    signatures.slice(0, CREATOR_TX_READ).map((s) => getTransactionFacts(s.signature)),
  );
  const mints: string[] = [];
  for (const tx of opened) {
    for (const mint of tx?.createdMints ?? []) {
      if (mint !== scan.mint && !mints.includes(mint)) mints.push(mint);
    }
  }
  const tokens = await Promise.all(mints.slice(0, OTHER_TOKEN_LIMIT).map(marketStatus));
  return summariseCreator(found.creator, found.source, tokens, opened.length);
}

// ---------- Liquidity lock proof ----------

/** Prove the lock from the chain: the LP mint comes from the pool state, the
 *  supply from the mint, and the incinerator's balance from its own token
 *  account. A locker's percentage is only ever reported, never trusted as
 *  proof on its own. */
async function liquidityLock(scan: TokenScan): Promise<LockReport> {
  const pair = await fetchDexPair(scan.mint).catch(() => null);
  const vaults = pair != null ? await readPoolVaults(pair).catch(() => null) : null;
  const lpMint = vaults?.lpMint ?? null;
  const lockedPct = scan.rugcheck?.lockerPct ?? null;

  if (lpMint == null) {
    return lpLockState({ lpMint: null, burnedPct: null, lockedPct, largestHolderPct: null, unlockAt: null });
  }

  const supply = await getTokenSupplyRaw(lpMint).catch(() => null);
  let burnAta: string | null = null;
  try {
    burnAta = ataAddress(INCINERATOR, lpMint);
  } catch {
    burnAta = null;
  }
  const [burnedRaw, largest] = await Promise.all([
    burnAta != null ? getAccountAmountRaw(burnAta).catch(() => null) : Promise.resolve(null),
    getLargestAccounts(lpMint).catch(() => null),
  ]);

  const burnedPct = pctOf(burnedRaw, supply);
  const outside = (largest ?? []).filter((a) => a.address !== burnAta);
  const biggest = outside.reduce((max, a) => (a.amount > max ? a.amount : max), 0n);
  const largestHolderPct = outside.length > 0 ? pctOf(biggest, supply) : null;

  return lpLockState({ lpMint, burnedPct, lockedPct, largestHolderPct, unlockAt: null });
}

/** Everything the deeper pass found. Runs after the score, on its own. */
export async function deepenToken(scan: TokenScan): Promise<DeepCheck> {
  const notes: string[] = [];
  const bundle = await bundleHolders(scan).catch(() => {
    notes.push('The holder groups could not be built in this check.');
    return null;
  });
  const [creator, lock] = await Promise.all([
    creatorHistory(scan).catch(() => {
      notes.push("The creator's history could not be read in this check.");
      return null;
    }),
    liquidityLock(scan).catch(() => {
      notes.push('The liquidity lock could not be checked in this check.');
      return null;
    }),
  ]);
  return { bundle, creator, lock, notes };
}
