// Shareable deep links: ?token=<mint or token link> and ?link=<url>.
//
// The app is a static site on GitHub Pages, so a result cannot be stored
// anywhere — instead the link carries only the INPUT, and opening it re-runs
// the check live. A shared link therefore never shows a stale or forged
// score, and a link check only ever runs the in-browser heuristic: the
// address is never fetched or opened.

export type ShareKind = 'token' | 'link';

export interface ShareTarget {
  kind: ShareKind;
  value: string;
}

/** Longest input a share link may carry. Longer values are ignored rather
 *  than truncated, so a mangled link can never run a different check. */
const MAX_LEN = 600;

export function buildShareUrl(base: string, kind: ShareKind, value: string): string {
  const params = new URLSearchParams();
  params.set(kind, value);
  return `${base}?${params.toString()}`;
}

/** Read the share target from a location.search string, or null when the
 *  page was opened normally (or with an empty / oversized / unknown param).
 *  When both ?token= and ?link= are present and non-empty, ?token= wins:
 *  the loop checks token first and returns on the first hit. */
export function parseShareParams(search: string): ShareTarget | null {
  const params = new URLSearchParams(search);
  for (const kind of ['token', 'link'] as const) {
    const raw = params.get(kind);
    if (raw == null) continue;
    const value = raw.trim();
    if (value !== '' && value.length <= MAX_LEN) return { kind, value };
  }
  return null;
}
