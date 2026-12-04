// AI explanation layer for CheckFirst (original code).
//
// explainWithAI() POSTs { prompt } to a server-side proxy whose URL
// comes from VITE_AI_PROXY_URL. The API key lives on the proxy —
// this bundle never holds a key and never calls an AI API directly.
// When the proxy is unset or unreachable, a labelled template
// explanation is returned instead. The UI always shows which one
// the user is reading. Prompts are English, so explanations come
// back in English.

import type { TokenScan } from './scan';
import type { LinkCheck } from './linkcheck';
import {
  auditCitations,
  buildTokenEvidence,
  tokenPrompt,
  type EvidenceLine,
} from './evidence';

export interface AIExplanation {
  text: string;
  source: 'ai' | 'template';
  /** Set when an AI draft was replaced, so the reader knows why. */
  note?: string;
}

/** The Worker that answers explanations — a public URL, not a key. It is the
 *  same fallback the deploy workflow uses, so a build without the env var
 *  still gets AI answers instead of silently dropping to the template. */
const DEFAULT_AI_URL = 'https://cekdulu-ai.dadapy04.workers.dev';

/** Read lazily: `import.meta.env` does not exist when the offline self-test
 *  imports this module under Node. */
function aiUrl(): string | null {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    const configured = (env?.VITE_AI_PROXY_URL ?? '').trim();
    return configured === '' ? DEFAULT_AI_URL : configured;
  } catch {
    return DEFAULT_AI_URL;
  }
}

interface ProxyReply {
  text?: string;
  reply?: string;
  explanation?: string;
  choices?: { message?: { content?: string } }[];
}

/** Try the AI proxy once (15s timeout). Returns null on any failure
 *  so the caller can fall back to the template. */
export async function explainWithAI(prompt: string): Promise<string | null> {
  const url = aiUrl();
  if (url == null) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15_000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt }),
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as ProxyReply;
    const text =
      json.text ?? json.reply ?? json.explanation ?? json.choices?.[0]?.message?.content ?? null;
    if (text == null) return null;
    // A reply that hit the token cap stopped mid-sentence: keep only what
    // reads as complete sentences.
    const sentence = trimToSentence(text);
    return sentence === '' ? null : sentence;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function verdictLine(score: number, verdict: string): string {
  if (verdict === 'Safe') {
    return `Score ${score}/100 — verdict Safe. No major red flags were detected in this check.`;
  }
  if (verdict === 'Caution') {
    return `Score ${score}/100 — verdict Caution. There are a few things worth looking at before you decide.`;
  }
  return `Score ${score}/100 — verdict High Risk. The danger signals are strong — do not rush in.`;
}

/** Honest template explanation for a token scan. It quotes the same evidence
 *  the AI is given, and says "not available" wherever a figure is missing. */
export function templateExplainToken(scan: TokenScan): string {
  const lines: string[] = [];
  lines.push(
    `${scan.name} (${scan.symbol}) — ${verdictLine(scan.score, scan.verdict)}`,
  );
  const facts: EvidenceLine[] = buildTokenEvidence(scan);
  const find = (label: string): string =>
    facts.find((line) => line.label === label)?.text ?? 'not available';
  lines.push(
    `The figures it used: mint authority ${find('Mint authority')}, freeze authority ${find('Freeze authority')}, ` +
      `top-10 holders ${find('Top-10 holders')}, largest holder ${find('Largest holder')}, ` +
      `LP locked ${find('LP locked')}, pool liquidity ${find('Pool liquidity')}.`,
  );
  lines.push(
    `Holder score ${find('Holder score')}; liquidity and market ${find('Liquidity and market score')}. ` +
      `Sell test: ${find('Sell test')}.`,
  );
  if (scan.holdersUnavailable) {
    lines.push(
      'Holder data could not be read during this check, so the score is capped at 79. Check again in a moment for the complete picture.',
    );
  }
  if (scan.reasons.length > 0) {
    lines.push('The thing to watch most: ' + scan.reasons[0]);
  }
  lines.push(
    'This is an automated check of on-chain data, not financial advice. Always do your own research before buying anything.',
  );
  return lines.join('\n\n');
}

/** Honest template explanation for a link check, naming where the link really
 *  ends up when the redirect chain is known. */
