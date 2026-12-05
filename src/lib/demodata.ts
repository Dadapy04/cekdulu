// Demo data: example results so the demo works with no network at all.
//
// An example is always labelled "Demo data" on the card, is never written to
// recent checks or the watchlist, and never replaces a real check quietly — so
// it can never be mistaken for a live result. The figures are the ones this
// app's own model produces: the score is the sum of the parts below, the
// verdict is the band of that score, and the link example is the heuristic's
// own answer for that address.
//
// Pure: the offline self-test checks that every figure agrees with the model.

import { verdictForScore } from './walletscan';
import { checkLink, type LinkCheck } from './linkcheck';
import type { TokenScan } from './scan';
import type { WalletReport } from './walletcheck';
import type { SellReport } from './sellquote';

/** The sell quote, as Jupiter gives it for a small test trade. */
const DEMO_SELL: SellReport = {
  status: 'ok',
  testUsd: 1,
  buyTokens: 411_523.5,
  sellUsd: 0.82,
  buyImpactPct: 0.02,
  sellImpactPct: 0.04,
  roundTripLossPct: 18,
  warning: null,
  note: null,
};

/** A token example: 20 + 20 + 10 + 19 = 69, and 69 is Caution. */
export const DEMO_TOKEN: TokenScan = {
  mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
  name: 'Bonk',
  symbol: 'BONK',
  priceUsd: 0.000001997,
  marketCapUsd: 175_750_000,
  liquidityUsd: 120_000,
  volume24hUsd: 20_000,
  pairAgeDays: 32,
  dexId: 'raydium',
  score: 69,
  verdict: 'Caution',
  capped: false,
  parts: { mint: 20, freeze: 20, holders: 10, liquidity: 19, liq: 8, age: 6, vol: 5 },
  mintAuthorityRevoked: true,
  freezeAuthorityRevoked: true,
  top10SharePct: 45,
  top1SharePct: 20,
  holdersUnavailable: false,
  topHolders: [
    { address: '9AhKqLR67hwapvG8SA2JFXaB3zrcYaZVJgFTTteeZRBG', sharePct: 20 },
    { address: '5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9', sharePct: 8.1 },
    { address: '4Nd1mBQtrMJVYVfKf2PJy9NZUZdTAsp7D4xWLs4gDB4T', sharePct: 7.6 },
    { address: '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo', sharePct: 5.2 },
    { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', sharePct: 4.1 },
  ],
  top10Holders: [
    { address: '9AhKqLR67hwapvG8SA2JFXaB3zrcYaZVJgFTTteeZRBG', sharePct: 20 },
    { address: '5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9', sharePct: 8.1 },
    { address: '4Nd1mBQtrMJVYVfKf2PJy9NZUZdTAsp7D4xWLs4gDB4T', sharePct: 7.6 },
    { address: '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo', sharePct: 5.2 },
    { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', sharePct: 4.1 },
  ],
  mintAuthority: null,
  freezeAuthority: null,
  excluded: { pool: false, burn: false, exchange: true, poolChecked: true },
  token2022: { is2022: false, penalty: 0, found: [] },
  sellable: true,
  sell: DEMO_SELL,
  rugcheck: { score: 120, riskNames: ['Low liquidity'], lockerPct: 100 },
  reasons: [
    'The top-10 holders own 45.0% of supply — distribution is fairly concentrated.',
    '24h volume is still low — the market is not trading much yet.',
  ],
  dexUrl: 'https://dexscreener.com/solana/DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
  scannedAt: '2026-12-04T00:00:00.000Z',
};

/** A wallet example: two scored holdings, both priced, so the overall score
 *  is the value-weighted 79 (81 × $15.98 + 40 × $0.63 over $16.61), and that
 *  is Caution. The BONK row is Safe at 81, the WIF row High Risk at 40. */
export const DEMO_WALLET: WalletReport = {
  address: '5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9',
  holdings: [
    { mint: DEMO_TOKEN.mint, amount: 8_000_000 },
    { mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', amount: 900 },
  ],
  rows: [
    {
      mint: DEMO_TOKEN.mint,
      amount: 8_000_000,
      symbol: 'BONK',
      name: 'Bonk',
      score: 81,
      verdict: 'Safe',
      valueUsd: 15.98,
    },
    {
      mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
      amount: 900,
      symbol: 'WIF',
      name: 'dogwifhat',
      score: 40,
      verdict: 'High Risk',
      valueUsd: 0.63,
    },
  ],
  summary: {
    verdict: verdictForScore(79),
    score: 79,
    counts: { safe: 1, caution: 0, risk: 1, unscored: 0 },
    worst: {
      mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
      amount: 900,
      symbol: 'WIF',
      name: 'dogwifhat',
      score: 40,
      verdict: 'High Risk',
      valueUsd: 0.63,
    },
    basis: 'value',
    totalValueUsd: 16.61,
  },
  partial: false,
  drain: {
    approvals: [],
    closable: 0,
    unverified: 0,
    level: 'none',
    summary:
      'No approval is active on these token accounts — nothing here can move them without a new signature from you.',
  },
  notes: [],
};

/** A link example: the heuristic's own answer for that address. A different
 *  example from the "Try: fake airdrop" button: same drainer pattern
 *  (High Risk, 53), a different step — verify, not claim. */
export const DEMO_LINK: LinkCheck = checkLink('https://claim-solana-airdrop.xyz/verify');

/** One name to suggest while typing. */
export interface Suggestion {
  symbol: string;
  name: string;
  chain: string;
  /** What pressing the chip scans: a real mint, or the EVM contract. */
  address: string;
}

/** Real addresses, so a suggestion is a shortcut to a live check, not data. */
export const SUGGESTIONS: Suggestion[] = [
  {
    symbol: 'BONK',
    name: 'Bonk',
    chain: 'Solana',
    address: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
  },
  {
    symbol: 'SOL',
    name: 'Solana',
    chain: 'Solana',
    address: 'So11111111111111111111111111111111111111112',
  },
  {
    symbol: 'PYUSD',
    name: 'PayPal USD',
    chain: 'Solana',
    address: '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo',
  },
  {
    symbol: 'USDC',
    name: 'USD Coin',
    chain: 'Solana',
    address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  },
  {
    symbol: 'WIF',
    name: 'dogwifhat',
    chain: 'Solana',
    address: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
  },
  {
    symbol: 'JUP',
    name: 'Jupiter',
    chain: 'Solana',
    address: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
  },
  {
    symbol: 'PEPE',
    name: 'Pepe',
    chain: 'Ethereum',
    address: '0x6982508145454Ce325dDbE47a25d4ec3d2311933',
  },
];

/** Up to `limit` suggestions for what is being typed: an exact ticker first,
 *  then one that starts with it, then one that contains it. Pure. */
export function suggestTokens(query: string, limit = 3): Suggestion[] {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  const ranked: { tier: number; suggestion: Suggestion }[] = [];
  for (const suggestion of SUGGESTIONS) {
    if (suggestion.address.toLowerCase() === q) continue;
    const symbol = suggestion.symbol.toLowerCase();
    const name = suggestion.name.toLowerCase();
    if (symbol === q) ranked.push({ tier: 0, suggestion });
    else if (symbol.startsWith(q) || name.startsWith(q)) {
      ranked.push({ tier: 1, suggestion });
    } else if (symbol.includes(q) || name.includes(q)) {
      ranked.push({ tier: 2, suggestion });
    }
  }
  return ranked
    .sort((a, b) => a.tier - b.tier)
    .slice(0, limit)
    .map((entry) => entry.suggestion);
}
