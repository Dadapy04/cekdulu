// Live smoke test for the CheckFirst token scan (original code).
// Scans BONK (expect ~79-81) and PYUSD (expect 0) through the same
// scanToken() the UI uses, and prints the scores. This script NEVER
// exits non-zero on score drift — it only prints what it observed,
// because on-chain numbers move (volume, holders) and a drift is
// information, not a test failure.

import { scanToken } from '../src/lib/scan';

const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const PYUSD = '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo';

async function main(): Promise<void> {
  for (const [label, mint, expected] of [
    ['BONK', BONK, '~79-81'],
    ['PYUSD', PYUSD, '0'],
  ] as const) {
    try {
      const s = await scanToken(mint);
      console.log(
        `${label}: score=${s.score} verdict=${s.verdict} (expected ${expected}) ` +
          `| mint ${s.parts.mint}/20 freeze ${s.parts.freeze}/20 holders ${s.parts.holders}/30 ` +
          `liq ${s.parts.liquidity}/30 | top10=${s.top10SharePct ?? 'n/a'}% ` +
          `liqUsd=${s.liquidityUsd ?? 'n/a'} vol24h=${s.volume24hUsd ?? 'n/a'} ` +
          `capped=${s.capped}`,
      );
      if (s.holdersUnavailable) console.log(`  (holder data unavailable — fail-safe 15/30 + 79 cap applied)`);
    } catch (err) {
      console.log(`${label}: SCAN FAILED — ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

void main();
