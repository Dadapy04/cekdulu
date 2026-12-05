// Live evidence for a link check: where a link really ends up.
//
// The heuristic in ./linkcheck reads the address only. This module asks the
// CheckFirst Worker to look at the address the way a browser would — follow
// its redirects (max 5, 8 s), report the final URL and the HTTP status — and
// turns that into extra findings.
//
// Evidence can only ever RAISE the risk: it is added to the heuristic score
// (never replaces it) and the verdict is taken as the worse of the two. When
// the Worker cannot answer (not redeployed, offline, rate-limited) the caller
// keeps the heuristic result and says so on screen — a check never blocks on
// this.

import type { LinkCheck, LinkFlag } from './linkcheck';

export interface RedirectHop {
  from: string;
  to: string;
  status: number;
}

export interface LinkEvidence {
  finalUrl: string;
  redirectChain: RedirectHop[];
  status: number;
  contentType: string;
}

/** The Worker that also serves the AI explanations. A public URL, not a key. */
const DEFAULT_WORKER = 'https://cekdulu-ai.dadapy04.workers.dev';

/** Read lazily: `import.meta.env` does not exist when the offline self-test
 *  imports this module under Node. */
function workerBase(): string {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const configured = (env?.VITE_AI_PROXY_URL ?? '').trim();
  return (configured !== '' ? configured : DEFAULT_WORKER).replace(/\/+$/, '');
}

const RANK: Record<string, number> = { Safe: 0, Caution: 1, 'High Risk': 2 };
const FLAG_RANK: Record<LinkFlag['level'], number> = { high: 0, medium: 1, low: 2 };

/** The worse of two verdicts — evidence is never allowed to soften a call. */
export function verdictAtLeast(a: LinkCheck['verdict'], b: LinkCheck['verdict']): LinkCheck['verdict'] {
  return (RANK[b] ?? 2) > (RANK[a] ?? 2) ? b : a;
}

/** Host of a URL, or null when it does not parse. */
export function hostOf(url: string): string | null {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
    return host === '' ? null : host;
  } catch {
    return null;
  }
}

/** Add fetched evidence to a heuristic result. Pure: the input is untouched,
 *  the score only goes up, and the flag list stays sorted high → low. */
export function applyEvidence(check: LinkCheck, evidence: LinkEvidence): LinkCheck {
  const flags: LinkFlag[] = [...check.flags];
  let risk = check.riskScore;

  const finalHost = hostOf(evidence.finalUrl);
  const hops = evidence.redirectChain.length;
  const moved = finalHost != null && finalHost !== check.host;

  if (moved) {
    risk += 20;
    flags.push({
      level: 'high',
      label: 'Redirects to another domain',
      detail:
        `Opening it goes through ${hops} redirect${hops === 1 ? '' : 's'} and lands on ` +
        `${finalHost}, not ${check.host}. Link shorteners do this — and so do phishing links.`,
    });
  } else if (hops > 0) {
    risk += 6;
    flags.push({
      level: 'low',
      label: `Redirects ${hops} time${hops === 1 ? '' : 's'}`,
      detail: `It ends on ${finalHost ?? check.host}, the same domain it starts on.`,
    });
  }

  if (evidence.status >= 400) {
    risk += 20;
    flags.push({
      level: 'high',
      label: `The address answers with HTTP ${evidence.status}`,
      detail:
        'Instead of a page, the address returns an error. That can be a taken-down scam — ' +
        'or a trap that only answers on some devices.',
    });
  }

  const type = evidence.contentType.split(';')[0].trim().toLowerCase();
  if (type !== '' && type !== 'text/html' && type !== 'application/xhtml+xml') {
    risk += 5;
    flags.push({
      level: 'low',
      label: 'Not a web page',
      detail: `The address serves ${type} instead of a page you can read.`,
    });
  }

  const score = Math.min(100, risk);
  const fromScore: LinkCheck['verdict'] =
    score >= 40 ? 'High Risk' : score >= 15 ? 'Caution' : 'Safe';

  return {
    ...check,
    riskScore: score,
    verdict: verdictAtLeast(check.verdict, fromScore),
    flags: flags.sort((a, b) => FLAG_RANK[a.level] - FLAG_RANK[b.level]),
  };
}

/** Ask the Worker to look at the link. Returns null on any failure, always
 *  within 10 s — the caller keeps the heuristic result in that case. */
export async function fetchLinkEvidence(url: string): Promise<LinkEvidence | null> {
  const endpoint = `${workerBase()}/fetch-link?url=${encodeURIComponent(url)}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      credentials: 'omit',
      headers: { Accept: 'application/json' },
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as Partial<LinkEvidence>;
    if (typeof json.finalUrl !== 'string' || typeof json.status !== 'number') return null;
    const chain = Array.isArray(json.redirectChain)
      ? json.redirectChain.filter(
          (hop): hop is RedirectHop =>
            hop != null &&
            typeof hop.from === 'string' &&
            typeof hop.to === 'string' &&
            typeof hop.status === 'number',
        )
      : [];
    return {
      finalUrl: json.finalUrl,
      redirectChain: chain,
      status: json.status,
      contentType: typeof json.contentType === 'string' ? json.contentType : '',
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
