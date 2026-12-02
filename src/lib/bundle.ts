// Bundle detection: do the top holders belong to one person?
//
// A "bundle" is one buyer holding supply in several wallets. Three signals
// count, and each one is named on screen so a reader can judge how strong the
// evidence is:
//   funder — both wallets were first funded by the same wallet;
//   time   — both wallets first appeared on chain within two minutes;
//   amount — the balances are near-identical, which is what a script that
//            splits a bag evenly produces.
// A fourth, stronger fact sits on top: the same wallet can simply control two
// token accounts.
//
// Informational only. Nothing in this module touches the 0-100 score.
//
// This file has no imports on purpose: the offline self-test
// (scripts/test-logic.ts) checks it without loading web3.js or the network.

export type BundleSignal = 'wallet' | 'funder' | 'time' | 'amount';

export interface HolderFact {
  /** The token account, as getTokenLargestAccounts returned it. */
  address: string;
  /** The wallet that controls it, when the owner could be read. */
  owner: string | null;
  /** Share of supply, exactly as the score counts it. */
  sharePct: number;
  /** The wallet that first funded it — only claimed when the whole history
   *  was read, so an old transaction is never mistaken for the origin. */
  funder: string | null;
  /** Unix seconds of the wallet's first transaction, under the same rule. */
  firstSeenAt: number | null;
}

export interface HolderGroup {
  /** Stable id: the smallest member token account. */
  key: string;
  /** Member token accounts, biggest holder first. */
  holders: string[];
  /** Wallets behind those accounts, when they could be read. */
  owners: string[];
  size: number;
  sharePct: number;
  signals: BundleSignal[];
}

export interface BundleReport {
  groups: HolderGroup[];
  biggest: HolderGroup | null;
  /** True when one group of two or more wallets controls a large share. */
  flag: boolean;
  /** The score's own concentration band for the biggest group. */
  band: string;
  /** The mint authority / creator, when it still holds supply. */
  devWallet: { wallet: string; sharePct: number } | null;
  /** How many facts were missing, so the UI can say what it did not know. */
  missing: { owner: number; origin: number };
  notes: string[];
}

/** Wallets joining hands within this many seconds look scripted. */
export const TIME_WINDOW_SECONDS = 120;
/** Balances within this relative difference count as an even split. */
export const AMOUNT_REL_TOLERANCE = 0.02;
/** Below this share a balance is dust and never links two wallets. */
export const AMOUNT_MIN_SHARE_PCT = 0.05;
/** One group this big is worth a flag — the score's own "concentrated" line. */
export const BUNDLE_FLAG_PCT = 30;
/** A creator still holding this much is worth naming. */
export const DEV_FLAG_PCT = 10;

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** The score's concentration bands, so the bundle flag speaks the same
 *  language as the holder score: <20 / <30 / <40 / <50 / <70 / >=70. */
export function concentrationBand(pct: number): string {
  if (pct < 20) return 'broadly shared';
  if (pct < 30) return 'concentrated';
  if (pct < 40) return 'heavy';
  if (pct < 50) return 'very heavy';
  if (pct < 70) return 'dominant';
  return 'almost everything';
}

function sameAmount(a: number, b: number): boolean {
  const max = Math.max(a, b);
  if (max < AMOUNT_MIN_SHARE_PCT) return false;
  return Math.abs(a - b) <= max * AMOUNT_REL_TOLERANCE;
}

function sameTime(a: number | null, b: number | null): boolean {
  if (a == null || b == null) return false;
  return Math.abs(a - b) <= TIME_WINDOW_SECONDS;
}

/** Group the holders. Pure: the same facts always give the same groups. */
export function clusterHolders(facts: HolderFact[], devWallet: string | null = null): BundleReport {
  const n = facts.length;
  const parent = facts.map((_, i) => i);
  const find = (start: number): number => {
    let i = start;
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const union = (a: number, b: number): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const edges: { i: number; j: number; signals: BundleSignal[] }[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = facts[i];
      const b = facts[j];
      const signals: BundleSignal[] = [];
      if (a.owner != null && b.owner != null && a.owner === b.owner) signals.push('wallet');
      if (a.funder != null && b.funder != null && a.funder === b.funder) signals.push('funder');
      if (sameTime(a.firstSeenAt, b.firstSeenAt)) signals.push('time');
      if (sameAmount(a.sharePct, b.sharePct)) signals.push('amount');
      if (signals.length > 0) edges.push({ i, j, signals });
    }
  }
  for (const e of edges) union(e.i, e.j);

  const byRoot = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    const members = byRoot.get(r);
    if (members == null) byRoot.set(r, [i]);
    else members.push(i);
  }

  const groups: HolderGroup[] = [];
  for (const members of byRoot.values()) {
    const set = new Set<BundleSignal>();
    for (const e of edges) {
      if (members.includes(e.i) && members.includes(e.j)) {
        for (const s of e.signals) set.add(s);
      }
    }
    const sorted = [...members].sort((a, b) => facts[b].sharePct - facts[a].sharePct);
    const holders = sorted.map((i) => facts[i].address);
    const owners = sorted.map((i) => facts[i].owner).filter((o): o is string => o != null);
    groups.push({
      key: [...holders].sort()[0] ?? `g${groups.length}`,
      holders,
      owners: [...new Set(owners)],
      size: holders.length,
      sharePct: round2(sorted.reduce((s, i) => s + facts[i].sharePct, 0)),
      signals: [...set],
    });
  }
  groups.sort((a, b) => b.sharePct - a.sharePct || b.size - a.size);

  const biggest = groups.length > 0 ? groups[0] : null;
  const dev = devWallet != null ? facts.find((f) => f.owner === devWallet) : undefined;

  return {
    groups,
    biggest,
    flag: biggest != null && biggest.size > 1 && biggest.sharePct >= BUNDLE_FLAG_PCT,
    band: concentrationBand(biggest?.sharePct ?? 0),
    devWallet:
      dev != null ? { wallet: dev.owner ?? devWallet ?? '', sharePct: dev.sharePct } : null,
    missing: {
      owner: facts.filter((f) => f.owner == null).length,
      origin: facts.filter((f) => f.funder == null).length,
    },
    notes: [],
  };
}

/** Plain-English name for a signal, used by the UI. */
export function signalLabel(signal: BundleSignal): string {
  switch (signal) {
    case 'wallet':
      return 'same wallet';
    case 'funder':
      return 'funded by the same wallet';
    case 'time':
      return 'created at the same time';
    default:
      return 'near-identical balances';
  }
}
