// Shorts script generator for CheckFirst (original code).
//
// Template-based in v1: hook-first first line, 80–95 words total, and
// a loop ending that circles back to the hook — the same shape as a
// viral Shorts script. When an AI proxy is configured, the caller can
// ask it to rewrite the script; the template is always the fallback.
// The script is generated in English.

import { countWords } from './format';

export interface ScriptInput {
  kind: 'token' | 'link';
  title: string;
  /** Token ticker, used for the ticker hashtag. Never derived from the
   *  display title, which is "Name (SYMBOL)" and would yield "#BONKBONK". */
  symbol?: string;
  verdict: string;
  score?: number;
  reasons: string[];
}

export interface ShortsScript {
  script: string;
  wordCount: number;
  hashtags: string[];
}

// Hashtags carry the verdict: a safe check should never be tagged like a
// rug, and a scam should never be tagged like a tip.
const TAG_SETS: Record<'token' | 'link', { safe: string[]; risky: string[] }> = {
  token: {
    safe: ['#Solana', '#Memecoin', '#Crypto', '#DYOR'],
    risky: ['#Solana', '#RugPull', '#ScamAlert', '#DYOR'],
  },
  link: {
    safe: ['#OnlineSafety', '#CyberSecurity', '#Privacy', '#TechTips'],
    risky: ['#ScamAlert', '#Phishing', '#OnlineSafety', '#StaySafe'],
  },
};

function hookFor(input: ScriptInput): string {
  const t = input.title;
  if (input.kind === 'token') {
    if (input.verdict === 'High Risk') {
      return `Everyone says ${t} will make you rich — but before you buy, check first, because this one could be a trap.`;
    }
    if (input.verdict === 'Caution') {
      return `Seeing ${t} everywhere right now? Hold on — there are a few things you should check before you trust it.`;
    }
    return `Everyone keeps talking about ${t} — but is it really safe, or does it just look safe? Check first.`;
  }
  if (input.verdict === 'High Risk') {
    return `Got this link? Do not click it — one click and your wallet can be drained before you notice.`;
  }
  if (input.verdict === 'Caution') {
    return `This link looks ordinary — but something is off behind the address. Check it before you open it.`;
  }
  return `This link passed the first check — but still check first before you log in or send anything.`;
}

function bodyFor(input: ScriptInput): string[] {
  const t = input.title;
  const out: string[] = [];
  if (input.kind === 'token') {
    const scorePart =
      input.score != null
        ? `Here is what the check found: a score of ${input.score} out of 100, verdict ${input.verdict}.`
        : `The verdict: ${input.verdict}.`;
    out.push(scorePart);
    const r = input.reasons.filter((x) => !x.startsWith('No major red flags'));
    if (r[0] != null) out.push(r[0]);
    if (r[1] != null) out.push(r[1]);
    if (input.verdict === 'High Risk') {
      out.push('The rule is simple: if the developer can still mint new tokens or freeze balances, that is not an investment — it is borrowed luck.');
    } else if (input.verdict === 'Caution') {
      out.push('That does not mean it is a scam — but the risk is real, so do not go in with money you cannot afford to lose.');
    } else {
      out.push('A good score is not a promise the price will rise — but at least the basics show no major red flags.');
    }
  } else {
    out.push(`Here is what the check found: ${t} is rated ${input.verdict}.`);
    if (input.reasons[0] != null) out.push(input.reasons[0]);
    if (input.reasons[1] != null) out.push(input.reasons[1]);
    if (input.verdict === 'High Risk') {
      out.push('A real site never asks for your seed phrase and never asks you to connect your wallet through a random link.');
    } else {
      out.push('If you are unsure, do not click the link — type the real site address into your browser yourself.');
    }
  }
  return out;
}

function loopFor(input: ScriptInput): string {
  const t = input.title;
  if (input.kind === 'token') {
    return `So, ${t} — opportunity or trap? Check first, trust later.`;
  }
  return `So, is this link safe or a trap? Check first, trust later.`;
}

const FILLERS_TOKEN = [
  'One minute of checking can save a month of wages.',
  'In crypto the most expensive thing is not the token price — it is the lesson from a token that turned out to be a rug.',
  "Do not trust someone else's profit screenshot; trust the data you can check yourself.",
];

const FILLERS_LINK = [
  'One wrong click can cost more than a month of salary.',
  'Scammers keep getting better at copying real sites — but the address almost always gives them away.',
  'If someone rushes you and pushes you to click right now, that is a reason to stop.',
];

const GENERIC_CLOSER =
  'Check first, trust later — because online, what looks convincing is not always safe.';

const MIN_WORDS = 80;
const MAX_WORDS = 95;

/** Drop the longest optional middle sentence until the script fits. The
 *  hook (first segment), the result sentence and the loop (last segment)
 *  are never dropped, so a script always keeps its shape. */
function trimTo(segments: string[], max: number, keepHead: number): string[] {
  const out = [...segments];
  let guard = 0;
  while (countWords(out.join(' ')) > max && out.length > keepHead + 1 && guard < 12) {
    let longest = keepHead;
    for (let i = keepHead; i < out.length - 1; i++) {
      if (out[i].length > out[longest].length) longest = i;
    }
    out.splice(longest, 1);
    guard++;
  }
  return out;
}

/** Add filler sentences before the loop until the script reaches the
 *  band — but never past `max`, so padding cannot undo a trim. */
function padTo(segments: string[], fillers: string[], min: number, max: number): string[] {
  const out = [...segments];
  for (const filler of fillers) {
    if (countWords(out.join(' ')) >= min) break;
    const candidate = [...out.slice(0, -1), filler, out[out.length - 1]];
    if (countWords(candidate.join(' ')) <= max) out.splice(out.length - 1, 0, filler);
  }
  return out;
}

/** Build a hook-first, loop-ending Shorts script in the 80–95 word band. */
export function buildShortsScript(input: ScriptInput): ShortsScript {
  // A very long token name repeats in the hook and the loop, which are
  // never trimmed: clamp the display title so the protected core alone
  // can never push the script past the band with no in-app fix.
  const title =
    input.title.length > 48 ? `${input.title.slice(0, 45).trimEnd()}…` : input.title;
  const titled: ScriptInput = { ...input, title };
  const hook = hookFor(titled);
  const body = bodyFor(titled);
  const loop = loopFor(titled);
  const fillers = [...(input.kind === 'token' ? FILLERS_TOKEN : FILLERS_LINK), GENERIC_CLOSER];

  // hook + result sentence are protected, then the optional sentences,
  // then the loop. Trim first (long reason lists can overshoot hard),
  // then pad back up to the band — otherwise a trim left short scripts
  // stranded below 80 words.
  const keepHead = 2;
  let segments: string[] = [hook, ...body, loop];
  segments = trimTo(segments, MAX_WORDS, keepHead);
  segments = padTo(segments, fillers, MIN_WORDS, MAX_WORDS);

  const script = segments.join(' ');

  const sets = TAG_SETS[input.kind];
  const tags = ['#Shorts', '#CheckFirst', ...(input.verdict === 'Safe' ? sets.safe : sets.risky)];
  if (input.kind === 'token') {
    // Prefer the real ticker; a manual topic has none, so fall back to it
    // only when it is already a single clean word.
    const source = input.symbol ?? input.title;
    const sym = source.replace(/[^A-Za-z0-9]/g, '');
    if (sym.length > 0 && sym.length <= 12) tags.push(`#${sym}`);
  }
  return { script, wordCount: countWords(script), hashtags: tags };
}
