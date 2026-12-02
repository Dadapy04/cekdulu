// The DexScreener embed for a token chart.
//
// The mint goes straight into the iframe URL, so it is validated here:
// anything that is not a real Solana address yields null and the chart is not
// rendered at all, instead of putting an arbitrary path into a third-party
// page.

import { isBase58Pubkey } from './mintinput';

export function chartEmbedUrl(mint: string): string | null {
  const value = mint.trim();
  if (!isBase58Pubkey(value)) return null;
  return `https://dexscreener.com/solana/${value}?embed=1&theme=dark`;
}
