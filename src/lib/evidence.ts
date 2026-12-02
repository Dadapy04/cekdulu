// Evidence-cited explanations.
//
// The AI is not asked to be careful — it is handed the exact figures the check
// produced, told to quote them, and its answer is audited against that list
// before anyone sees it. A figure the evidence does not contain means the draft
// is thrown away and the built-in template, which quotes the same numbers, is
// used instead.
//
// Two ways a number can be "supported": it appears in the evidence, or it is
// the same figure written in another unit ("$2.50M" vs 2500000). Anything else
// is an invented number, and it never reaches the screen.
//
// A figure the check did not get is described as "not available", never filled
// in — that is the whole point of the exercise.

import { fmtUsd } from './format';
import { roundTripLabel } from './sellquote';
import type { TokenScan } from './scan';

export interface EvidenceLine {
  label: string;
  /** The exact words the AI may quote. */
  text: string;
}

/** Every number in a string, with thousands separators removed. */
export function numbersIn(text: string): number[] {
  const out: number[] = [];
  for (const match of text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []) {
    const value = Number(match.replace(/,/g, ''));
    if (Number.isFinite(value)) out.push(value);
  }
  return out;
}

/** The values the evidence supports. Labels count too, so "Top-10 holders"
 *  lets an answer say "top 10" and "Token-2022" lets it say "2022". */
export function evidenceNumbers(evidence: EvidenceLine[]): number[] {
  const out: number[] = [];
  for (const line of evidence) out.push(...numbersIn(`${line.label}: ${line.text}`));
  return [...new Set(out)];
}

const close = (a: number, b: number): boolean =>
  Math.abs(a - b) <= Math.max(0.05, Math.abs(b) * 0.005);

/** The same figure in another unit: K, M and B round trips. */
const UNIT_SHIFTS = [1, 1e-3, 1e-6, 1e3, 1e6];

function isSupported(value: number, supported: number[]): boolean {
  for (const known of supported) {
    for (const shift of UNIT_SHIFTS) {
      if (close(value, known * shift)) return true;
    }
  }
  return false;
}

/** The numbers in an answer that the evidence does not support. */
export function auditCitations(
  text: string,
  evidence: EvidenceLine[],
): { ok: boolean; unsupported: number[] } {
  const supported = evidenceNumbers(evidence);
  const unsupported = [
    ...new Set(numbersIn(text).filter((value) => !isSupported(value, supported))),
  ];
  return { ok: unsupported.length === 0, unsupported };
}

/** The data block handed to the model, in the order it is quoted back. */
export function evidenceBlock(evidence: EvidenceLine[]): string {
  return evidence.map((line) => `- ${line.label}: ${line.text}`).join('\n');
}

/** The prompt: the same evidence, with the rules the answer is audited by. */
export function tokenPrompt(evidence: EvidenceLine[]): string {
  return (
    'Answer in English only. Explain this Solana token check in simple English anyone can follow, ' +
    'in at most four short sentences, and start straight with the explanation, not with a preamble.\n' +
    'Use ONLY the figures in DATA below, and quote them exactly as they are written. ' +
    'If a figure you want is not in DATA, write "not available" instead of estimating. ' +
    'Never invent a number, never add one that is not in DATA, and do not repeat wallet ' +
    'addresses or the data block itself.\n' +
    'What the figures mean: a REVOKED mint or freeze authority is good news — nobody can ' +
    'print supply or freeze a balance — and it is never a risk. Each score is the points ' +
    'earned out of the best possible, so 20 of 20 or 30 of 30 is full marks; only a part ' +
    'far below its own best is a concern. Do not call a part a concern when it earned ' +
    'most of its points.\n' +
    'DATA:\n' +
    evidenceBlock(evidence)
  );
}

/** The figures a token check really produced, ready to be quoted. */
export function buildTokenEvidence(scan: TokenScan): EvidenceLine[] {
  const notAvailable = 'not available';
  const top10 =
    scan.holdersUnavailable || scan.top10SharePct == null
      ? notAvailable
      : `${scan.top10SharePct.toFixed(1)}% of supply`;
  const top1 =
    scan.top1SharePct == null ? notAvailable : `${scan.top1SharePct.toFixed(1)}% of supply`;
  const lpLocked =
    scan.rugcheck?.lockerPct == null ? notAvailable : `${scan.rugcheck.lockerPct.toFixed(0)}%`;
  const sell = scan.sell;
  return [
    { label: 'Token', text: `${scan.name} (${scan.symbol})` },
    { label: 'Score', text: `${scan.score} out of 100, verdict ${scan.verdict}` },
    {
      label: 'Mint authority',
      text: scan.mintAuthorityRevoked
        ? 'revoked (no new supply can be printed)'
        : 'still active (the creator can still print supply)',
    },
    {
      label: 'Freeze authority',
      text: scan.freezeAuthorityRevoked
        ? 'revoked (no balance can be frozen)'
        : 'still active (the creator can still freeze a balance)',
    },
    { label: 'Top-10 holders', text: top10 },
    { label: 'Largest holder', text: top1 },
    {
      label: 'Holder score',
      text: `${scan.parts.holders} of 30 points${
        scan.capped ? ', and the total score is capped at 79 because holders were unverified' : ''
      }`,
    },
    { label: 'Liquidity and market score', text: `${scan.parts.liquidity} of 30 points` },
    { label: 'Pool liquidity', text: fmtUsd(scan.liquidityUsd) },
    { label: '24h volume', text: fmtUsd(scan.volume24hUsd) },
    {
      label: 'Pair age',
      text: scan.pairAgeDays == null ? notAvailable : `${Math.floor(scan.pairAgeDays)} days`,
    },
    { label: 'LP locked', text: lpLocked },
    {
      label: 'Sell test',
      text:
        sell.status === 'ok'
          ? `a sell quote came back${
              sell.roundTripLossPct == null
                ? ''
                : `, and a buy-then-sell round trip: ${roundTripLabel(sell.roundTripLossPct)}`
            }${sell.warning == null ? '' : ', with extreme slippage'}`
          : sell.status === 'blocked'
            ? 'cannot sell: the sell quote returns nothing'
            : 'sellability unknown, because no sell quote came back',
    },
    {
      label: 'Token-2022',
      text:
        scan.token2022 == null
          ? notAvailable
          : scan.token2022.is2022
            ? `yes, with ${scan.token2022.found.join(', ') || 'no risky extensions'} (minus ${
                scan.token2022.penalty
              } points)`
            : 'no, standard SPL',
    },
  ];
}
