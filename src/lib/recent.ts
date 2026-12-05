// Local-only memory of the last few checks, per kind.
//
// There is no backend and no account: the list lives in localStorage,
// holds at most six entries per kind, and every entry stores the input
// that was pasted so tapping it re-runs the check for real (never a
// cached score). Anything unreadable is dropped instead of trusted.

export interface RecentItem {
  kind: 'token' | 'link';
  input: string;
  label: string;
  verdict: string;
  score: number;
  at: string;
}

const KEY = 'checkfirst.recent.v1';
const MAX = 6;

function isItem(value: unknown): value is RecentItem {
  if (value == null || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    (v.kind === 'token' || v.kind === 'link') &&
    typeof v.input === 'string' &&
    v.input.trim() !== '' &&
    typeof v.label === 'string' &&
    (v.verdict === 'Safe' || v.verdict === 'Caution' || v.verdict === 'High Risk') &&
    typeof v.score === 'number' &&
    typeof v.at === 'string'
  );
}

function readAll(): RecentItem[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw == null) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isItem).slice(0, MAX * 2);
  } catch {
    return [];
  }
}

function writeAll(items: RecentItem[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    // Private mode or a full quota: recents are a convenience, never core.
  }
}

export function loadRecent(kind: RecentItem['kind']): RecentItem[] {
  return readAll().filter((r) => r.kind === kind);
}

/** Add one entry and return the updated list for that kind. The same
 *  input never appears twice — it moves to the front instead. */
export function pushRecent(item: RecentItem): RecentItem[] {
  const rest = readAll().filter(
    (r) => !(r.kind === item.kind && r.input === item.input),
  );
  const sameKind = [item, ...rest.filter((r) => r.kind === item.kind)].slice(0, MAX);
  const otherKind = rest.filter((r) => r.kind !== item.kind);
  writeAll([...sameKind, ...otherKind]);
  return sameKind;
}

export function clearRecent(kind: RecentItem['kind']): void {
  writeAll(readAll().filter((r) => r.kind !== kind));
}

/** The Explore leaderboard strip, from real checks only. Recents never
 *  hold demo data (a demo result is never written there), so the strip
 *  cannot show one. Safest = highest score first, riskiest = lowest
 *  score first; each side keeps at most `count` entries. Pure. */
export function topAndBottom(
  items: RecentItem[],
  count: number = 3,
): { safest: RecentItem[]; riskiest: RecentItem[] } {
  const tokens = items.filter((r) => r.kind === 'token');
  const safest = [...tokens].sort((a, b) => b.score - a.score).slice(0, count);
  const riskiest = [...tokens].sort((a, b) => a.score - b.score).slice(0, count);
  return { safest, riskiest };
}
