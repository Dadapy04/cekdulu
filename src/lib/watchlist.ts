// Watchlist: tokens the user wants to keep an eye on.
//
// There is no account and no server: the list lives in localStorage, holds
// at most 10 tokens, and every entry stores the score that was seen so a later
// check can say "the score dropped". The list itself never contains a
// result — tapping an entry re-runs the check live.

export interface WatchedItem {
  mint: string;
  symbol: string;
  name: string;
  verdict: string;
  score: number;
  at: string;
}

const KEY = 'checkfirst.watch.v1';
const MAX = 10;

function isItem(value: unknown): value is WatchedItem {
  if (value == null || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.mint === 'string' &&
    v.mint.trim() !== '' &&
    typeof v.symbol === 'string' &&
    typeof v.name === 'string' &&
    (v.verdict === 'Safe' || v.verdict === 'Caution' || v.verdict === 'High Risk') &&
    typeof v.score === 'number' &&
    Number.isFinite(v.score) &&
    typeof v.at === 'string'
  );
}

function readAll(): WatchedItem[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw == null) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isItem).slice(0, MAX);
  } catch {
    return [];
  }
}

function writeAll(items: WatchedItem[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    // Private mode or a full quota: a watchlist is a convenience, never core.
  }
}

/** Add or refresh one token, newest first, at most MAX entries. Pure. */
export function mergeWatch(list: WatchedItem[], item: WatchedItem): WatchedItem[] {
  return [item, ...list.filter((w) => w.mint !== item.mint)].slice(0, MAX);
}

/** Points lost since the saved check — never negative, never invented. Pure. */
export function scoreDrop(saved: number, current: number): number {
  if (!Number.isFinite(saved) || !Number.isFinite(current)) return 0;
  return Math.max(0, Math.round(saved - current));
}

export function loadWatch(): WatchedItem[] {
  return readAll();
}

export function addToWatch(item: WatchedItem): WatchedItem[] {
  const list = mergeWatch(readAll(), item);
  writeAll(list);
  return list;
}

export function removeFromWatch(mint: string): WatchedItem[] {
  const list = readAll().filter((w) => w.mint !== mint);
  writeAll(list);
  return list;
}
