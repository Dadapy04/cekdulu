// A two-minute cache for the expensive on-chain reads.
//
// The score is never cached: it is recomputed from the same figures every
// time, so a chip that says "tap to check again" still recalculates. What is
// cached is the reading itself — the mint account, the holder list, the pair,
// RugCheck, a Jupiter quote — so checking the same token twice in two minutes
// does not hammer a public RPC for identical answers.
//
// Two layers: an in-memory map that always works, and a localStorage mirror
// for the plain-JSON results so a reload within the TTL is fast too. Anything
// that cannot be serialised (BigInt amounts) simply stays in memory.
//
// A read never deletes what it read. An entry past its TTL is a miss for
// cacheGet, but it stays put, because cachePeek exists to use the last reading
// and say how old it is when a live read fails. Only cacheDrop (the "check it
// again" button) and cacheClear remove entries, plus a cap that keeps a very
// long session from growing the map without bound.

const PREFIX = 'cf-cache:';
const memory = new Map<string, { at: number; value: unknown }>();

/** Most entries the in-memory map holds. A wallet scan touches a few hundred
 *  keys at most; beyond that the oldest are dropped, never the newest. */
const MAX_ENTRIES = 300;

interface Store {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** localStorage, when the browser gives us one (it may be blocked). */
function storage(): Store | null {
  try {
    const store = (globalThis as { localStorage?: Store }).localStorage;
    return store ?? null;
  } catch {
    return null;
  }
}

/** A fresh entry, or null when there is none or it is past its TTL. An entry
 *  past its TTL is only a miss here: it is kept, so cachePeek can still use
 *  the last reading and say how old it is. */
export function cacheGet<T>(key: string, ttlMs: number): T | null {
  const now = Date.now();
  const local = memory.get(key);
  if (local != null) {
    return now - local.at <= ttlMs ? (local.value as T) : null;
  }
  const store = storage();
  if (store == null) return null;
  try {
    const raw = store.getItem(PREFIX + key);
    if (raw == null) return null;
    const parsed = JSON.parse(raw) as { at?: number; value?: unknown };
    if (typeof parsed.at !== 'number') return null;
    if (now - parsed.at > ttlMs) return null;
    return (parsed.value ?? null) as T | null;
  } catch {
    return null;
  }
}

export function cacheSet(key: string, value: unknown): void {
  const at = Date.now();
  const store = storage();
  memory.set(key, { at, value });
  trim(store);
  if (store == null) return;
  try {
    store.setItem(PREFIX + key, JSON.stringify({ at, value }));
  } catch {
    // BigInt, quota, or a locked store: the memory copy is enough.
  }
}

/** Keep the in-memory map bounded without touching entries that are still
 *  useful: only the oldest go, and their mirror goes with them. */
function trim(store: Store | null): void {
  if (memory.size <= MAX_ENTRIES) return;
  const oldest = [...memory.entries()].sort((a, b) => a[1].at - b[1].at);
  const drop = memory.size - MAX_ENTRIES / 2;
  for (let i = 0; i < drop; i += 1) {
    const key = oldest[i][0];
    memory.delete(key);
    try {
      store?.removeItem(PREFIX + key);
    } catch {
      // nothing to do
    }
  }
}

/** Forget one entry — used by "check again", which must read live. */
export function cacheDrop(key: string): void {
  memory.delete(key);
  const store = storage();
  try {
    store?.removeItem(PREFIX + key);
  } catch {
    // nothing to do
  }
}

/**
 * A stale entry, with its age, for when a live read fails: the check can still
 * run on the last reading and say how old it is. Null when nothing was stored,
 * or when the entry is older than `maxAgeMs` — an old reading is never passed
 * off as a fresh one.
 */
export function cachePeek<T>(key: string, maxAgeMs: number): { value: T; ageMs: number } | null {
  const now = Date.now();
  const local = memory.get(key);
  if (local != null) {
    const ageMs = now - local.at;
    return ageMs <= maxAgeMs ? { value: local.value as T, ageMs } : null;
  }
  const store = storage();
  if (store == null) return null;
  try {
    const raw = store.getItem(PREFIX + key);
    if (raw == null) return null;
    const parsed = JSON.parse(raw) as { at?: number; value?: unknown };
    if (typeof parsed.at !== 'number') return null;
    const ageMs = now - parsed.at;
    if (ageMs > maxAgeMs) return null;
    return { value: (parsed.value ?? null) as T, ageMs };
  } catch {
    return null;
  }
}

/** Drop every entry this app wrote. Used by the offline self-test. */
export function cacheClear(): void {
  memory.clear();
  const store = storage();
  if (store == null) return;
  try {
    for (const key of Object.keys(store)) {
      if (key.startsWith(PREFIX)) store.removeItem(key);
    }
  } catch {
    // nothing to do
  }
}

/**
 * Read through the cache: return a fresh entry, otherwise load, then store.
 * `fresh` skips the read (the user asked to check again) and refreshes the
 * entry for the next caller. Null results are never cached — a failure should
 * not be remembered for two minutes.
 */
export async function cached<T>(
  key: string,
  ttlMs: number,
  load: () => Promise<T | null>,
  fresh = false,
): Promise<T | null> {
  if (fresh) cacheDrop(key);
  else {
    const hit = cacheGet<T>(key, ttlMs);
    if (hit != null) return hit;
  }
  const value = await load();
  if (value != null) cacheSet(key, value);
  return value;
}