export function templateExplainLink(check: LinkCheck, destination?: string | null): string {
  const lines: string[] = [];
  if (check.verdict === 'Safe') {
    lines.push(
      `The link ${check.host} shows none of the usual suspicious traits. Still be careful: this check only looks at the address pattern, not the page behind it.`,
    );
  } else if (check.verdict === 'Caution') {
    lines.push(
      `The link ${check.host} has ${check.flags.length} traits worth doubting. Do not log in or connect a wallet through it until you are sure where it comes from.`,
    );
  } else {
    lines.push(
      `The link ${check.host} shows strong signs of a scam (${check.flags.length} findings). Do not open it, do not log in, do not connect a wallet. Report it and block it.`,
    );
  }
  if (destination != null && destination !== check.host) {
    lines.push(`It really ends up on ${destination}, not on ${check.host}.`);
  }
  if (check.flags.length > 0) {
    lines.push('Main finding: ' + check.flags[0].detail);
  }
  lines.push(
    'This is a heuristic check (address patterns), not a verdict from a security vendor. If in doubt, type the real site address into your browser yourself.',
  );
  return lines.join('\n\n');
}

/** Explain a token scan: AI when available and evidence-backed, template
 *  otherwise. An AI draft that quotes a figure the check did not produce is
 *  thrown away rather than shown. */
export async function explainToken(scan: TokenScan): Promise<AIExplanation> {
  const evidence = buildTokenEvidence(scan);
  const ai = await explainWithAI(tokenPrompt(evidence));
  if (ai != null) {
    const audit = auditCitations(ai, evidence);
    if (audit.ok) return { text: ai, source: 'ai' };
    return {
      text: templateExplainToken(scan),
      source: 'template',
      note: `The AI draft quoted ${
        audit.unsupported.length === 1 ? 'a figure' : 'figures'
      } that are not in this check (${audit.unsupported.slice(0, 3).join(', ')}), so this explanation was written from the check data instead.`,
    };
  }
  return { text: templateExplainToken(scan), source: 'template' };
}

/** Cut an answer back to its last complete sentence. A reply that ran into the
 *  token cap stopped mid-sentence ("… to steal your"), and half a sentence reads
 *  as broken text. Pure; an answer with no complete sentence is left alone
 *  rather than cut to nothing. */
export function trimToSentence(text: string): string {
  const trimmed = text.trim();
  if (trimmed === '' || /[.!?…]["')\]]?$/.test(trimmed)) return trimmed;
  const cut = Math.max(
    trimmed.lastIndexOf('.'),
    trimmed.lastIndexOf('!'),
    trimmed.lastIndexOf('?'),
  );
  if (cut <= 0) return trimmed;
  const sentence = trimmed.slice(0, cut + 1).trim();
  return sentence.split(/\s+/).length >= 4 ? sentence : trimmed;
}

/** The answer shapes that call a risky link safe. Only High Risk is audited:
 *  "Caution" may honestly be described as "worth a second look". */
const CONTRADICTS_VERDICT: Record<string, RegExp> = {
  'High Risk':
    /\b(is|looks|seems|appears|sounds)\s+(perfectly\s+|completely\s+|totally\s+|very\s+|quite\s+)?(safe|secure|legitimate|trusted|fine)\b|\bno risk\b/i,
};

/** An AI answer that contradicts the verdict it was given is thrown away, the
 *  same way a quoted figure the check did not produce is. Live, the model wrote
 *  "this link looks safe … a trusted extension" under a HIGH RISK 75/100. Pure. */
export function contradictsVerdict(verdict: string, text: string): boolean {
  const pattern = CONTRADICTS_VERDICT[verdict];
  return pattern != null && pattern.test(text);
}

/** Explain a link check: AI when available and consistent with the verdict,
 *  template otherwise. `destination` is the host the redirects really land on,
 *  when the live fetch could follow them: an answer that never names it (live,
 *  the model said only "a different website") is replaced by the template. */
export async function explainLink(
  check: LinkCheck,
  destination?: string | null,
): Promise<AIExplanation> {
  const prompt =
    `Answer in English only. Explain this link check in simple English anyone can follow, ` +
    `in at most 4 short sentences. Domain ${check.host}, verdict ${check.verdict}, ` +
    `findings: ${check.flags.map((f) => f.detail).join(' ')}. ` +
    `The verdict ${check.verdict} is final: never call a ${check.verdict} link safe, ` +
    `trusted or legitimate` +
    (destination != null
      ? `, and say that it really ends up on ${destination}`
      : '') +
    '.';
  const ai = await explainWithAI(prompt);
  if (ai != null) {
    const named =
      destination == null || destination === check.host || ai.includes(destination);
    if (!contradictsVerdict(check.verdict, ai) && named) {
      return { text: ai, source: 'ai' };
    }
    return {
      text: templateExplainLink(check, destination),
      source: 'template',
      note: contradictsVerdict(check.verdict, ai)
        ? `The AI draft called a ${check.verdict} link safe, so this explanation was written from the check itself instead.`
        : `The AI draft did not name where the link really ends up (${destination}), so this explanation was written from the check itself instead.`,
    };
  }
  return { text: templateExplainLink(check, destination), source: 'template' };
}
