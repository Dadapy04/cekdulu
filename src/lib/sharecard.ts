// A shareable card image, drawn locally in a canvas.
//
// No server and no image service: the app draws a 1080x1080 PNG of the result
// on the user's device and downloads it. The model is built by a pure function
// so the offline self-test can check the words and the colours without a DOM.

import type { TokenScan } from './scan';
import type { LinkCheck } from './linkcheck';
import { verdictColor } from './colors';

export interface ShareCardModel {
  title: string;
  subtitle: string;
  score: string;
  scoreLabel: string;
  verdict: string;
  color: string;
  lines: string[];
  footer: string;
}

export const DEMO_URL = 'dadapy04.github.io/cekdulu';

const clampLine = (s: string, max: number): string =>
  s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`;

/** The card for a token check. Pure: the same scan always gives the same card. */
export function tokenCardModel(scan: TokenScan): ShareCardModel {
  return {
    title: clampLine(`${scan.name} (${scan.symbol})`, 34),
    subtitle: `${scan.mint.slice(0, 4)}…${scan.mint.slice(-4)}`,
    score: String(scan.score),
    scoreLabel: 'out of 100',
    verdict: scan.verdict,
    color: verdictColor(scan.verdict),
    lines: scan.reasons.slice(0, 2).map((r) => clampLine(r, 74)),
    footer: DEMO_URL,
  };
}

/** The card for a link check. Pure. */
export function linkCardModel(check: LinkCheck): ShareCardModel {
  return {
    title: clampLine(check.host, 34),
    subtitle: 'Link check',
    score: String(check.riskScore),
    scoreLabel: 'risk out of 100',
    verdict: check.verdict,
    color: verdictColor(check.verdict),
    lines: check.flags.slice(0, 2).map((f) => clampLine(f.label, 74)),
    footer: DEMO_URL,
  };
}

/** Wrap a line to the card's width. Pure. */
export function wrapText(text: string, maxChars: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter((w) => w !== '')) {
    if (line === '') {
      line = word;
    } else if (line.length + 1 + word.length <= maxChars) {
      line = `${line} ${word}`;
    } else {
      out.push(line);
      line = word;
    }
  }
  if (line !== '') out.push(line);
  return out;
}

