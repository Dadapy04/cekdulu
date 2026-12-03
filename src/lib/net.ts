// The network layer's shared manners: what a failure means, and how hard to
// try again before saying so.
//
// A public RPC answers "429" when it is busy, and a phone on a bad connection
// throws "Failed to fetch" — both are worth one more try after a short wait.
// A 400 from a bad address is not: retrying it just wastes the user's time.
// Every retry is bounded, backs off exponentially, and stops the moment the
// user's own AbortController fires.

export type FailureKind =
  | 'aborted'
  | 'rate-limit'
  | 'timeout'
  | 'server'
  | 'network'
  | 'client'
  | 'other';

/** Failures where trying again can actually help. */
const RETRYABLE: FailureKind[] = ['rate-limit', 'timeout', 'server', 'network'];

function messageOf(err: unknown): string {
  if (err instanceof Error) return err.message;
  return typeof err === 'string' ? err : '';
}

/** An error the user's own cancel produced — never retried, never shown. */
export function abortError(message = 'Aborted'): Error {
  const error = new Error(message);
  error.name = 'AbortError';
  return error;
}

export function isAbort(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

/** Sort a thrown value into the kind of failure it really is. */
export function classifyFailure(err: unknown): FailureKind {
  if (isAbort(err)) return 'aborted';
  const msg = messageOf(err).toLowerCase();
  if (msg === '') return 'other';
  if (/429|rate limit|too many requests/.test(msg)) return 'rate-limit';
  if (/timeout|timed out|took too long/.test(msg)) return 'timeout';
  if (/http 5\d\d|server error|bad gateway|gateway timeout/.test(msg)) return 'server';
  if (/failed to fetch|networkerror|network error|load failed|econn|cors|socket/.test(msg)) {
    return 'network';
  }
  if (/http 4\d\d/.test(msg)) return 'client';
  return 'other';
}

export function canRetry(err: unknown): boolean {
  return RETRYABLE.includes(classifyFailure(err));
}

/** Wait, unless the user cancels first. */
export function sleep(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted === true) {
      reject(abortError());
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export interface BackoffOptions {
  /** Total tries, including the first. */
  attempts?: number;
  baseMs?: number;
  maxMs?: number;
  signal?: AbortSignal | null;
}

/** Run `fn`, retrying only the failures that a retry can fix.
 *  Waits 400 ms, then 800 ms, then 1.6 s (plus jitter), capped at 4 s. */
export async function withBackoff<T>(
  fn: () => Promise<T>,
  options: BackoffOptions = {},
): Promise<T> {
  const attempts = Math.max(1, options.attempts ?? 3);
  const baseMs = options.baseMs ?? 400;
  const maxMs = options.maxMs ?? 4_000;
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    if (options.signal?.aborted === true) throw abortError();
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt === attempts || !canRetry(err)) throw err;
      const wait = Math.min(maxMs, baseMs * 2 ** (attempt - 1)) + Math.floor(Math.random() * 120);
      await sleep(wait, options.signal ?? null);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('The request failed.');
}

/** An AbortSignal that fires on a timeout or when the parent signal aborts.
 *  `done()` clears the timer and unhooks the listener — always call it. */
export function timeoutSignal(
  ms: number,
  parent?: AbortSignal | null,
): { signal: AbortSignal; done: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  const onAbort = (): void => controller.abort();
  if (parent != null) {
    if (parent.aborted) controller.abort();
    else parent.addEventListener('abort', onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    done: () => {
      clearTimeout(timer);
      parent?.removeEventListener('abort', onAbort);
    },
  };
}
