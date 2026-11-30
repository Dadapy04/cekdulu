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

export interface AIExplanation {
  text: string;
  source: 'ai' | 'template';
}

const AI_URL = import.meta.env.VITE_AI_PROXY_URL as string | undefined;

interface ProxyReply {
  text?: string;
  reply?: string;
  explanation?: string;
  choices?: { message?: { content?: string } }[];
}

/** Try the AI proxy once (15s timeout). Returns null on any failure
 *  so the caller can fall back to the template. */
export async function explainWithAI(prompt: string): Promise<string | null> {
  if (AI_URL == null || AI_URL.trim() === '') return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15_000);
  try {
    const res = await fetch(AI_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt }),
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as ProxyReply;
    const text =
      json.text ?? json.reply ?? json.explanation ?? json.choices?.[0]?.message?.content ?? null;
    return text != null && text.trim() !== '' ? text.trim() : null;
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

/** Honest template explanation for a token scan. */
export function templateExplainToken(scan: TokenScan): string {
  const lines: string[] = [];
  lines.push(
    `${scan.name} (${scan.symbol}) — ${verdictLine(scan.score, scan.verdict)}`,
  );
  lines.push(
    `The breakdown: mint authority ${scan.mintAuthorityRevoked ? 'revoked (+20)' : 'still active (0)'}; ` +
      `freeze authority ${scan.freezeAuthorityRevoked ? 'revoked (+20)' : 'still active (0)'}; ` +
      `holder concentration ${scan.parts.holders}/30; liquidity & market ${scan.parts.liquidity}/30.`,
  );
  if (scan.holdersUnavailable) {
    lines.push(
      'Note: holder data could not be read during this check, so the score is capped at 79. Check again in a moment for the complete picture.',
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

/** Honest template explanation for a link check. */
export function templateExplainLink(check: LinkCheck): string {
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
  if (check.flags.length > 0) {
    lines.push('Main finding: ' + check.flags[0].detail);
  }
  lines.push(
    'This is a heuristic check (address patterns), not a verdict from a security vendor. If in doubt, type the real site address into your browser yourself.',
  );
  return lines.join('\n\n');
}

/** Explain a token scan: AI when available, template otherwise. */
export async function explainToken(scan: TokenScan): Promise<AIExplanation> {
  const prompt =
    `Answer in English only. Explain this Solana token check in simple English anyone can follow, ` +
    `in at most 5 short sentences. Token ${scan.name} (${scan.symbol}), score ${scan.score}/100, ` +
    `verdict ${scan.verdict}. Reasons: ${scan.reasons.join(' ')}`;
  const ai = await explainWithAI(prompt);
  if (ai != null) return { text: ai, source: 'ai' };
  return { text: templateExplainToken(scan), source: 'template' };
}

/** Explain a link check: AI when available, template otherwise. */
export async function explainLink(check: LinkCheck): Promise<AIExplanation> {
  const prompt =
    `Answer in English only. Explain this link check in simple English anyone can follow, ` +
    `in at most 4 short sentences. Domain ${check.host}, verdict ${check.verdict}, ` +
    `findings: ${check.flags.map((f) => f.detail).join(' ')}`;
  const ai = await explainWithAI(prompt);
  if (ai != null) return { text: ai, source: 'ai' };
  return { text: templateExplainLink(check), source: 'template' };
}
