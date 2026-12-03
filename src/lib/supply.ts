// The supply a mint account already carries.
//
// getTokenSupply reads the mint account, and so does getAccountInfo — asking
// twice spent a request the public RPCs are short of, which is exactly what
// made a wallet check fail halfway. The mint answer already holds the supply, so
// this turns that field into base units. Anything that is not a plain integer is
// null, never zero: a guess here would silently change the holder percentages.
//
// This file has no imports on purpose: the offline self-test
// (scripts/test-logic.ts) checks it without loading web3.js or the network.

/** The raw supply in base units, or null when the field is not a plain integer. */
export function supplyFromMint(raw: unknown): bigint | null {
  if (typeof raw === 'bigint') return raw >= 0n ? raw : null;
  if (typeof raw === 'number') {
    return Number.isSafeInteger(raw) && raw >= 0 ? BigInt(raw) : null;
  }
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (!/^[0-9]{1,20}$/.test(text)) return null;
  return BigInt(text);
}
