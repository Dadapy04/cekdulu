// Where a mint address comes from: a raw address, or a link pasted from
// DexScreener / Pump.fun / Birdeye / Solscan.
//
// A pasted link can hold more than one address (a DexScreener URL has a
// pair address, a copied tweet can hold several), so every address found
// is returned in the order it appears and the scan tries them until one
// really is a mint — instead of assuming the first run of base58
// characters is the token.
//
// This module has no imports on purpose: the offline self-test
// (scripts/test-logic.ts) checks it without loading web3.js.

const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const WHOLE_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const RUN_RE = /[1-9A-HJ-NP-Za-km-z]{32,44}/g;

/** True when the string decodes to exactly 32 bytes — the rule the
 *  Solana runtime applies to a public key. A 44-character base58 run is
 *  NOT automatically a key (44 '1's decode to 44 zero bytes). */
export function isBase58Pubkey(s: string): boolean {
  if (!WHOLE_RE.test(s)) return false;
  let value = 0n;
  for (const ch of s) {
    const digit = BASE58.indexOf(ch);
    if (digit < 0) return false;
    value = value * 58n + BigInt(digit);
  }
  let bytes = 0;
  for (let v = value; v > 0n; v >>= 8n) bytes += 1;
  // A leading '1' is a zero byte, which the big number above cannot show.
  const leadingZeros = /^1*/.exec(s)?.[0].length ?? 0;
  return bytes + leadingZeros === 32;
}

/** Every distinct Solana address in the input, in the order it appears. */
export function extractMints(raw: string): string[] {
  const out: string[] = [];
  for (const run of raw.match(RUN_RE) ?? []) {
    if (!out.includes(run) && isBase58Pubkey(run)) out.push(run);
  }
  return out;
}
