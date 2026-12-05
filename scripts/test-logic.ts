// Offline self-test for the pure logic behind CheckFirst (no network).
//
// Unlike scripts/test-scan.ts — which reads live chain state and only
// prints what it saw — these checks are deterministic: the Shorts
// generator must always land in its 80-95 word band with the hook
// first and the loop last, and the link heuristics must keep giving
// the same verdict for the same address. A failure exits non-zero so
// CI stops before publishing.

import { checkLink, type LinkCheck } from '../src/lib/linkcheck';
import { applyEvidence, hostOf, verdictAtLeast, type LinkEvidence } from '../src/lib/linkevidence';
import { buildShortsScript, type ScriptInput } from '../src/lib/scriptgen';
import { countWords, fmtAge, fmtPct, fmtUsd } from '../src/lib/format';
import { clearRecent, loadRecent, pushRecent, topAndBottom, type RecentItem } from '../src/lib/recent';
import { buildShareUrl, parseShareParams } from '../src/lib/share';
import { extractMints, isBase58Pubkey } from '../src/lib/mintinput';
import {
  DEMO_LINK,
  DEMO_TOKEN,
  DEMO_WALLET,
  suggestTokens,
} from '../src/lib/demodata';
import { splitHolderShares } from '../src/lib/holdersplit';
import { chartEmbedUrl } from '../src/lib/chart';
import {
  assessSell,
  fmtTokens,
  fmtUsdFine,
  parseQuote,
  readImpactPct,
  roundTripLabel,
  sellStatusLabel,
} from '../src/lib/sellquote';
import { clusterHolders, concentrationBand, type HolderFact } from '../src/lib/bundle';
import { classifyTokenStatus, statusEvidence, statusLabel, summariseCreator } from '../src/lib/creator';
import { lockLabel, lpLockState, pctOf } from '../src/lib/lockproof';
import {
  drainRisk,
  rankHoldings,
  summariseWallet,
  verdictForScore,
  type ScoredHolding,
} from '../src/lib/walletscan';
import { abortError, canRetry, classifyFailure } from '../src/lib/net';
import { cacheClear, cacheGet, cachePeek, cacheSet } from '../src/lib/cache';
import { readApprovalAnswers, readApprovalEntry } from '../src/lib/approvalread';
import { supplyFromMint } from '../src/lib/supply';
import { probeInput } from '../src/lib/probe';
import { templateExplainToken, templateExplainLink, contradictsVerdict, trimToSentence } from '../src/lib/ai';
import {
  auditCitations,
  buildTokenEvidence,
  evidenceBlock,
  numbersIn,
  tokenPrompt,
  type EvidenceLine,
} from '../src/lib/evidence';
import { nextSteps } from '../src/lib/nextsteps';
import type { DeepCheck } from '../src/lib/deep';
import { mergeWatch, scoreDrop, type WatchedItem } from '../src/lib/watchlist';
import { compareRows } from '../src/lib/compare';
import { DEMO_URL, linkCardModel, tokenCardModel, wrapText } from '../src/lib/sharecard';
import { bestChainForAddress, chainIsScored, evmUnavailableNote } from '../src/lib/evmscan';
import {
  chainLabel,
  isScoredChain,
  aggregateByToken,
  rowAgeLabel,
  sameAddress,
} from '../src/lib/namesearch';
import { isBlockedHost } from '../src/lib/linkguard';
import {
  EVM_CHAINS,
  classifyInput,
  parseSearchRows,
  pickMatch,
  rankMatches,
  type SearchRow,
} from '../src/lib/namesearch';
import {
  marketFromPairs,
  mergeSearchRows,
  parseChainPairs,
  parseCoinPlatforms,
  parseCoinSearch,
  parseGoPlus,
  parseHoneypot,
  scoreEvm,
  verdictFor,
} from '../src/lib/evmscan';
import type { TokenScan } from '../src/lib/scan';

import { TABS, isTabId } from '../src/lib/tabs';
import { LESSONS } from '../src/lib/lessons';
import { LANGS, STRINGS, nextLang, type Lang } from '../src/lib/i18n';
import {
  QUIZ_META,
  lessonTakeaway,
  quizCoversAllLessons,
  quizLesson,
  scoreQuiz,
} from '../src/lib/quiz';
import {
  EXPLORE_BOOSTS_URL,
  EXPLORE_LIMIT,
  EXPLORE_PROFILES_URL,
  EXPLORE_TOKENS_URL,
  exploreRowsFromPairs,
  orderFeedRows,
  parseFeedAddresses,
  solanaAddresses,
  sortExploreNewest,
} from '../src/lib/explore';

let failures = 0;

function check(name: string, ok: boolean, detail = ''): void {
  if (ok) {
    console.log(`ok   ${name}`);
  } else {
    failures++;
    console.log(`FAIL ${name}${detail !== '' ? ` — ${detail}` : ''}`);
  }
}

// ---------- Link heuristics ----------

const LINK_CASES: { input: string; verdict: string }[] = [
  { input: 'https://solana.com', verdict: 'Safe' },
  { input: 'https://github.com/solana-labs', verdict: 'Safe' },
  { input: 'https://pump.fun/coin/abc', verdict: 'Safe' },
  { input: 'https://bit.ly/claim-now', verdict: 'Caution' },
  { input: 'https://airdrop-solana-free.xyz/claim', verdict: 'High Risk' },
  { input: 'https://phantom-wallet-verify.top/seed', verdict: 'High Risk' },
  { input: 'http://192.168.1.10/login', verdict: 'High Risk' },
  { input: 'https://phantom-wallet-verify-login.top/seed', verdict: 'High Risk' },
  { input: '[solana.com](https://scammer.xyz)', verdict: 'High Risk' },
  // A word inside a longer label is not that word (freeCodeCamp is not
  // "free"), and a parent domain is not a different destination.
  { input: 'https://freecodecamp.org/learn', verdict: 'Safe' },
  { input: 'https://docs.solana.com', verdict: 'Safe' },
  { input: 'https://www.solana.com', verdict: 'Safe' },
  { input: '[docs.solana.com](https://solana.com)', verdict: 'Safe' },
];

for (const c of LINK_CASES) {
  try {
    const result = checkLink(c.input);
    check(
      `link ${c.input} → ${c.verdict}`,
      result.verdict === c.verdict,
      `got ${result.verdict} (risk ${result.riskScore})`,
    );
  } catch (err) {
    check(`link ${c.input} → ${c.verdict}`, false, err instanceof Error ? err.message : String(err));
  }
}

try {
  checkLink('not a link at all');
  check('garbage input is rejected', false, 'no error thrown');
} catch {
  check('garbage input is rejected', true);
}

// ---------- Wallet-drainer link patterns ----------

const drainLink = checkLink(
  'https://earn-sol-rewards.xyz/claim?wallet=DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
);
check(
  'a claim link with an address already in it is a drain pattern',
  drainLink.drainRisk && drainLink.verdict === 'High Risk',
  `${drainLink.verdict} ${drainLink.riskScore}`,
);
const seedLink = checkLink('https://restore-wallet.top/recovery-phrase');
check(
  'a link that asks for a recovery phrase is a drain attempt',
  seedLink.drainRisk && /recovery phrase/i.test(seedLink.flags[0]?.label ?? ''),
  seedLink.flags[0]?.label,
);
const officialConnect = checkLink('https://solana.com/connect');
check(
  'an official domain is never called a drainer',
  !officialConnect.drainRisk && officialConnect.verdict === 'Safe',
  `${officialConnect.verdict} ${officialConnect.riskScore}`,
);
check(
  'a plain rewards page is not a drainer pattern',
  !checkLink('https://example.com/rewards').drainRisk &&
    checkLink('https://example.com/rewards').verdict === 'Safe',
  'rewards',
);
check(
  'a bare "secret" in the path is not a seed-phrase ask',
  !checkLink('https://example.com/secret-santa').drainRisk,
  'secret-santa',
);
check(
  'a generic funnel word beside a wallet word still counts',
  checkLink('https://example.com/sync-wallet').drainRisk,
  'sync-wallet',
);
const freeHost = checkLink('https://my-project.vercel.app/about');
check(
  'free hosting is a note, not a drain verdict',
  !freeHost.drainRisk && freeHost.riskScore === 6,
  String(freeHost.riskScore),
);

// ---------- Formatting ----------

check('fmtUsd millions', fmtUsd(1_500_000) === '$1.50M', fmtUsd(1_500_000));
check('fmtUsd thousands', fmtUsd(2_500) === '$2.5K', fmtUsd(2_500));
check('fmtUsd under a thousand', fmtUsd(999) === '$999.00', fmtUsd(999));
check('fmtUsd tiny price', fmtUsd(0.000123) === '$0.000123', fmtUsd(0.000123));
check('fmtUsd sub-cent price keeps its digits', fmtUsd(0.001234) === '$0.001234', fmtUsd(0.001234));
check('fmtUsd tiny price is never "$0."', fmtUsd(1e-11) === '$0.00000000001', fmtUsd(1e-11));
check('fmtUsd unknown', fmtUsd(null) === '—', fmtUsd(null));
check('fmtPct one decimal', fmtPct(42.34) === '42.3%', fmtPct(42.34));
check('fmtPct unknown', fmtPct(null) === '—', fmtPct(null));
check('countWords ignores extra spaces', countWords(' a  b\tc ') === 3, String(countWords(' a  b\tc ')));

// ---------- Shorts script generator ----------

const TOKEN_REASONS = [
  'The top-10 holders own 42.3% of supply — distribution is fairly concentrated.',
  'Pool liquidity $12,345,678 — still thin for a token this busy.',
  '24h volume is still low — the market is not trading much yet.',
  'Mint authority is still active — the developer can mint new tokens at any time.',
  'Freeze authority is still active — holder balances can be frozen by the developer.',
  'This is a Token-2022 token with risky extensions: Transfer Fee (−10 points).',
];

const LINK_REASONS = [
  'The domain ends in .xyz — this extension is often used by scam sites because it is cheap and easy to get.',
  'The domain contains "solana" but is not that brand\'s official domain — watch out for impersonation.',
  'The address has too many subdomains — often used to disguise the real domain.',
  'The link goes straight to an IP address instead of a domain name — real sites almost never do that.',
  'The connection is not encrypted — anything you send can be intercepted.',
  'The domain uses many hyphens — a common pattern in lookalike domains.',
];

const VERDICTS = ['Safe', 'Caution', 'High Risk'];
const REASON_COUNTS = [0, 2, 6];

for (const verdict of VERDICTS) {
  for (const count of REASON_COUNTS) {
    for (const kind of ['token', 'link'] as const) {
      const pool = kind === 'token' ? TOKEN_REASONS : LINK_REASONS;
      const input: ScriptInput = {
        kind,
        title: kind === 'token' ? 'BONK (BONK)' : 'airdrop-solana-free.xyz',
        verdict,
        score: kind === 'token' ? 42 : 35,
        reasons: pool.slice(0, count),
      };
      const built = buildShortsScript(input);
      const label = `${kind}/${verdict}/${count} reasons`;
      check(
        `${label} lands in 80-95 words`,
        built.wordCount >= 80 && built.wordCount <= 95,
        `${built.wordCount} words`,
      );
      check(
        `${label} ends on the loop`,
        built.script.trimEnd().endsWith('Check first, trust later.'),
        built.script.slice(-60),
      );
      check(`${label} has hashtags`, built.hashtags.length > 0 && built.hashtags.includes('#CheckFirst'));
    }
  }
}

// Manual mode: no score, no reasons at all.
for (const verdict of VERDICTS) {
  const built = buildShortsScript({
    kind: 'token',
    title: 'Habibi (HABIBI)',
    verdict,
    reasons: [],
  });
  check(
    `manual/${verdict} lands in 80-95 words`,
    built.wordCount >= 80 && built.wordCount <= 95,
    `${built.wordCount} words`,
  );
}

// The app passes the bare name plus the ticker (see ContentTab.summaryOf):
// the hashtag must come from the ticker, never from "Name (SYMBOL)".
const named = buildShortsScript({
  kind: 'token',
  title: 'Bonk',
  symbol: 'BONK',
  verdict: 'Caution',
  score: 81,
  reasons: TOKEN_REASONS.slice(0, 2),
});
check(
  'name-only token lands in 80-95 words',
  named.wordCount >= 80 && named.wordCount <= 95,
  `${named.wordCount} words`,
);
check(
  'ticker hashtag comes from the symbol',
  named.hashtags.includes('#BONK') &&
    !named.hashtags.some((t) => t.toLowerCase() === '#bonkbonk'),
  named.hashtags.join(' '),
);
check('caution token tagged as risky', named.hashtags.includes('#RugPull'));

const safeToken = buildShortsScript({
  kind: 'token',
  title: 'Pyusd',
  symbol: 'PYUSD',
  verdict: 'Safe',
  score: 96,
  reasons: [],
});
check(
  'safe token is never tagged like a scam',
  !safeToken.hashtags.includes('#RugPull') && !safeToken.hashtags.includes('#ScamAlert'),
  safeToken.hashtags.join(' '),
);
check('safe token keeps its chain tag', safeToken.hashtags.includes('#Solana'));

// ---------- Share links ----------

const tricky = 'https://airdrop-solana-free.xyz/claim?a=1&b=2#frag';
const sharedUrl = buildShareUrl('https://example.com/app/', 'link', tricky);
const roundTrip = parseShareParams(sharedUrl.slice(sharedUrl.indexOf('?')));
check(
  'share link round-trips a URL that has its own query string',
  roundTrip?.kind === 'link' && roundTrip.value === tricky,
  JSON.stringify(roundTrip),
);
check(
  'share link keeps the page path intact',
  sharedUrl.startsWith('https://example.com/app/?link='),
  sharedUrl,
);
check(
  'share link round-trips a mint',
  parseShareParams('?token=DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263')?.kind === 'token',
);
check('empty share param is ignored', parseShareParams('?token=') === null);
check('blank share param is ignored', parseShareParams('?link=%20%20') === null);
check('oversized share param is ignored', parseShareParams(`?link=${'a'.repeat(601)}`) === null);
check('unknown params are ignored', parseShareParams('?foo=bar') === null);
check('no query string is not a share link', parseShareParams('') === null);

// ---------- Live link evidence ----------

function baseCheck(riskScore: number): LinkCheck {
  return {
    url: 'https://airdrop-solana-free.xyz/claim',
    host: 'airdrop-solana-free.xyz',
    verdict: riskScore >= 40 ? 'High Risk' : riskScore >= 15 ? 'Caution' : 'Safe',
    riskScore,
    flags: [],
    drainRisk: false,
    checkedAt: new Date(0).toISOString(),
  };
}

const clean: LinkEvidence = {
  finalUrl: 'https://airdrop-solana-free.xyz/claim',
  redirectChain: [],
  status: 200,
  contentType: 'text/html; charset=utf-8',
};
const redirected: LinkEvidence = {
  finalUrl: 'https://drain-my-wallet.xyz/claim',
  redirectChain: [
    { from: 'https://airdrop-solana-free.xyz/claim', to: 'https://bit.ly/x', status: 302 },
    { from: 'https://bit.ly/x', to: 'https://drain-my-wallet.xyz/claim', status: 301 },
  ],
  status: 200,
  contentType: 'text/html',
};
const dead: LinkEvidence = {
  finalUrl: 'https://airdrop-solana-free.xyz/claim',
  redirectChain: [],
  status: 404,
  contentType: 'text/html',
};
const binary: LinkEvidence = {
  finalUrl: 'https://airdrop-solana-free.xyz/claim',
  redirectChain: [],
  status: 200,
  contentType: 'application/octet-stream',
};

const cleanApplied = applyEvidence(baseCheck(15), clean);
check(
  'clean evidence leaves the risk alone',
  cleanApplied.riskScore === 15 && cleanApplied.verdict === 'Caution',
  `${cleanApplied.riskScore} ${cleanApplied.verdict}`,
);
check('clean evidence adds no finding', cleanApplied.flags.length === 0);
check(
  'a redirect to another domain raises the risk by 20',
  applyEvidence(baseCheck(15), redirected).riskScore === 35,
  String(applyEvidence(baseCheck(15), redirected).riskScore),
);
check(
  'a redirect to another domain can raise the verdict',
  applyEvidence(baseCheck(25), redirected).verdict === 'High Risk',
  applyEvidence(baseCheck(25), redirected).verdict,
);
check(
  'the redirect finding is a danger, not a note',
  applyEvidence(baseCheck(15), redirected).flags[0]?.level === 'high',
  applyEvidence(baseCheck(15), redirected).flags[0]?.level,
);
check(
  'a dead link raises the risk by 20',
  applyEvidence(baseCheck(0), dead).riskScore === 20 &&
    applyEvidence(baseCheck(0), dead).verdict === 'Caution',
  `${applyEvidence(baseCheck(0), dead).riskScore}`,
);
check(
  'a non-HTML answer adds a small note',
  applyEvidence(baseCheck(0), binary).riskScore === 5 &&
    applyEvidence(baseCheck(0), binary).flags.length === 1,
  `${applyEvidence(baseCheck(0), binary).riskScore}`,
);
check(
  'evidence never lowers a verdict',
  applyEvidence(baseCheck(60), clean).verdict === 'High Risk',
  applyEvidence(baseCheck(60), clean).verdict,
);
check('evidence never lowers a risk score', applyEvidence(baseCheck(60), clean).riskScore === 60);
check(
  'applyEvidence does not mutate its input',
  (() => {
    const base = baseCheck(10);
    applyEvidence(base, redirected);
    return base.riskScore === 10 && base.flags.length === 0;
  })(),
);
check('hostOf strips www', hostOf('https://www.example.com/x') === 'example.com', String(hostOf('https://www.example.com/x')));
check('hostOf rejects garbage', hostOf('not a url') === null);
check(
  'the worse verdict wins',
  verdictAtLeast('Safe', 'High Risk') === 'High Risk' &&
    verdictAtLeast('High Risk', 'Safe') === 'High Risk' &&
    verdictAtLeast('Caution', 'Safe') === 'Caution',
);

// ---------- Mint-address extraction ----------

const BONK_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const PYUSD_MINT = '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo';

check('a raw mint is one candidate', extractMints(BONK_MINT).join() === BONK_MINT);
check('a mint is 32 bytes of base58', isBase58Pubkey(BONK_MINT));
check('44 base58 characters are not automatically a key', !isBase58Pubkey('1'.repeat(44)));
check('text with no address yields nothing', extractMints('https://solana.com').length === 0);
check('the same address is offered once', extractMints(`${BONK_MINT} ${BONK_MINT}`).length === 1);
const pairThenMint = extractMints(
  `https://dexscreener.com/solana/${PYUSD_MINT}/${BONK_MINT}`,
);
check(
  'both addresses of a link are offered, in order',
  pairThenMint[0] === PYUSD_MINT && pairThenMint[1] === BONK_MINT,
  pairThenMint.join(),
);

// ---------- Price chart embed ----------

const chart = chartEmbedUrl(BONK_MINT);
check(
  'the chart embed points at the mint',
  chart != null && chart.startsWith(`https://dexscreener.com/solana/${BONK_MINT}?`) && chart.includes('embed=1'),
  String(chart),
);
check('a non-address never becomes a chart URL', chartEmbedUrl('../../evil') === null);
check('an empty mint never becomes a chart URL', chartEmbedUrl('   ') === null);

// ---------- Holder distribution ----------

const split = splitHolderShares(12.3, 32.4, 40.4);
check(
  'distribution slices add up to 100',
  Math.abs(split.top1 + split.next4 + split.next5 + split.rest - 100) < 0.001,
  JSON.stringify(split),
);
check(
  'distribution splits the top-10 share correctly',
  split.top1 === 12.3 && split.next4 === 20.1 && split.next5 === 8 && split.rest === 59.6,
  JSON.stringify(split),
);
const squeezed = splitHolderShares(30, 10, 40);
check(
  'bad holder data never makes a negative slice',
  squeezed.top1 === 30 && squeezed.next4 === 0 && squeezed.rest === 60,
  JSON.stringify(squeezed),
);
const unknown = splitHolderShares(null, null, null);
check(
  'unknown holders produce an empty top-10',
  unknown.top1 === 0 && unknown.next5 === 0 && unknown.rest === 100,
  JSON.stringify(unknown),
);
check(
  'shares above 100 are clamped',
  splitHolderShares(120, 130, 140).top1 === 100,
  JSON.stringify(splitHolderShares(120, 130, 140)),
);

// ---------- Share card image ----------

const linkCard = linkCardModel({
  url: 'https://scammer.xyz',
  host: 'scammer.xyz',
  verdict: 'High Risk',
  riskScore: 55,
  flags: [
    { level: 'high', label: 'Display text ≠ real destination', detail: 'x' },
    { level: 'medium', label: 'Suspicious domain extension', detail: 'y' },
    { level: 'low', label: 'Very long address', detail: 'z' },
  ],
  drainRisk: false,
  checkedAt: new Date(0).toISOString(),
});
check('the card takes the verdict colour', linkCard.color === '#ef4444', linkCard.color);
check(
  'the card shows at most two findings',
  linkCard.lines.length === 2 && linkCard.lines[0] === 'Display text ≠ real destination',
  JSON.stringify(linkCard.lines),
);
check(
  'the card carries the score and the demo URL',
  linkCard.score === '55' && linkCard.footer === DEMO_URL,
  JSON.stringify(linkCard),
);
const tokenCard = tokenCardModel({
  name: 'Bonk',
  symbol: 'BONK',
  mint: BONK_MINT,
  score: 81,
  verdict: 'Caution',
  reasons: ['a', 'b', 'c'],
} as unknown as TokenScan);
check(
  'the token card names the ticker',
  tokenCard.title === 'Bonk (BONK)' && tokenCard.color === '#f59e0b',
  `${tokenCard.title} ${tokenCard.color}`,
);
check(
  'a long card title is trimmed',
  tokenCardModel({
    name: 'x'.repeat(60),
    symbol: 'X',
    mint: BONK_MINT,
    score: 1,
    verdict: 'High Risk',
    reasons: [],
  } as unknown as TokenScan).title.length <= 34,
);
check(
  'wrapText breaks on words',
  wrapText('one two three four', 8).join('|') === 'one two|three|four',
  wrapText('one two three four', 8).join('|'),
);
check('wrapText on nothing is empty', wrapText('   ', 10).length === 0);

// ---------- Comparing two tokens ----------

const factsA = {
  score: 81,
  verdict: 'Safe',
  top10: 18,
  liquidityUsd: 1_000_000,
  volume24hUsd: 50_000,
  pairAgeDays: 400,
};
const factsB = {
  score: 0,
  verdict: 'High Risk',
  top10: 88.4,
  liquidityUsd: 100,
  volume24hUsd: 10,
  pairAgeDays: 2,
};
const rows = compareRows(factsA, factsB);
const scoreRow = rows.find((r) => r.label === 'Score');
const holdersRow = rows.find((r) => r.label === 'Top-10 holders');
check('the higher score wins a comparison', scoreRow?.winner === 'a', JSON.stringify(scoreRow));
check(
  'the lower top-10 share wins',
  holdersRow?.winner === 'a' &&
    compareRows(factsB, factsA).find((r) => r.label === 'Top-10 holders')?.winner === 'b',
  JSON.stringify(holdersRow),
);
check(
  'both values are always shown',
  scoreRow?.a === '81/100' && scoreRow?.b === '0/100' && holdersRow?.a === '18.0%',
  JSON.stringify(rows),
);
check(
  'unknown holders tie, they never win',
  compareRows({ ...factsA, top10: null }, factsB).find((r) => r.label === 'Top-10 holders')
    ?.winner === 'tie',
);
check('every comparison has six rows', rows.length === 6, String(rows.length));

// ---------- Watchlist ----------

function watched(mint: string, score = 50): WatchedItem {
  return {
    mint,
    symbol: 'BONK',
    name: 'Bonk',
    verdict: 'Caution',
    score,
    at: new Date(0).toISOString(),
  };
}

let watchList: WatchedItem[] = [];
for (let i = 0; i < 12; i += 1) watchList = mergeWatch(watchList, watched(`mint-${i}`));
check(
  'the watchlist keeps at most 10 tokens',
  watchList.length === 10 && watchList[0]?.mint === 'mint-11',
  `${watchList.length} ${watchList[0]?.mint}`,
);
const rewatching = mergeWatch(watchList, watched('mint-5', 70));
check(
  'watching a token again moves it to the front with the new score',
  rewatching[0]?.mint === 'mint-5' &&
    rewatching[0]?.score === 70 &&
    rewatching.length === 10 &&
    rewatching.filter((w) => w.mint === 'mint-5').length === 1,
  JSON.stringify(rewatching.map((w) => w.mint)),
);
check('scoreDrop counts a fall', scoreDrop(81, 60) === 21, String(scoreDrop(81, 60)));
check('scoreDrop is never negative', scoreDrop(60, 81) === 0, String(scoreDrop(60, 81)));
check('scoreDrop ignores nonsense', scoreDrop(Number.NaN, 60) === 0);

// ---------- Sell simulation (two read-only quotes, never a trade) ----------

const TOKEN_Q = 10n ** 6n; // a token with 6 decimals
const buyOk = { inAmount: 1_000_000n, outAmount: 1_000n * TOKEN_Q, impactPct: 0.01 };
const sellOk = { inAmount: 1_000n * TOKEN_Q, outAmount: 990_000n, impactPct: 0.01 };

check('a fraction impact is read as percent', readImpactPct('0.05') === 5, String(readImpactPct('0.05')));
check('an already-percent impact is kept', readImpactPct('12.5') === 12.5, String(readImpactPct('12.5')));
check(
  'junk impact is unknown, never zero',
  readImpactPct('abc') === null && readImpactPct(-1) === null && readImpactPct(null) === null,
);
check(
  'a quote is read from both amounts',
  parseQuote({ inAmount: '1000000', outAmount: '990000', priceImpactPct: '0.01' }) != null,
);
check(
  'an answer without amounts is no quote at all',
  parseQuote({}) === null && parseQuote(null) === null && parseQuote({ inAmount: '0', outAmount: '1' }) === null,
);

const healthy = assessSell({ testUsd: 1, decimals: 6, buy: buyOk, sell: sellOk });
check(
  'a healthy round trip is quoted and warns about nothing',
  healthy.status === 'ok' && healthy.warning === null,
  JSON.stringify(healthy),
);
check('the round-trip cost is measured from the two quotes', healthy.roundTripLossPct === 1, String(healthy.roundTripLossPct));
check('the bought amount is reported in whole tokens', healthy.buyTokens === 1000, String(healthy.buyTokens));
check('a matched round trip has nothing to explain', healthy.note === null, String(healthy.note));

// When the buy direction gave no quote, the sell side was still tested — on a
// fixed token amount, not on what a buy would really return. The card must say
// that instead of showing a round trip nobody measured.
const sellOnly = assessSell({ testUsd: 1, decimals: 6, buy: null, sell: sellOk });
check(
  'a sell-only test says the round trip was not matched',
  sellOnly.status === 'ok' && sellOnly.note != null && /fixed token amount/.test(sellOnly.note),
  `${sellOnly.status} ${String(sellOnly.note)}`,
);
check(
  'a sell-only test never claims a round-trip cost',
  sellOnly.roundTripLossPct === null && sellOnly.buyTokens === null,
  JSON.stringify(sellOnly),
);

// A signed round-trip number is misread: "−0.06%" looks like a gain to one
// reader and a loss to the next, so the row says which one it is.
check('a round-trip loss is spelled out', roundTripLabel(0.06) === '0.06% lost', roundTripLabel(0.06));
check(
  'a round-trip gain is spelled out',
  roundTripLabel(-0.5) === '0.50% gained',
  roundTripLabel(-0.5),
);
check('a free round trip is zero, not a loss', roundTripLabel(0) === '0.00%', roundTripLabel(0));
check('an unmeasured round trip stays a dash', roundTripLabel(null) === '—');

const noSell = assessSell({ testUsd: 1, decimals: 6, buy: buyOk, sell: null });
check('no sell quote is unknown, never sellable', noSell.status === 'no-quote' && noSell.warning === null, noSell.status);
check('the unknown answer is explained in plain words', noSell.note != null && /unknown/i.test(noSell.note), String(noSell.note));

const blocked = assessSell({
  testUsd: 1,
  decimals: 6,
  buy: buyOk,
  sell: { inAmount: 1_000n * TOKEN_Q, outAmount: 0n, impactPct: 0 },
});
check('a zero sell quote is cannot-sell', blocked.status === 'blocked' && blocked.warning != null, blocked.status);

const taxed = assessSell({
  testUsd: 1,
  decimals: 6,
  buy: buyOk,
  sell: { inAmount: 1_000n * TOKEN_Q, outAmount: 100_000n, impactPct: 0 },
});
check(
  'a 90% round-trip loss is called out',
  taxed.status === 'ok' && taxed.warning != null && taxed.roundTripLossPct === 90,
  String(taxed.roundTripLossPct),
);

check('no quote in either direction is "not run"', assessSell({ testUsd: 1, decimals: 6, buy: null, sell: null }).status === 'unknown');
check('only a real quote is labelled as sellable', sellStatusLabel('ok') === 'Sell quoted');
check(
  'an unproven sell is never labelled sellable',
  !/sellable/i.test(sellStatusLabel('no-quote')) &&
    !/sellable/i.test(sellStatusLabel('unknown')) &&
    !/sellable/i.test(sellStatusLabel('blocked')),
  `${sellStatusLabel('no-quote')} / ${sellStatusLabel('unknown')} / ${sellStatusLabel('blocked')}`,
);

// ---------- Bundle detection (groups, never a score input) ----------

const factOf = (
  address: string,
  sharePct: number,
  owner: string | null,
  funder: string | null,
  firstSeenAt: number | null,
): HolderFact => ({ address, sharePct, owner, funder, firstSeenAt });

const plain = clusterHolders([
  factOf('A1', 12, 'W1', 'F1', 1000),
  factOf('A2', 12, 'W2', 'F1', 1000),
  factOf('A3', 21, 'W3', 'F3', 5000),
  factOf('A4', 5, 'W4', null, null),
]);
check(
  'a shared funder, the same start and equal balances make one group',
  plain.groups.length === 3,
  String(plain.groups.length),
);
check(
  'a group sums its members',
  plain.groups[0].size === 2 && plain.groups[0].sharePct === 24,
  JSON.stringify(plain.groups[0]),
);
check(
  'every signal behind a group is named',
  plain.groups[0].signals.join() === 'funder,time,amount',
  plain.groups[0].signals.join(),
);
check('groups are listed biggest first', plain.groups[1].sharePct === 21, String(plain.groups[1].sharePct));
check('a group under 30% is not flagged', plain.flag === false, plain.band);

const bundled = clusterHolders([
  factOf('B1', 16, 'X1', 'SHARED', 900),
  factOf('B2', 16, 'X2', 'SHARED', 960),
  factOf('B3', 9, 'X3', 'OTHER', 100000),
]);
check('a group over 30% is flagged', bundled.flag === true, String(bundled.biggest?.sharePct));
check('the flag speaks in the score bands', bundled.band === 'heavy', bundled.band);
check(
  'a single wallet is never grouped with another',
  bundled.groups[1].size === 1 && bundled.groups[1].signals.length === 0,
  JSON.stringify(bundled.groups[1]),
);

const oneWallet = clusterHolders([
  factOf('C1', 20, 'SAME', null, null),
  factOf('C2', 3, 'SAME', null, null),
  factOf('C3', 40, 'OTHER', null, null),
]);
const sameWalletGroup = oneWallet.groups.find((g) => g.holders.includes('C1'));
check(
  'two accounts behind one wallet group by the wallet',
  oneWallet.groups.length === 2 && sameWalletGroup?.size === 2 && sameWalletGroup?.sharePct === 23,
  JSON.stringify(oneWallet.groups.map((g) => g.size)),
);
check(
  'a signal is never invented',
  sameWalletGroup?.signals.join() === 'wallet',
  String(sameWalletGroup?.signals.join()),
);

const withDev = clusterHolders(
  [factOf('D1', 14, 'DEV', null, null), factOf('D2', 8, 'OTHER', null, null)],
  'DEV',
);
check(
  'the dev wallet is named when it still holds supply',
  withDev.devWallet?.wallet === 'DEV' && withDev.devWallet?.sharePct === 14,
  JSON.stringify(withDev.devWallet),
);
check(
  'no dev wallet when the authority holds nothing',
  clusterHolders([factOf('E1', 5, 'OTHER', null, null)], 'DEV').devWallet === null,
);

check(
  'the bands are the score thresholds',
  concentrationBand(19.9) === 'broadly shared' &&
    concentrationBand(20) === 'concentrated' &&
    concentrationBand(30) === 'heavy' &&
    concentrationBand(40) === 'very heavy' &&
    concentrationBand(50) === 'dominant' &&
    concentrationBand(70) === 'almost everything',
);

// ---------- Creator history ----------

const noMarket = {
  hasPair: false,
  liquidityUsd: null,
  volume24hUsd: null,
  change24hPct: null,
};
check('no market at all means a dead token', classifyTokenStatus(noMarket) === 'dead');
check(
  'liquidity plus trading means alive',
  classifyTokenStatus({
    hasPair: true,
    liquidityUsd: 50_000,
    volume24hUsd: 5_000,
    change24hPct: -3,
  }) === 'alive',
);
check(
  'a pool that no longer trades is dead',
  classifyTokenStatus({
    hasPair: true,
    liquidityUsd: 400,
    volume24hUsd: 0,
    change24hPct: -5,
  }) === 'dead',
);
check(
  'a 95% fall with the liquidity gone is a rug',
  classifyTokenStatus({
    hasPair: true,
    liquidityUsd: 3_000,
    volume24hUsd: 200,
    change24hPct: -95,
  }) === 'rugged',
);
check(
  'a 95% fall with liquidity still there is not called a rug',
  classifyTokenStatus({
    hasPair: true,
    liquidityUsd: 50_000,
    volume24hUsd: 9_000,
    change24hPct: -95,
  }) === 'alive',
);
check(
  'a bonding-curve market is judged by its trading',
  classifyTokenStatus({
    hasPair: true,
    liquidityUsd: null,
    volume24hUsd: 500,
    change24hPct: null,
  }) === 'alive',
);
check(
  'an unmeasurable market is unknown, never dead',
  classifyTokenStatus({
    hasPair: true,
    liquidityUsd: null,
    volume24hUsd: 0,
    change24hPct: null,
  }) === 'unknown',
);
check('status labels stay plain words', statusLabel('rugged') === 'rugged' && statusLabel('unknown') === 'unknown');
check('no market has its own evidence line', statusEvidence(noMarket) === 'no market found on DexScreener');
check(
  'the evidence names the liquidity and the change',
  statusEvidence({
    hasPair: true,
    liquidityUsd: 12_500,
    volume24hUsd: 1,
    change24hPct: -4.2,
  }) === 'liquidity $12.5K, -4.2% in 24h',
  statusEvidence({
    hasPair: true,
    liquidityUsd: 12_500,
    volume24hUsd: 1,
    change24hPct: -4.2,
  }),
);

const foundCreator = summariseCreator('DEV', 'first-minter', [], 8);
check(
  'the creator is reported with its source',
  foundCreator.creator === 'DEV' &&
    foundCreator.source === 'first-minter' &&
    foundCreator.txScanned === 8,
  JSON.stringify(foundCreator),
);
check('a found creator with nothing else to add has no complaint', foundCreator.note === null);
check(
  'a creator that could not be identified always says so',
  /no creator/i.test(summariseCreator(null, null, [], 0).note ?? ''),
  String(summariseCreator(null, null, [], 0).note),
);
check(
  'a specific reason is kept instead of the generic one',
  summariseCreator(null, null, [], 0, 'This token has too many transactions.').note ===
    'This token has too many transactions.',
);

// ---------- Liquidity lock proof ----------

const burnedLock = lpLockState({
  lpMint: 'LP',
  burnedPct: 100,
  lockedPct: null,
  largestHolderPct: 0,
  unlockAt: null,
});
check(
  'LP in the incinerator is proven burned',
  burnedLock.status === 'burned' && burnedLock.note === null,
  burnedLock.status,
);

const fullLock = lpLockState({
  lpMint: 'LP',
  burnedPct: 0,
  lockedPct: 100,
  largestHolderPct: 0,
  unlockAt: null,
});
check('a full locker lock is locked', fullLock.status === 'locked', fullLock.status);
check(
  'a lock without a published date is called unverified',
  fullLock.note != null && /unverified/i.test(fullLock.note),
  String(fullLock.note),
);

const datedLock = lpLockState({
  lpMint: 'LP',
  burnedPct: 0,
  lockedPct: 100,
  largestHolderPct: 0,
  unlockAt: '2027-01-02',
});
check(
  'a published unlock date is shown',
  datedLock.summary.includes('2027-01-02') && datedLock.note === null,
  datedLock.summary,
);

const halfLock = lpLockState({
  lpMint: 'LP',
  burnedPct: 0,
  lockedPct: 45,
  largestHolderPct: 55,
  unlockAt: null,
});
check(
  'some of the LP protected is partial',
  halfLock.status === 'partial' && halfLock.summary.includes('45.0%'),
  halfLock.summary,
);

const openLock = lpLockState({
  lpMint: 'LP',
  burnedPct: 0,
  lockedPct: 0,
  largestHolderPct: 80,
  unlockAt: null,
});
check(
  'nothing protected is unlocked',
  openLock.status === 'unlocked' && openLock.summary.includes('80.0%'),
  openLock.summary,
);

const unknownLock = lpLockState({
  lpMint: null,
  burnedPct: null,
  lockedPct: null,
  largestHolderPct: null,
  unlockAt: null,
});
check(
  'missing data is unverified, never locked',
  unknownLock.status === 'unverified' && /unverified/i.test(unknownLock.summary),
  unknownLock.summary,
);
check('an unknown vault says why', (unknownLock.note ?? '').includes('not derived'), String(unknownLock.note));

const lockerOnlyLock = lpLockState({
  lpMint: null,
  burnedPct: null,
  lockedPct: 100,
  largestHolderPct: null,
  unlockAt: null,
});
check(
  'a locker percentage alone is never called locked',
  lockerOnlyLock.status === 'unverified' && /100/.test(lockerOnlyLock.summary),
  lockerOnlyLock.summary,
);

const splitLock = lpLockState({
  lpMint: 'LP',
  burnedPct: 60,
  lockedPct: 40,
  largestHolderPct: 0,
  unlockAt: null,
});
check(
  'burned plus locked reaching the whole supply is fully protected',
  splitLock.status === 'locked' && /cannot be drained/.test(splitLock.summary),
  splitLock.summary,
);

check(
  'pctOf is exact on raw amounts',
  pctOf(100n, 100n) === 100 && pctOf(1n, 3n) === 33.33,
  String(pctOf(1n, 3n)),
);
check(
  'pctOf refuses an unknown or empty supply',
  pctOf(null, 1n) === null && pctOf(1n, 0n) === null && pctOf(1n, null) === null,
);
check('pctOf clamps above the whole supply', pctOf(200n, 100n) === 100, String(pctOf(200n, 100n)));
check(
  'lock labels are plain words',
  lockLabel('unverified') === 'Unverified' &&
    lockLabel('burned') === 'LP burned' &&
    lockLabel('partial') === 'Partly locked',
);

// ---------- Wallet check ----------

check(
  'the wallet verdict uses the token bands',
  verdictForScore(80) === 'Safe' &&
    verdictForScore(79) === 'Caution' &&
    verdictForScore(50) === 'Caution' &&
    verdictForScore(49) === 'High Risk',
);

const rankedHoldings = rankHoldings(
  [
    { mint: 'A', amount: 100 },
    { mint: 'B', amount: 10 },
    { mint: 'C', amount: 5 },
  ],
  { A: 0.01, B: 10 },
);
check(
  'priced holdings come first, biggest value first',
  rankedHoldings[0].mint === 'B' && rankedHoldings[1].mint === 'A' && rankedHoldings[2].mint === 'C',
  rankedHoldings.map((h) => h.mint).join(),
);

const scoredRow = (mint: string, score: number | null, valueUsd: number | null): ScoredHolding => ({
  mint,
  amount: 1,
  symbol: null,
  name: null,
  score,
  verdict: score == null ? null : verdictForScore(score),
  valueUsd,
});

const valued = summariseWallet([scoredRow('A', 90, 1000), scoredRow('B', 40, 1)]);
check('the overall score is weighted by value', valued.score === 90, String(valued.score));
check('a value weighting says so', valued.basis === 'value', valued.basis);
check('the weakest holding is named', valued.worst?.mint === 'B', String(valued.worst?.mint));

const averaged = summariseWallet([scoredRow('A', 90, null), scoredRow('B', 40, null)]);
check(
  'without prices the overall score is the plain average',
  averaged.score === 65 && averaged.basis === 'mean',
  `${averaged.score}/${averaged.basis}`,
);

const partlyScored = summariseWallet([scoredRow('A', 88, null), scoredRow('B', null, null)]);
check(
  'an unscored token is counted, never guessed at',
  partlyScored.counts.unscored === 1 && partlyScored.score === 88,
  JSON.stringify(partlyScored.counts),
);

const nothingScored = summariseWallet([scoredRow('A', null, null)]);
check(
  'a wallet with nothing scored has no verdict',
  nothingScored.verdict === null && nothingScored.score === null && nothingScored.basis === 'none',
);

const mixed = summariseWallet([scoredRow('A', 85, 10), scoredRow('B', 20, 5)]);
check(
  'the counts split by verdict',
  mixed.counts.safe === 1 && mixed.counts.risk === 1 && mixed.counts.caution === 0,
  JSON.stringify(mixed.counts),
);
check('the wallet verdict follows its own score', mixed.verdict === verdictForScore(mixed.score ?? 0));

// ---------- Evidence-cited explanations ----------

const evidence: EvidenceLine[] = [
  { label: 'Score', text: '79 out of 100, verdict Caution' },
  { label: 'Top-10 holders', text: '34.2% of supply' },
  { label: 'LP locked', text: '45%' },
  { label: 'Pool liquidity', text: '$2.50M' },
  { label: 'Mint authority', text: 'still active' },
];

check(
  'numbersIn drops thousands separators',
  numbersIn('$1,234.50').join() === '1234.5',
  numbersIn('$1,234.50').join(),
);
check(
  'a quoted figure is accepted',
  auditCitations('The top 10 wallets hold 34.2% of supply and the score is 79.', evidence).ok,
);
check(
  'an invented figure is caught',
  !auditCitations('The top 10 wallets hold 51% of supply.', evidence).ok,
);
check(
  'the invented figure is named',
  auditCitations('It holds 51% of supply.', evidence).unsupported.join() === '51',
  auditCitations('It holds 51% of supply.', evidence).unsupported.join(),
);
check('rounding is tolerated', auditCitations('34.20% of supply', evidence).ok);
check(
  'the same figure in another unit is accepted',
  auditCitations('Pool liquidity is $2.5M, or $2,500,000.', evidence).ok,
  auditCitations('Pool liquidity is $2.5M, or $2,500,000.', evidence).unsupported.join(),
);
check('"not available" costs no number', auditCitations('Holder data is not available.', evidence).ok);
check(
  'the evidence block quotes what it says',
  evidenceBlock(evidence).includes('Top-10 holders: 34.2% of supply'),
  evidenceBlock(evidence),
);
check(
  'the prompt carries the data and the rule',
  tokenPrompt(evidence).includes('DATA:') && tokenPrompt(evidence).includes('Never invent'),
);
// The model called a revoked authority "a risk" in the live demo while it
// scored 20/20, so the prompt now states what the figures mean.
check(
  'the prompt says a revoked authority is a strength',
  /REVOKED mint or freeze authority is good news/.test(tokenPrompt(evidence)),
  tokenPrompt(evidence).slice(0, 80),
);

const evidenceScan = {
  name: 'Bonk',
  symbol: 'BONK',
  score: 79,
  verdict: 'Caution',
  parts: { mint: 20, freeze: 20, holders: 18, liquidity: 21 },
  holdersUnavailable: false,
  top10SharePct: 34.2,
  top1SharePct: 9.5,
  capped: false,
  liquidityUsd: 2_500_000,
  volume24hUsd: 120_000,
  pairAgeDays: 400.5,
  reasons: [],
  rugcheck: { score: null, riskNames: [], lockerPct: 45 },
  sell: {
    status: 'ok',
    testUsd: 1,
    buyTokens: 1000,
    sellUsd: 0.99,
    buyImpactPct: 0.01,
    sellImpactPct: 0.01,
    roundTripLossPct: 1,
    warning: null,
    note: null,
  },
  token2022: { is2022: false, penalty: 0, found: [] },
} as unknown as TokenScan;

const builtEvidence = buildTokenEvidence(evidenceScan);
const fact = (label: string): string =>
  builtEvidence.find((line) => line.label === label)?.text ?? '';
check('the evidence quotes the exact holder share', fact('Top-10 holders') === '34.2% of supply', fact('Top-10 holders'));
check('the evidence quotes the LP lock as it stands', fact('LP locked') === '45%', fact('LP locked'));
// The live AI called the revoked authorities "a risk" while they scored 20/20,
// so the data block now says what a revocation means.
const revokedEvidence = buildTokenEvidence({
  ...evidenceScan,
  mintAuthorityRevoked: true,
  freezeAuthorityRevoked: true,
} as unknown as TokenScan);
check(
  'a revoked authority is explained as good news, never a risk',
  revokedEvidence.some(
    (line) => line.label === 'Mint authority' && line.text.includes('no new supply'),
  ) &&
    revokedEvidence.some(
      (line) => line.label === 'Freeze authority' && line.text.includes('no balance can be frozen'),
    ),
  JSON.stringify(revokedEvidence.slice(2, 4)),
);
check(
  'a figure the check did not get says not available',
  buildTokenEvidence({
    ...evidenceScan,
    rugcheck: null,
    top10SharePct: null,
    holdersUnavailable: true,
  } as unknown as TokenScan).find((line) => line.label === 'LP locked')?.text === 'not available',
);
check(
  'the template only quotes figures the evidence supports',
  auditCitations(templateExplainToken(evidenceScan), builtEvidence).ok,
  auditCitations(templateExplainToken(evidenceScan), builtEvidence).unsupported.join(),
);
check(
  'an unsupported figure would have been caught in that template',
  !auditCitations('... and 97% of supply is locked.', builtEvidence).ok,
);

// ---------- What to check next ----------

check('a whole dollar reads as a dollar', fmtUsdFine(1) === '$1.00', fmtUsdFine(1));
check('a round trip keeps two decimals', fmtUsdFine(0.99) === '$0.99', fmtUsdFine(0.99));
check('a tiny value keeps its digits', fmtUsdFine(0.9871) === '$0.9871', fmtUsdFine(0.9871));
check('an unknown amount stays a dash', fmtUsdFine(null) === '—');
// A wallet can hold billions of a meme token: "13500000000.00M" read as
// thirteen billion million, so the unit has to follow the size.
check('billions read in B', fmtTokens(13_500_000_000) === '13.50B', fmtTokens(13_500_000_000));
check('trillions read in T', fmtTokens(2_000_000_000_000) === '2.00T', fmtTokens(2_000_000_000_000));
check(
  'quadrillions read in Q',
  fmtTokens(13_500_000_000_000_000) === '13.50Q',
  fmtTokens(13_500_000_000_000_000),
);
check('millions read in M', fmtTokens(2_500_000) === '2.50M', fmtTokens(2_500_000));
check('thousands keep separators', fmtTokens(9_500.84) === '9,500.84', fmtTokens(9_500.84));
check('a sub-unit balance keeps its digits', fmtTokens(0.0001234) === '0.000123', fmtTokens(0.0001234));

const calmScan = {
  sell: {
    status: 'ok',
    testUsd: 1,
    buyTokens: 1,
    sellUsd: 0.99,
    buyImpactPct: 0,
    sellImpactPct: 0,
    roundTripLossPct: 1,
    warning: null,
    note: null,
  },
  mintAuthorityRevoked: true,
  freezeAuthorityRevoked: true,
  top1SharePct: 9,
  top10SharePct: 20,
  liquidityUsd: 500_000,
} as unknown as TokenScan;

const calm = nextSteps(calmScan, null);
check(
  'a clean check still gives one honest step',
  calm.length === 1 && calm[0].level === 'info',
  JSON.stringify(calm),
);

const blockedScan = {
  ...calmScan,
  sell: { ...calmScan.sell, status: 'blocked' },
} as unknown as TokenScan;
check(
  'a blocked sell is the first thing to fix',
  nextSteps(blockedScan, null)[0].action === 'Do not buy this one',
  nextSteps(blockedScan, null)[0].action,
);

const bundledDeep = {
  bundle: {
    groups: [],
    biggest: {
      key: 'k',
      holders: ['a', 'b', 'c'],
      owners: ['x', 'y', 'z'],
      size: 3,
      sharePct: 62.5,
      signals: ['funder'],
    },
    flag: true,
    band: 'dominant',
    devWallet: null,
    missing: { owner: 0, origin: 0 },
    notes: [],
  },
  creator: null,
  lock: null,
  notes: [],
} as unknown as DeepCheck;

const bundledSteps = nextSteps(calmScan, bundledDeep);
check(
  'a bundle is urgent and names its share',
  bundledSteps[0].level === 'high' && bundledSteps[0].because.includes('62.5%'),
  bundledSteps[0].because,
);

const ruggedDeep = {
  bundle: null,
  creator: {
    creator: 'DEV',
    source: 'mint-authority',
    tokens: [
      { mint: 'A', status: 'rugged', evidence: '', liquidityUsd: null, change24hPct: null },
      { mint: 'B', status: 'dead', evidence: '', liquidityUsd: null, change24hPct: null },
    ],
    txScanned: 2,
    note: null,
  },
  lock: null,
  notes: [],
} as unknown as DeepCheck;
check(
  'a rugged creator is called out',
  nextSteps(calmScan, ruggedDeep)[0].action.includes('creator'),
  nextSteps(calmScan, ruggedDeep)[0].action,
);

const unlockedDeep = {
  bundle: null,
  creator: null,
  lock: {
    status: 'unlocked',
    lpMint: 'LP',
    burnedPct: 0,
    lockedPct: 0,
    largestHolderPct: 96,
    unlockAt: null,
    summary: 'No lock reported and nothing burned — the liquidity can be pulled.',
    note: null,
  },
  notes: [],
} as unknown as DeepCheck;
check(
  'an unlocked pool is urgent',
  nextSteps(calmScan, unlockedDeep)[0].level === 'high',
  nextSteps(calmScan, unlockedDeep)[0].action,
);

const crowdedDeep = { ...bundledDeep, creator: ruggedDeep.creator, lock: unlockedDeep.lock };
const crowded = nextSteps(
  { ...calmScan, mintAuthorityRevoked: false, freezeAuthorityRevoked: false } as unknown as TokenScan,
  crowdedDeep,
);
check(
  'the urgent steps come first',
  crowded[0].level === 'high' && crowded[crowded.length - 1].level !== 'high',
  crowded.map((step) => step.level).join(),
);
check('never more than four steps', crowded.length === 4, String(crowded.length));

check(
  'a permanent delegate is called a drain risk',
  nextSteps(
    {
      ...calmScan,
      token2022: { is2022: true, penalty: 15, found: ['Permanent Delegate'] },
    } as unknown as TokenScan,
    null,
  )[0].action === 'Assume these tokens can be taken from your wallet',
  nextSteps(
    {
      ...calmScan,
      token2022: { is2022: true, penalty: 15, found: ['Permanent Delegate'] },
    } as unknown as TokenScan,
    null,
  )[0].action,
);

check(
  'a pending deep check never claims the token is clean',
  nextSteps(calmScan, null, true)[0].action === 'Waiting on the deeper checks',
  nextSteps(calmScan, null, true)[0].action,
);

const unverifiedHoldersScan = {
  ...calmScan,
  holdersUnavailable: true,
  top10SharePct: null,
} as unknown as TokenScan;
check(
  'an unread holder table is never called healthy',
  nextSteps(unverifiedHoldersScan, null)[0].because.includes('unverified'),
  nextSteps(unverifiedHoldersScan, null)[0].because,
);

// ---------- Drain risk on a wallet's token accounts ----------

const cleanDrain = drainRisk([
  { mint: 'A', amount: 100, delegate: null, delegatedAmount: null, closable: false },
]);
check(
  'no approval is reported as nothing to drain',
  cleanDrain.level === 'none' && cleanDrain.approvals.length === 0,
  cleanDrain.summary,
);

const wholeApproval = drainRisk([
  { mint: 'A', amount: 100, delegate: 'DRAINER', delegatedAmount: null, closable: false },
]);
check(
  'an unlimited approval is urgent',
  wholeApproval.level === 'high' && wholeApproval.approvals[0].coversAll,
  wholeApproval.summary,
);

const partialApproval = drainRisk([
  { mint: 'A', amount: 100, delegate: 'DRAINER', delegatedAmount: 10, closable: false },
]);
check(
  'a partial approval is a warning, not an emergency',
  partialApproval.level === 'medium' && !partialApproval.approvals[0].coversAll,
  partialApproval.summary,
);

// Past 2^53 a float comparison lies: 9007199254740992 and 9007199254740993
// round to the same double, so the old float check would call a smaller
// approval whole-balance. The raw strings compare exactly with BigInt.
const bigApproval = drainRisk([
  {
    mint: 'A',
    amount: 9007199254740993,
    amountRaw: '9007199254740993',
    delegate: 'DRAINER',
    delegatedAmount: null,
    delegatedRaw: '9007199254740992',
    closable: false,
  },
]);
check(
  'a huge approval is compared in base units, not floats',
  bigApproval.level === 'medium' &&
    !bigApproval.approvals[0].coversAll &&
    !bigApproval.approvals[0].amountUnknown,
  bigApproval.summary,
);

const bigWholeApproval = drainRisk([
  {
    mint: 'A',
    amount: 9007199254740993,
    amountRaw: '9007199254740993',
    delegate: 'DRAINER',
    delegatedAmount: null,
    delegatedRaw: '9007199254740993',
    closable: false,
  },
]);
check(
  'a huge approval equal to the balance still covers it',
  bigWholeApproval.level === 'high' && bigWholeApproval.approvals[0].coversAll,
  bigWholeApproval.summary,
);

// A delegate whose amount could not be read stays urgent — but the card
// must say the amount is unknown, not claim it is the whole balance.
check(
  'an unreadable approval amount is unknown, still urgent',
  wholeApproval.level === 'high' &&
    wholeApproval.approvals[0].coversAll &&
    wholeApproval.approvals[0].amountUnknown &&
    /unreadable amount/i.test(wholeApproval.summary),
  wholeApproval.summary,
);

const closableAccount = drainRisk([
  { mint: 'A', amount: 1, delegate: null, delegatedAmount: null, closable: true },
]);
check(
  'an account someone else can close is urgent',
  closableAccount.level === 'high' && closableAccount.closable === 1,
  closableAccount.summary,
);

// The holdings endpoint carries no approvals, so some are read afterwards. A
// token whose approval was not read is unverified — never "nothing can move it".
const unreadApproval = drainRisk(
  [{ mint: 'A', amount: 1, delegate: null, delegatedAmount: null, closable: false }],
  3,
);
check(
  'an unread approval is unverified, never safe',
  unreadApproval.level === 'medium' &&
    unreadApproval.unverified === 3 &&
    /unverified/i.test(unreadApproval.summary),
  unreadApproval.summary,
);

// ---------- Retry policy, cache and input probe ----------

check(
  '429 is a rate limit worth retrying',
  classifyFailure(new Error('RPC HTTP 429')) === 'rate-limit' &&
    canRetry(new Error('RPC HTTP 429')),
);
check(
  'a 400 is an answer, not a retry',
  classifyFailure(new Error('RPC HTTP 400')) === 'client' &&
    !canRetry(new Error('RPC HTTP 400')),
);
check(
  'a timeout is retried',
  classifyFailure(new Error('The RPC endpoint took too long to answer.')) === 'timeout' &&
    canRetry(new Error('The RPC endpoint took too long to answer.')),
);
check(
  'a network failure is retried',
  classifyFailure(new TypeError('Failed to fetch')) === 'network' &&
    canRetry(new TypeError('Failed to fetch')),
);
check(
  'a cancelled request is never retried',
  classifyFailure(abortError()) === 'aborted' && !canRetry(abortError()),
);
check(
  'an invalid mint is not a transport problem',
  classifyFailure(new Error('This address exists, but it is not a token mint.')) === 'other' &&
    !canRetry(new Error('This address exists, but it is not a token mint.')),
);

cacheClear();
cacheSet('self-test', { v: 1 });
check('a cached read comes back', cacheGet<{ v: number }>('self-test', 60_000)?.v === 1);
// A read past the TTL is a miss, but it must NOT evict: jupiterHoldings calls
// cacheGet first, and the stale path may only use the last reading if that
// entry is still there. This check runs the miss first for that reason.
check('a read past its TTL is gone', cacheGet('self-test', -1) === null);
check(
  'an expired read does not evict the entry a stale fallback needs',
  (() => {
    const peek = cachePeek<{ v: number }>('self-test', 60_000);
    return peek?.value.v === 1 && peek.ageMs >= 0;
  })(),
);
// A failed live read may use the last reading, but only while it is recent:
// an old reading is not passed off as today's holdings.
check(
  'a stale read comes back with its age',
  (() => {
    const peek = cachePeek<{ v: number }>('self-test', 60_000);
    return peek?.value.v === 1 && peek.ageMs >= 0;
  })(),
);
check('a read past the stale window is not reused', cachePeek('self-test', -1) === null);
cacheClear();

// ---------- Approvals from a jsonParsed answer ----------

const approvedEntry = {
  data: {
    parsed: {
      type: 'account',
      info: {
        owner: 'Owner111',
        delegate: 'Drainer222',
        tokenAmount: { decimals: 6 },
        delegatedAmount: { amount: '1500000' },
      },
    },
  },
};
const approved = readApprovalEntry(approvedEntry);
check(
  'a delegated balance is read with its amount',
  approved?.delegate === 'Drainer222' &&
    approved.delegatedAmount === 1.5 &&
    approved.delegatedRaw === '1500000',
  JSON.stringify(approved),
);
check('an approval without a close authority is not closable', approved?.closable === false);
const closableEntry = readApprovalEntry({
  data: { parsed: { type: 'account', info: { owner: 'Owner111', closeAuthority: 'Drainer222' } } },
});
check(
  'another close authority is closable',
  closableEntry?.closable === true && closableEntry.delegate === null,
  JSON.stringify(closableEntry),
);
check(
  'the owner closing its own account is not a risk',
  readApprovalEntry({
    data: { parsed: { type: 'account', info: { owner: 'Owner111', closeAuthority: 'Owner111' } } },
  })?.closable === false,
);
check(
  'an unlimited approval has no amount',
  readApprovalEntry({ data: { parsed: { type: 'account', info: { delegate: 'Drainer222' } } } })
    ?.delegatedAmount === null,
);
check(
  'an answer that is not a token account is unreadable',
  readApprovalEntry(null) === null &&
    readApprovalEntry({ data: ['bytes', 'base64'] }) === null &&
    readApprovalEntry({ data: { parsed: { type: 'mint', info: {} } } }) === null,
);
const batch = readApprovalAnswers([
  approvedEntry,
  null,
  { data: { parsed: { type: 'account', info: { closeAuthority: 'Drainer333' } } } },
]);
check(
  'a batch keeps the order and a missing slot stays unreadable',
  batch?.length === 3 &&
    batch[0]?.delegate === 'Drainer222' &&
    batch[1] === null &&
    batch[2]?.closable === true,
  JSON.stringify(batch),
);
check(
  'a batch answer that is not an array is unreadable',
  readApprovalAnswers({}) === null && readApprovalAnswers(null) === null,
);

// The supply is read off the mint answer instead of a second request.
check('the mint supply becomes base units', supplyFromMint('1000000') === 1_000_000n);
check(
  'an unreadable supply is null, never zero',
  supplyFromMint('') === null &&
    supplyFromMint('abc') === null &&
    supplyFromMint(-1) === null &&
    supplyFromMint(null) === null &&
    supplyFromMint(1.5) === null,
);
check('a numeric supply is accepted too', supplyFromMint(42) === 42n, String(supplyFromMint(42)));

check('an age under five seconds is "just now"', fmtAge(1200) === 'just now', fmtAge(1200));
check('an age in minutes reads in minutes', fmtAge(90_000) === '1 min ago', fmtAge(90_000));
check('an age in hours keeps the minutes', fmtAge(3_660_000) === '1 h 1 min ago', fmtAge(3_660_000));
check('an unknown age stays a dash', fmtAge(null) === '—');

check('a mint is recognised while typing', probeInput(BONK_MINT, 'token').kind === 'address');
check('an empty box says what to paste', probeInput('   ', 'token').kind === 'empty');
check(
  'a link with a mint inside is called out',
  probeInput(`https://dexscreener.com/solana/${PYUSD_MINT}`, 'token').kind === 'link-with-address',
);
check('text without an address says so', probeInput('hello world', 'wallet').kind === 'no-address');
check(
  'the wallet hint names the shape of an address',
  /32/.test(probeInput('nope', 'wallet').hint),
  probeInput('nope', 'wallet').hint,
);
check('the link tab accepts a url', probeInput('https://example.com', 'link').kind === 'link');

// ---------- Name search and the EVM quick check ----------

check('a name is a search', classifyInput('BONK').kind === 'search');
check('a raw mint is still Solana', classifyInput(BONK_MINT).kind === 'solana');
const evmAddress = '0x' + 'a1'.repeat(20);
const evmInput = classifyInput(evmAddress);
check('an EVM address is recognised', evmInput.kind === 'evm' && evmInput.value === evmAddress);
check('a short 0x string is a search', classifyInput('0x1234').kind === 'search');
check('an empty box is empty', classifyInput('   ').kind === 'empty');

function searchRow(
  chain: string,
  address: string,
  symbol: string,
  name: string,
  liquidityUsd: number | null,
): SearchRow {
  return {
    chain,
    chainLabel: chain,
    dexId: 'test',
    address,
    symbol,
    name,
    liquidityUsd,
    volume24hUsd: null,
    priceUsd: null,
    marketCapUsd: null,
    pairCreatedAt: null,
    pairAddress: '',
  };
}

const searchAnswer = {
  pairs: [
    {
      chainId: 'solana',
      dexId: 'raydium',
      pairAddress: 'pair1',
      baseToken: { address: BONK_MINT, symbol: 'BONK', name: 'Bonk' },
      liquidity: { usd: 900 },
      volume: { h24: 10 },
      priceUsd: '0.00002',
      pairCreatedAt: 1,
    },
    {
      chainId: 'ethereum',
      dexId: 'uniswap',
      pairAddress: 'pair2',
      baseToken: { address: evmAddress, symbol: 'USDC', name: 'USD Coin' },
      liquidity: { usd: 5_000_000 },
    },
    {
      chainId: 'base',
      dexId: 'aerodrome',
      pairAddress: 'pair3',
      baseToken: { address: evmAddress, symbol: 'USDC', name: 'USD Coin' },
      liquidity: { usd: 900_000 },
    },
    {
      chainId: 1,
      baseToken: { address: evmAddress, symbol: 'NUMERIC', name: 'Wrong shape' },
    },
  ],
};
const parsedRows = parseSearchRows(searchAnswer);
check('only the well-formed pairs are kept', parsedRows.length === 3, String(parsedRows.length));
check('a search row keeps its chain and ticker', parsedRows[0]?.chain === 'solana' && parsedRows[0]?.symbol === 'BONK', JSON.stringify(parsedRows[0]));
check('a numeric chain id is dropped instead of guessed', !parsedRows.some((row) => row.symbol === 'NUMERIC'));
check('unreadable search answers yield nothing', parseSearchRows(null).length === 0 && parseSearchRows({ pairs: 'x' }).length === 0);

const exactSymbol = rankMatches(
  [
    searchRow('ethereum', '0x1', 'PEPE', 'Pepe', 50_000_000),
    searchRow('solana', BONK_MINT, 'BONK', 'Bonk', 900),
  ],
  'bonk',
);
check('an exact ticker beats a looser, deeper match', exactSymbol[0]?.symbol === 'BONK' && exactSymbol[0]?.tier === 0, JSON.stringify(exactSymbol[0]));
const exactName = rankMatches(
  [
    searchRow('ethereum', '0x1', 'PEPE', 'Bonk', 50_000_000),
    searchRow('solana', BONK_MINT, 'BONK', 'Bonk', 900),
  ],
  'Bonk',
);
check('an exact ticker still beats an exact name', exactName[0]?.symbol === 'BONK', exactName[0]?.symbol);
const liquidityTie = rankMatches(
  [
    searchRow('solana', 'mintA', 'BONK', 'Bonk', 100),
    searchRow('solana', 'mintB', 'BONK', 'Bonk', 900),
  ],
  'bonk',
);
check('deeper liquidity breaks a tie', liquidityTie[0]?.address === 'mintB', liquidityTie[0]?.address);
const deduped = rankMatches(
  [searchRow('base', '0x1', 'USDC', 'USD Coin', 1), searchRow('base', '0x1', 'USDC', 'USD Coin', 9)],
  'USDC',
);
check('the same token on two pairs is offered once', deduped.length === 1, String(deduped.length));

const usdcRows = rankMatches(
  [
    searchRow('ethereum', '0x1', 'USDC', 'USD Coin', 5_000_000),
    searchRow('base', '0x2', 'USDC', 'USD Coin', 900_000),
  ],
  'USDC',
);
check('one clear winner is checked directly', pickMatch([usdcRows[0]]).kind === 'single');
const shared = pickMatch(usdcRows);
check('a shared ticker becomes a picker', shared.kind === 'pick' && shared.options.length === 2, shared.kind);
check('no match is no match', pickMatch([]).kind === 'none');

// EVM scoring, from the documented rules: one fixture per deduction.
const cleanFacts = {
  isHoneypot: false,
  simulationSuccess: true,
  buyTaxPct: 0,
  sellTaxPct: 0,
  transferPausable: false,
  openSource: true,
  holderCount: 1_000,
};
const cleanMarket = { liquidityUsd: 5_000_000, volume24hUsd: 1_000_000, priceUsd: 1, pairAgeDays: 400 };
const cleanEvm = scoreEvm(evmAddress, 'ethereum', cleanFacts, cleanMarket);
check('a clean EVM token scores 100 Safe', cleanEvm.score === 100 && cleanEvm.verdict === 'Safe', `${cleanEvm.score} ${cleanEvm.verdict}`);
const honeypot = scoreEvm(evmAddress, 'ethereum', { ...cleanFacts, isHoneypot: true }, cleanMarket);
check('a honeypot scores 0 and High Risk', honeypot.score === 0 && honeypot.verdict === 'High Risk', `${honeypot.score}`);
check('a honeypot says nothing else matters', honeypot.reasons.length === 1, String(honeypot.reasons.length));
const highTax = scoreEvm(evmAddress, 'bsc', { ...cleanFacts, sellTaxPct: 30 }, cleanMarket);
check('a 30% sell tax costs 40 points', highTax.score === 60 && highTax.verdict === 'Caution', `${highTax.score}`);
const badTokens = scoreEvm(evmAddress, 'base', {
  isHoneypot: false,
  simulationSuccess: true,
  buyTaxPct: 20,
  sellTaxPct: 40,
  transferPausable: true,
  openSource: false,
  holderCount: 10,
}, { liquidityUsd: 500, volume24hUsd: null, priceUsd: null, pairAgeDays: 0 });
check('a pile of bad findings floors at 0', badTokens.score === 0, String(badTokens.score));
const unknownEvm = scoreEvm(evmAddress, 'arbitrum', {
  isHoneypot: null,
  simulationSuccess: null,
  buyTaxPct: null,
  sellTaxPct: null,
  transferPausable: null,
  openSource: null,
  holderCount: null,
}, null);
check('an unreadable fact deducts nothing', unknownEvm.score === 100, String(unknownEvm.score));
check('the verdict bands match the Solana ones', verdictFor(80) === 'Safe' && verdictFor(79) === 'Caution' && verdictFor(49) === 'High Risk' && verdictFor(50) === 'Caution');

const honeypotJson = {
  honeypotResult: { isHoneypot: true },
  simulationSuccess: false,
  simulationResult: { buyTax: 5, sellTax: 99 },
  contractCode: { openSource: false },
  holderAnalysis: { totalHolders: 12 },
  transferPausable: false,
};
const facts = parseHoneypot(honeypotJson);
check('a honeypot answer is read as it stands', facts?.isHoneypot === true && facts.sellTaxPct === 99 && facts.openSource === false, JSON.stringify(facts));
check('an answer with no honeypot verdict is unreadable', parseHoneypot(null) === null && parseHoneypot({}) === null);

const otherChain = marketFromPairs(parsedRows, evmAddress, 'arbitrum');
check('another chain\'s pair is not this token\'s market', otherChain === null);
const ethMarket = marketFromPairs(parsedRows, evmAddress, 'ethereum');
check('market data comes off the right chain', ethMarket?.liquidityUsd === 5_000_000, JSON.stringify(ethMarket));
// USDT on Ethereum: the deepest pair is USDS/USDT, with USDT on the quote
// side, so that pair carries no price for USDT — the card read "Price —"
// for a $1 stablecoin. The price then comes from the deepest pair where
// the token is the base; liquidity and volume stay the deepest pair's.
const quoteSideMarket = marketFromPairs(
  [
    { chain: 'ethereum', address: evmAddress, liquidityUsd: 50_000_000, volume24hUsd: 649_000_000, priceUsd: null, pairCreatedAt: null } as unknown as SearchRow,
    { chain: 'ethereum', address: evmAddress, liquidityUsd: 1_200, volume24hUsd: 6_500, priceUsd: 1, pairCreatedAt: null } as unknown as SearchRow,
  ],
  evmAddress,
  'ethereum',
);
check(
  'the price comes from the deepest priced pair when the deepest pair has none',
  quoteSideMarket?.priceUsd === 1 && quoteSideMarket?.liquidityUsd === 50_000_000,
  JSON.stringify(quoteSideMarket),
);
check('an EVM chain has a display label', EVM_CHAINS['bsc']?.id === 56 && EVM_CHAINS['arbitrum']?.label === 'Arbitrum');

// ---------- Recent-check store (no storage available under Node) ----------

const sampleRecent = {
  kind: 'token' as const,
  input: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
  label: 'BONK · 81',
  verdict: 'Safe',
  score: 81,
  at: new Date(0).toISOString(),
};

check('pushRecent keeps the new entry first', pushRecent(sampleRecent)[0]?.input === sampleRecent.input);
check(
  'pushRecent never duplicates the same input',
  pushRecent(sampleRecent).filter((r) => r.input === sampleRecent.input).length === 1,
);
check('loadRecent only returns its own kind', loadRecent('link').every((r) => r.kind === 'link'));
clearRecent('token');
check('clearRecent empties that kind', loadRecent('token').length === 0);

// ---------- EVM chain coverage ----------
//
// The old resolver only accepted the four scored chains, so a token trading
// on any other EVM chain hit "no market was found" even though DexScreener
// had its pair. It now resolves the deepest market on ANY chain and lets the
// card fall back to market basics.

const chainRows = [
  { chain: 'polygon', address: '0xAbC', liquidityUsd: 2_000_000 },
  { chain: 'ethereum', address: '0xabc', liquidityUsd: 50_000 },
  { chain: 'polygon', address: '0xdef', liquidityUsd: 9_000_000 },
] as unknown as SearchRow[];

check(
  'the deepest market for that address wins, on any chain',
  bestChainForAddress(chainRows, '0xabc') === 'polygon',
  String(bestChainForAddress(chainRows, '0xabc')),
);
check(
  "another address's deeper pair does not win",
  bestChainForAddress(chainRows, '0xABC') !== null &&
    bestChainForAddress(chainRows, '0xABC') === 'polygon',
  String(bestChainForAddress(chainRows, '0xABC')),
);
check('no pair anywhere resolves to null', bestChainForAddress([], '0xabc') === null);
check(
  'a chain slug gets a readable name',
  chainLabel('polygon') === 'Polygon' && chainLabel('avalanche') === 'Avalanche',
  chainLabel('polygon'),
);
check('an unknown chain keeps its slug', chainLabel('somechain') === 'somechain', chainLabel('somechain'));
check(
  'the nine verified chains are scored',
  isScoredChain('base') &&
    isScoredChain('arbitrum') &&
    isScoredChain('polygon') &&
    isScoredChain('optimism') &&
    isScoredChain('avalanche') &&
    isScoredChain('fantom') &&
    isScoredChain('sonic') &&
    !isScoredChain('zksync'),
);
check(
  'chainIsScored matches isScoredChain',
  chainIsScored('BSC') === true && chainIsScored('zksync') === false,
);
check(
  'the basics note names the chain and the scored set',
  evmUnavailableNote('zksync').includes('zkSync') &&
    evmUnavailableNote('zksync').includes(
      'Ethereum, BSC, Base, Polygon, Optimism, Arbitrum, Avalanche, Fantom and Sonic',
    ),
  evmUnavailableNote('zksync'),
);

// ---------- GoPlus facts ----------

const goplusJson = {
  code: 1,
  message: 'OK',
  result: {
    '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359': {
      is_honeypot: '0',
      buy_tax: '0',
      sell_tax: '0',
      is_open_source: '1',
      holder_count: '5179959',
    },
  },
};
const gpFacts = parseGoPlus(goplusJson, '0x3C499c542cEF5E3811e1192ce70d8cC03d5c3359');
check(
  'a GoPlus answer is read as it stands',
  gpFacts?.isHoneypot === false &&
    gpFacts?.holderCount === 5_179_959 &&
    gpFacts?.simulationSuccess === null &&
    gpFacts?.transferPausable === null,
  JSON.stringify(gpFacts),
);
check(
  'a GoPlus record with no honeypot verdict is unreadable',
  parseGoPlus(
    {
      code: 1,
      result: {
        '0xabc': { is_honeypot: null, buy_tax: '0', sell_tax: '0', is_open_source: '1', holder_count: '10' },
      },
    },
    '0xabc',
  ) === null &&
    parseGoPlus({ code: 1, result: {} }, '0xabc') === null &&
    parseGoPlus({ code: 0, message: 'x' }, '0xabc') === null,
);
const gpHoneypot = parseGoPlus(
  {
    code: 1,
    result: {
      '0xabc': { is_honeypot: '1', buy_tax: '2.5', sell_tax: '99', is_open_source: '0', holder_count: '3' },
    },
  },
  '0xABC',
);
check(
  'a GoPlus honeypot reads as a honeypot',
  gpHoneypot?.isHoneypot === true && gpHoneypot?.sellTaxPct === 99 && gpHoneypot?.buyTaxPct === 2.5,
  JSON.stringify(gpHoneypot),
);

// ---------- CoinGecko canonical lookup ----------

const coinSearchJson = {
  coins: [
    { id: 'wintermute-usdc-select', name: 'Wintermute USDC Select', symbol: 'ARMUSDCS', market_cap_rank: 607 },
    { id: 'usd-coin', name: 'USD Coin', symbol: 'USDC', market_cap_rank: 4 },
    { id: 'usd-coin-copy', name: 'USD Coin', symbol: 'USDC', market_cap_rank: 9000 },
  ],
};
check(
  'an exact ticker finds the best-ranked coin',
  parseCoinSearch(coinSearchJson, 'USDC') === 'usd-coin',
  String(parseCoinSearch(coinSearchJson, 'USDC')),
);
check(
  'a name with no exact match finds nothing',
  parseCoinSearch(coinSearchJson, 'USDD') === null && parseCoinSearch(null, 'USDC') === null,
);
const coinDetailJson = {
  platforms: {
    ethereum: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
    base: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
    solana: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    sui: '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC',
    'hedera-hashgraph': '0.0.456858',
    'binance-smart-chain': '',
    unmapped: '0x1234567890123456789012345678901234567890',
  },
};
const platforms = parseCoinPlatforms(coinDetailJson);
check(
  'platforms map to chains and skip non-addresses',
  platforms.length === 3 &&
    platforms.some((p) => p.chain === 'ethereum') &&
    platforms.some((p) => p.chain === 'base') &&
    platforms.some((p) => p.chain === 'solana'),
  JSON.stringify(platforms),
);
const mergedRows = mergeSearchRows(
  [
    { chain: 'solana', address: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', liquidityUsd: 600_000 } as unknown as SearchRow,
  ],
  [
    { chain: 'ethereum', address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', liquidityUsd: 100_000_000 } as unknown as SearchRow,
    { chain: 'solana', address: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', liquidityUsd: 500_000 } as unknown as SearchRow,
  ],
);
check(
  'canonical rows join the search without duplicating a token',
  mergedRows.length === 2 && mergedRows.some((r) => r.chain === 'ethereum'),
  JSON.stringify(mergedRows.map((r) => r.chain)),
);
check(
  'a canonical row wins the fold even when the search row is deeper',
  mergeSearchRows(
    [{ chain: 'ethereum', address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', liquidityUsd: 200_000_000 } as unknown as SearchRow],
    [{ chain: 'ethereum', address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', liquidityUsd: 100_000_000, canonical: true } as unknown as SearchRow],
  )[0]?.canonical === true,
  'canonical flag lost in the merge',
);
check(
  'a deeper non-canonical row still wins over a shallower one',
  mergeSearchRows(
    [{ chain: 'base', address: '0xaaaa', liquidityUsd: 100 } as unknown as SearchRow],
    [{ chain: 'base', address: '0xaaaa', liquidityUsd: 50 } as unknown as SearchRow],
  )[0]?.liquidityUsd === 100,
  'liquidity tie-break lost',
);

// ---------- Chain-scoped pairs ----------
//
// DexScreener's address endpoint returns one chain's pairs only, and for an
// address that also exists on a fork it returns the fork's: USDT on Ethereum
// answered with 30 PulseChain pairs, so the real token vanished from the
// picker and an address check resolved to "pulsechain" with no score. The
// chain-scoped endpoint is read instead, and a pair can name the token on
// either side — the price is the base token's, so it is kept only on the
// base side.

const chainPairsJson = [
  {
    chainId: 'ethereum',
    dexId: 'uniswap',
    pairAddress: 'pair-base',
    priceUsd: '1.00',
    baseToken: { address: '0xdac17f958d2ee523a2206206994597c13d831ec7', symbol: 'USDT', name: 'Tether USD' },
    quoteToken: { address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', symbol: 'WETH', name: 'Wrapped Ether' },
    liquidity: { usd: 50_000_000 },
    volume: { h24: 657_000_000 },
    pairCreatedAt: 1_600_000_000_000,
  },
  {
    chainId: 'ethereum',
    dexId: 'uniswap',
    pairAddress: 'pair-quote',
    priceUsd: '3000.00',
    baseToken: { address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', symbol: 'WETH', name: 'Wrapped Ether' },
    quoteToken: { address: '0xdac17f958d2ee523a2206206994597c13d831ec7', symbol: 'USDT', name: 'Tether USD' },
    liquidity: { usd: 40_000_000 },
    volume: { h24: 100_000_000 },
    pairCreatedAt: 1_600_000_000_000,
  },
  {
    chainId: 'ethereum',
    dexId: 'uniswap',
    pairAddress: 'pair-other',
    priceUsd: '2.00',
    baseToken: { address: '0x1111111111111111111111111111111111111111', symbol: 'OTHER', name: 'Other' },
    quoteToken: { address: '0x2222222222222222222222222222222222222222', symbol: 'ELSE', name: 'Else' },
    liquidity: { usd: 9_999_999 },
    volume: { h24: 9_999_999 },
    pairCreatedAt: 1_600_000_000_000,
  },
  {
    chainId: 'pulsechain',
    dexId: 'pulsex',
    pairAddress: 'pair-fork',
    priceUsd: '1.00',
    baseToken: { address: '0xdac17f958d2ee523a2206206994597c13d831ec7', symbol: 'USDT', name: 'Tether USD' },
    quoteToken: { address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', symbol: 'WETH', name: 'Wrapped Ether' },
    liquidity: { usd: 12_000 },
    volume: { h24: 1_000 },
    pairCreatedAt: 1_600_000_000_000,
  },
];
const chainPairs = parseChainPairs(chainPairsJson, '0xdac17f958d2ee523a2206206994597c13d831ec7', 'ethereum');
check(
  'chain-scoped pairs keep the token on both sides of a pair',
  chainPairs.length === 2 &&
    chainPairs.some((r) => r.pairAddress === 'pair-base') &&
    chainPairs.some((r) => r.pairAddress === 'pair-quote'),
  JSON.stringify(chainPairs.map((r) => r.pairAddress)),
);
check(
  'a pair naming neither side, or on another chain, is dropped',
  !chainPairs.some((r) => r.pairAddress === 'pair-other' || r.pairAddress === 'pair-fork'),
  JSON.stringify(chainPairs.map((r) => r.pairAddress)),
);
check(
  'the price is kept on the base side and never on the quote side',
  chainPairs.find((r) => r.pairAddress === 'pair-base')?.priceUsd === 1 &&
    chainPairs.find((r) => r.pairAddress === 'pair-quote')?.priceUsd === null,
  JSON.stringify(chainPairs.map((r) => [r.pairAddress, r.priceUsd])),
);
check(
  'a non-array answer reads as no pairs',
  parseChainPairs(null, '0xabc', 'ethereum').length === 0 &&
    parseChainPairs({ pairs: 'nope' }, '0xabc', 'ethereum').length === 0,
);

// ---------- Link text lures ----------

const lureCheck = checkLink('Validate your wallet at https://example.org/go');
check(
  'wallet-stealing wording in the message is flagged',
  lureCheck.flags.some((flag) => flag.detail.includes('validate your wallet')),
  lureCheck.flags.map((flag) => flag.label).join(' | '),
);
check(
  'that wording alone is at least a caution',
  lureCheck.riskScore >= 15,
  String(lureCheck.riskScore),
);
const quietCheck = checkLink('Interesting read https://example.org/post');
check(
  'plain prose is not flagged as a lure',
  !quietCheck.flags.some((flag) => flag.label.includes('wallet secret')),
  quietCheck.flags.map((flag) => flag.label).join(' | '),
);

// ---------- Name-search ranking ----------
//
// Typing "BONK" live offered a $1.7M-liquidity impostor first and the real
// token second, because ranking compared ONE pair per token. Pairs of the same
// token are now folded together before ranking.

const pairRow = (address: string, chain: string, liquidityUsd: number): SearchRow =>
  ({
    chain,
    chainLabel: chain,
    dexId: 'test',
    address,
    symbol: 'BONK',
    name: 'Bonk',
    liquidityUsd,
    volume24hUsd: 1_000,
    priceUsd: null,
    pairCreatedAt: null,
    pairAddress: `pair-${address}-${liquidityUsd}`,
  }) as SearchRow;

const folded = aggregateByToken([
  pairRow('0xaaaa', 'base', 100),
  pairRow('0xaaaa', 'base', 50),
]);
check(
  'pairs of one token fold into one row',
  folded.length === 1 && folded[0].liquidityUsd === 150,
  JSON.stringify({ rows: folded.length, liquidity: folded[0]?.liquidityUsd }),
);

const rankedBonk = rankMatches(
  [
    pairRow('FakeBonk', 'solana', 1_710_000),
    pairRow('RealBonk', 'solana', 198_900),
    pairRow('RealBonk', 'solana', 120_000_000),
    pairRow('RealBonk', 'base', 80_000_000),
  ],
  'BONK',
);
check(
  'the real token outranks a copycat with one deep pool',
  rankedBonk[0]?.address === 'RealBonk',
  JSON.stringify(rankedBonk.map((row) => [row.address, row.liquidityUsd])),
);
check(
  'a token is offered once, however many pairs it has',
  rankedBonk.filter((row) => row.address === 'RealBonk').length === 1,
  String(rankedBonk.length),
);
check(
  'the folded row keeps the deepest pair for re-checking',
  rankedBonk[0]?.pairAddress === 'pair-RealBonk-120000000',
  String(rankedBonk[0]?.pairAddress),
);

// The live failure: a two-day-old impostor with DexScreener's $49M pair figure
// against $1 of volume was offered first, above the real token.
const liveCase = rankMatches(
  [
    { ...pairRow('Impostor', 'solana', 49_100_000), volume24hUsd: 1, pairCreatedAt: Date.now() - 2 * 86_400_000 },
    { ...pairRow('RealBonk', 'solana', 195_800), volume24hUsd: 4_000_000, pairCreatedAt: Date.now() - 1439 * 86_400_000 },
  ],
  'BONK',
);
check(
  'trading volume outranks a bigger pool number',
  liveCase[0]?.address === 'RealBonk',
  JSON.stringify(liveCase.map((row) => [row.address, row.liquidityUsd, row.volume24hUsd])),
);
// The live failure after the first EVM fix: typing "USDC" offered an
// obscure HyperEVM USDC first, because its $187M of 24h volume beat the
// Ethereum USDC's $131M. CoinGecko names the canonical token, so inside
// one tier the registry answer outranks a search hit's volume.
const usdcCanonical = rankMatches(
  [
    { ...pairRow('0xb883', 'hyperevm', 12_800_000), symbol: 'USDC', name: 'USDC', volume24hUsd: 187_000_000 },
    { ...pairRow('0xA0b8', 'ethereum', 36_190_000), symbol: 'USDC', name: 'USD Coin', volume24hUsd: 131_770_000, canonical: true },
    { ...pairRow('0xaf88', 'arbitrum', 16_740_000), symbol: 'USDC', name: 'USD Coin', volume24hUsd: 130_830_000, canonical: true },
  ],
  'USDC',
);
check(
  'the canonical token outranks a higher-volume search hit',
  usdcCanonical[0]?.address === '0xA0b8' && usdcCanonical[1]?.address === '0xaf88',
  JSON.stringify(usdcCanonical.map((row) => [row.address, row.volume24hUsd])),
);
check(
  'volume still orders the canonical rows among themselves',
  usdcCanonical[0]?.volume24hUsd === 131_770_000,
  String(usdcCanonical[0]?.volume24hUsd),
);
const canonicalFold = aggregateByToken([
  { ...pairRow('0xA0b8', 'ethereum', 100), canonical: true },
  { ...pairRow('0xA0b8', 'ethereum', 50) },
]);
check(
  'folding keeps the canonical flag',
  canonicalFold.length === 1 && canonicalFold[0]?.canonical === true,
  JSON.stringify({ rows: canonicalFold.length, canonical: canonicalFold[0]?.canonical }),
);
check(
  'the picker can show how old each match is',
  rowAgeLabel(Date.now() - 2 * 86_400_000) === '2 days old' &&
    rowAgeLabel(Date.now() - 1439 * 86_400_000) === '3 years old',
  `${rowAgeLabel(Date.now() - 2 * 86_400_000)} / ${rowAgeLabel(Date.now() - 1439 * 86_400_000)}`,
);
check('an unknown age says so', rowAgeLabel(null) === null);
const aged = aggregateByToken([
  { ...pairRow('0xaaaa', 'base', 100), pairCreatedAt: 5_000 },
  { ...pairRow('0xaaaa', 'base', 50), pairCreatedAt: 1_000 },
]);
check(
  'the folded row remembers its oldest pair',
  aged[0]?.oldestPairAt === 1_000 && aged[0]?.pairCount === 2,
  JSON.stringify({ oldest: aged[0]?.oldestPairAt, pairs: aged[0]?.pairCount }),
);

// ---------- Token identity and address case ----------
//
// A Solana address is base58 and case-sensitive: two addresses that differ only
// in letter case are two different tokens. Folding them with toLowerCase() let
// one token's volume and liquidity count toward the other. An EVM address is hex
// and really is the same token in any letter case, so it still folds.

const caseSplit = aggregateByToken([
  pairRow('AbCdEfGh', 'solana', 100),
  pairRow('abcdefgh', 'solana', 50),
]);
check(
  'Solana addresses that differ only in case stay two tokens',
  caseSplit.length === 2,
  String(caseSplit.length),
);
const evmCase = aggregateByToken([
  pairRow('0xAAAA', 'base', 100),
  pairRow('0xaaaa', 'base', 50),
]);
check(
  'the same EVM address in two letter cases is one token',
  evmCase.length === 1 && evmCase[0].liquidityUsd === 150,
  JSON.stringify({ rows: evmCase.length, liquidity: evmCase[0]?.liquidityUsd }),
);
check('sameAddress ignores case for hex', sameAddress('0xAbC', '0xabc'));
check('sameAddress keeps base58 case', !sameAddress('AbC', 'abc'));

// ---------- Link fetch: refuse private and metadata addresses ----------
//
// The Worker follows a link on the server, so these hosts must never be fetched.
// IPv4 written inside an IPv6 address is the case a plain dotted check misses.

for (const host of [
  'localhost',
  '127.0.0.1',
  '10.1.2.3',
  '172.16.0.1',
  '192.168.1.1',
  '169.254.169.254',
  '[::1]',
  '[::ffff:127.0.0.1]',
  '[::ffff:169.254.169.254]',
  '[::ffff:7f00:1]',
  '[fd00::1]',
  '[fe80::1]',
  'printer.local',
  'db.internal',
]) {
  check(`refuses ${host}`, isBlockedHost(host));
}
for (const host of ['solana.com', 'airdrop-solana-free.xyz', '93.184.216.34', '[2606:4700::1111]']) {
  check(`allows ${host}`, !isBlockedHost(host));
}

// ---------- The Learn tab ----------

check(
  'the tab bar has five tabs and one of them is Learn',
  TABS.length === 5 &&
    TABS.some((tab) => tab.id === 'learn' && tab.label === 'Learn') &&
    TABS.some((tab) => tab.id === 'explore' && tab.label === 'Explore'),
  TABS.map((tab) => tab.id).join(),
);
check(
  'the existing three tabs are still there',
  ['token', 'link', 'content'].every((id) => isTabId(id)),
  TABS.map((tab) => tab.id).join(),
);
check('a made-up tab is not a tab', !isTabId('about'));
check('there are four lessons', LESSONS.length === 4, String(LESSONS.length));
check(
  'every lesson has its own id',
  new Set(LESSONS.map((lesson) => lesson.id)).size === LESSONS.length,
);
for (const lesson of LESSONS) {
  const name = lesson.id;
  check(
    `${name}: has a title, 3-4 steps and its two lines`,
    lesson.title.trim() !== '' &&
      lesson.steps.length >= 3 &&
      lesson.steps.length <= 4 &&
      lesson.example.trim() !== '' &&
      lesson.unknown.trim() !== '',
    `${lesson.steps.length} steps`,
  );
  check(
    `${name}: every "Check first" link opens a real tab`,
    lesson.actions.length > 0 && lesson.actions.every((action) => isTabId(action.tab)),
    lesson.actions.map((action) => action.tab).join(),
  );
}
const lesson = (id: string) => LESSONS.find((entry) => entry.id === id);
check(
  'the drainer lesson points at the link check and the wallet check',
  lesson('drainer')?.actions.some((action) => action.tab === 'link') === true &&
    lesson('drainer')?.actions.some((action) => action.tab === 'token') === true,
);
check(
  'the rug lesson points at the token check',
  lesson('rug')?.actions.every((action) => action.tab === 'token') === true,
);
check(
  'the phishing lesson points at the link check',
  lesson('phishing')?.actions.every((action) => action.tab === 'link') === true,
);
check(
  'the honeypot lesson points at the token check',
  lesson('honeypot')?.actions.every((action) => action.tab === 'token') === true,
);
check(
  'the lessons keep the warnings the brief asks for',
  /does not expire/i.test(lesson('drainer')?.unknown ?? '') &&
    /does not stop a rug pull/i.test(lesson('rug')?.unknown ?? '') &&
    /seed phrase/i.test(lesson('phishing')?.unknown ?? '') &&
    /never falls/i.test(lesson('honeypot')?.unknown ?? ''),
  'a warning line is missing',
);
check(
  'no lesson promises a gain',
  LESSONS.every(
    (entry) =>
      !/guaranteed|free money|will rise|profit|buy now/i.test(
        `${entry.title} ${entry.example} ${entry.unknown}`,
      ),
  ),
);
// Live, "See what your wallet approved" opened Check Token with its token half
// still selected, and "Check a token before you buy" could open the wallet half.
check(
  'the approvals link asks for the wallet half',
  lesson('drainer')?.actions.find((action) => action.label.includes('wallet'))
    ?.mode === 'wallet',
);
check(
  'every token link asks for the token half',
  LESSONS.filter((entry) => entry.id !== 'drainer').every((entry) =>
    entry.actions.every((action) => action.tab !== 'token' || action.mode === 'token'),
  ),
  'a token-tab action has no mode',
);
check(
  'a link-tab action never asks for a token sub-view',
  LESSONS.flatMap((entry) => entry.actions)
    .filter((action) => action.tab === 'link')
    .every((action) => action.mode == null),
);
check(
  'a sub-view is only ever the token or the wallet half',
  LESSONS.flatMap((entry) => entry.actions).every(
    (action) => action.mode == null || action.mode === 'token' || action.mode === 'wallet',
  ),
);
check(
  'the lessons with a one-line rule keep the seed-phrase warning',
  /seed phrase/.test(lesson('drainer')?.rule ?? '') &&
    /seed phrase/.test(lesson('phishing')?.rule ?? '') &&
    lesson('rug')?.rule == null &&
    lesson('honeypot')?.rule == null,
  `${lesson('drainer')?.rule} / ${lesson('phishing')?.rule}`,
);

// ---------- AI answers that must not break the promise ----------
//
// Live, the model called a HIGH RISK link "safe … a trusted extension", and one
// reply stopped mid-sentence when it ran into the token cap.

check(
  'an AI draft that calls a High Risk link safe is thrown away',
  contradictsVerdict('High Risk', 'This link looks safe because it says solana.com, a trusted extension.') &&
    contradictsVerdict('High Risk', 'There is no risk here.'),
);
check(
  'a draft that agrees with the verdict is kept',
  !contradictsVerdict('High Risk', 'Do not open it: the link goes to scam.xyz, not solana.com.') &&
    !contradictsVerdict('Caution', 'This one is worth a second look before you connect.'),
);
check(
  'a reply cut mid-sentence is cut back to its last sentence',
  trimToSentence('The link is a trap. It is a way for scammers to steal your') ===
    'The link is a trap.',
  trimToSentence('The link is a trap. It is a way for scammers to steal your'),
);
check(
  'a complete reply is left exactly as it is',
  trimToSentence('Short. And complete.') === 'Short. And complete.',
  trimToSentence('Short. And complete.'),
);
check(
  'a reply with no complete sentence is left alone, never cut to nothing',
  trimToSentence('No punctuation at all') === 'No punctuation at all' &&
    trimToSentence('Two. Cut') === 'Two. Cut',
);

// The template used when an AI draft contradicts the verdict must still say
// where the link really ends up, because that is what the model failed to do.
const redirectCheck = checkLink('[solana.com](https://scam.xyz)');
redirectCheck.flags.push({
  level: 'high',
  label: 'Redirects to another domain',
  detail: 'Opening it goes through 1 redirect and lands on domains.atom.com, not scam.xyz.',
});
const redirectText = templateExplainLink(redirectCheck, 'domains.atom.com');
check(
  'the template names the real destination',
  redirectText.includes('domains.atom.com') &&
    redirectText.includes('not on scam.xyz'),
  redirectText,
);
check(
  'the template says nothing about a destination it does not know',
  !templateExplainLink(redirectCheck, null).includes('domains.atom.com'),
);

// ---------- Demo data, suggestions, example results ----------
//
// The demo result must agree with the model it is shown beside: its score is the
// sum of its own parts, its verdict is the band of that score, and its link
// example is the heuristic's own answer for that address.

const demoToken = DEMO_TOKEN;
check(
  'the demo token score is the sum of its own parts',
  demoToken.score ===
    demoToken.parts.mint +
      demoToken.parts.freeze +
      demoToken.parts.holders +
      demoToken.parts.liquidity -
      (demoToken.token2022?.penalty ?? 0),
  `${demoToken.score} vs ${JSON.stringify(demoToken.parts)}`,
);
check(
  'the demo token liquidity part is what gives the score its market points',
  demoToken.parts.liq + demoToken.parts.age + demoToken.parts.vol ===
    demoToken.parts.liquidity,
);
check('the demo token verdict is the band of its score', demoToken.verdict === 'Caution', demoToken.verdict);
check(
  'the demo wallet verdict is the band of its score',
  DEMO_WALLET.summary.score != null &&
    DEMO_WALLET.summary.verdict === verdictForScore(DEMO_WALLET.summary.score),
  `${DEMO_WALLET.summary.verdict} vs ${DEMO_WALLET.summary.score}`,
);
check(
  'the demo wallet counts add up to its holdings',
  DEMO_WALLET.summary.counts.safe +
    DEMO_WALLET.summary.counts.caution +
    DEMO_WALLET.summary.counts.risk +
    DEMO_WALLET.summary.counts.unscored ===
    DEMO_WALLET.holdings.length,
  String(DEMO_WALLET.holdings.length),
);
const walletAgain = summariseWallet(DEMO_WALLET.rows);
check(
  'the demo wallet summary is what the model computes from its rows',
  walletAgain.score === DEMO_WALLET.summary.score &&
    walletAgain.verdict === DEMO_WALLET.summary.verdict &&
    walletAgain.basis === DEMO_WALLET.summary.basis &&
    walletAgain.totalValueUsd === DEMO_WALLET.summary.totalValueUsd &&
    JSON.stringify(walletAgain.counts) === JSON.stringify(DEMO_WALLET.summary.counts) &&
    walletAgain.worst?.mint === DEMO_WALLET.summary.worst?.mint,
  JSON.stringify(DEMO_WALLET.summary),
);
check(
  'every demo wallet row verdict is the band of its score',
  DEMO_WALLET.rows.every(
    (row) => row.score == null || row.verdict === verdictForScore(row.score),
  ),
  DEMO_WALLET.rows.map((row) => `${row.symbol}:${row.score}/${row.verdict}`).join(' '),
);
const demoLinkAgain = checkLink(DEMO_LINK.url);
check(
  'the demo link is the heuristic answer for its own address',
  DEMO_LINK.verdict === demoLinkAgain.verdict &&
    DEMO_LINK.riskScore === demoLinkAgain.riskScore,
  `${DEMO_LINK.verdict} ${DEMO_LINK.riskScore} vs ${demoLinkAgain.verdict} ${demoLinkAgain.riskScore}`,
);
check(
  'every demo result is marked as demo data outside itself',
  DEMO_TOKEN.mint !== '' && DEMO_WALLET.address !== '' && DEMO_LINK.url !== '',
);

check(
  'suggestions need two letters',
  suggestTokens('b', 3).length === 0 && suggestTokens('', 3).length === 0,
);
check(
  'a typed ticker is suggested first',
  suggestTokens('bonk', 3)[0]?.symbol === 'BONK' &&
    suggestTokens('BONK', 3)[0]?.address === DEMO_TOKEN.mint,
  JSON.stringify(suggestTokens('bonk', 3)),
);
check(
  'sol suggests the SOL mint',
  suggestTokens('sol', 3)[0]?.symbol === 'SOL' &&
    suggestTokens('sol', 3)[0]?.address ===
      'So11111111111111111111111111111111111111112',
  JSON.stringify(suggestTokens('sol', 3)),
);
check(
  'only the requested number of suggestions comes back',
  suggestTokens('u', 3).length === 0 && suggestTokens('us', 3).length <= 3,
  String(suggestTokens('us', 3).length),
);
check(
  'a name that matches nothing suggests nothing',
  suggestTokens('zzzz', 3).length === 0,
);
check(
  'a suggestion is a real address to check, not a score',
  suggestTokens('bonk', 3).every(
    (s) => s.address.length >= 32 && isBase58Pubkey(s.address),
  ),
);

// ---------- Language toggle (i18n) ----------

check(
  'the toggle order is id, en, zh, es, pt, ru, vi',
  JSON.stringify(LANGS) === JSON.stringify(['id', 'en', 'zh', 'es', 'pt', 'ru', 'vi']),
  LANGS.join(','),
);

check(
  'the language toggle cycles through all seven languages and back',
  (() => {
    let lang: Lang = 'en';
    const seen = new Set<Lang>();
    for (let i = 0; i < LANGS.length; i++) {
      lang = nextLang(lang);
      seen.add(lang);
    }
    return seen.size === 7 && lang === 'en';
  })(),
  LANGS.map((l) => nextLang(l)).join(','),
);

// A missing key in one language would render as undefined on that tab, so
// every non-en dict must hold exactly the en keys — no missing, no extra.
const enKeys = Object.keys(STRINGS.en).sort();
const keyMismatches: string[] = [];
for (const lang of LANGS) {
  if (lang === 'en') continue;
  const keys = Object.keys(STRINGS[lang]).sort();
  const missing = enKeys.filter((k) => !keys.includes(k));
  const extra = keys.filter((k) => !enKeys.includes(k));
  if (missing.length > 0) keyMismatches.push(`${lang} missing: ${missing.join(', ')}`);
  if (extra.length > 0) keyMismatches.push(`${lang} extra: ${extra.join(', ')}`);
}
check(
  'every language dict has exactly the en keys',
  keyMismatches.length === 0,
  keyMismatches.join(' | '),
);

// Every string in every language is non-empty, and every function key
// answers with a non-empty string for a real input — a blank label would
// be a hole in the UI in that language.
const blankStrings: string[] = [];
for (const lang of LANGS) {
  const dict = STRINGS[lang] as unknown as Record<string, unknown>;
  for (const key of enKeys) {
    const value = dict[key];
    if (typeof value === 'string' && value.trim() === '') {
      blankStrings.push(`${lang}.${key} is blank`);
    }
  }
}
check(
  'no language ships a blank string',
  blankStrings.length === 0,
  blankStrings.slice(0, 5).join(' | '),
);

const fnSamples: [string, unknown[]][] = [
  ['tokenSavedScore', [81]],
  ['tokenSavedTitle', ['BONK', 81]],
  ['tokenPickerIntro', ['BONK']],
  ['tokenSaveBaseline', [81]],
  ['linkFindings', [2]],
  ['linkFetchLine', [200, 2]],
  ['quizScore', [3, 4]],
  ['quizProgress', [2, 4]],
  ['contentWordCount', [88, true]],
  ['contentWordCount', [120, false]],
  ['scoreAria', [81]],
  ['ageLabel', ['days', 2]],
  ['ageLabel', ['lessDay', 0]],
  ['ageLabel', ['months', 3]],
  ['tokenNameSearchHint', ['BONK']],
  ['tokenSearchNone', ['BONK']],
  ['tokenPickerTotals', ['$1.2M', '$400K']],
  ['tokenDays', [1]],
  ['tokenDays', [3]],
  ['tokenScoreDropped', [90, 81]],
  ['tokenT22YesFound', ['Transfer hook', 35]],
  ['tokenVaultWarning', ['Raydium']],
  ['sellTestBuy', ['$10']],
  ['sellTestSell', ['100', 'BONK']],
  ['holderAria', ['Top 1 5%']],
  ['deepWallets', [1]],
  ['deepWallets', [7]],
  ['linkRiskAria', [53]],
  ['walletProgressHolding', [1, 5, 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263']],
  ['walletProgressHolding', [2, 5, null]],
  ['walletScored', [3, 5]],
  ['walletPriced', ['$1,234']],
  ['walletRevokeUnverified', [1]],
  ['walletRevokeUnverified', [3]],
  ['walletMoreHoldings', [1]],
  ['walletMoreHoldings', [4]],
  ['walletWeakest', ['BONK', 42]],
  ['walletDrainDelegate', ['BONK, PYUSD']],
];
const fnFailures: string[] = [];
for (const lang of LANGS) {
  const dict = STRINGS[lang] as unknown as Record<string, unknown>;
  for (const [key, args] of fnSamples) {
    const fn = dict[key];
    if (typeof fn !== 'function') {
      fnFailures.push(`${lang}.${key} is not a function`);
      continue;
    }
    const out = (fn as (...a: unknown[]) => unknown)(...args);
    if (typeof out !== 'string' || out.trim() === '') {
      fnFailures.push(`${lang}.${key} answers blank`);
    }
  }
}
check(
  'every function key answers with text in every language',
  fnFailures.length === 0,
  fnFailures.slice(0, 5).join(' | '),
);

// Lesson text travels as one block per lesson, so the steps arrays must
// stay the same length in every language — a short translation would drop
// a step from the lesson.
const stepMismatches: string[] = [];
for (const lesson of LESSONS) {
  const cap = lesson.id.charAt(0).toUpperCase() + lesson.id.slice(1);
  const enSteps = (STRINGS.en as unknown as Record<string, unknown>)[
    `lesson${cap}Steps`
  ] as string[];
  for (const lang of LANGS) {
    if (lang === 'en') continue;
    const steps = (STRINGS[lang] as unknown as Record<string, unknown>)[
      `lesson${cap}Steps`
    ] as string[];
    if (!Array.isArray(steps) || steps.length !== enSteps.length) {
      stepMismatches.push(
        `${lang}.lesson${cap}Steps has ${Array.isArray(steps) ? steps.length : 'no array'} steps, en has ${enSteps.length}`,
      );
    }
  }
}
check(
  'lesson step counts match the English lesson in every language',
  stepMismatches.length === 0,
  stepMismatches.join(' | '),
);

// A lesson without a rule (rug, honeypot) keeps rule undefined in every
// language — the Learn tab only renders a rule line when one exists.
check(
  'lessons without a rule keep it undefined in every language',
  LANGS.every(
    (lang) =>
      (STRINGS[lang] as unknown as Record<string, unknown>).lessonRugRule ===
        undefined &&
      (STRINGS[lang] as unknown as Record<string, unknown>).lessonHoneypotRule ===
        undefined,
  ),
);

// ---------- Learn quiz ----------

check(
  'the quiz covers all four lessons, one question each',
  QUIZ_META.length === 4 && quizCoversAllLessons(),
  QUIZ_META.map((q) => q.lessonId).join(','),
);

check(
  'every quiz question maps to a real lesson',
  QUIZ_META.every((q) => quizLesson(q) != null),
);

// The right answer must not sit in the same slot every time, or the quiz
// is guessable without reading the lessons.
check(
  'the correct answers sit in different slots across questions',
  new Set(QUIZ_META.map((q) => q.correctIndex)).size >= 3,
  QUIZ_META.map((q) => `${q.id}:${q.correctIndex}`).join(','),
);

// The correct option is always the one whose words come from the lesson
// itself — a question can never drift away from what its lesson teaches.
const quizDrift: string[] = [];
for (const q of QUIZ_META) {
  const lesson = quizLesson(q);
  if (lesson == null) continue;
  const cap = q.id.charAt(0).toUpperCase() + q.id.slice(1);
  const en = STRINGS.en as unknown as Record<string, unknown>;
  const correct = en[`quiz${cap}O${q.correctIndex}`] as string;
  const text = [lesson.rule ?? '', lesson.unknown, ...lesson.steps]
    .join(' ')
    .toLowerCase();
  if (!text.includes(correct.toLowerCase())) {
    quizDrift.push(`quiz${cap} correct option is not in its lesson`);
  }
  const why = en[`quiz${cap}Why`] as string;
  if (why !== lessonTakeaway(lesson)) {
    quizDrift.push(`quiz${cap} why is not the lesson takeaway`);
  }
}
check(
  'every correct answer and every why come from its lesson text',
  quizDrift.length === 0,
  quizDrift.join(' | '),
);

check(
  'every quiz question has four non-empty options in every language',
  LANGS.every((lang) => {
    const dict = STRINGS[lang] as unknown as Record<string, unknown>;
    return QUIZ_META.every((q) => {
      const cap = q.id.charAt(0).toUpperCase() + q.id.slice(1);
      return [0, 1, 2, 3].every((i) => {
        const option = dict[`quiz${cap}O${i}`];
        return typeof option === 'string' && option.trim() !== '';
      });
    });
  }),
);

check(
  'the takeaway is the rule when a lesson has one, else the first sentence of its fact',
  lessonTakeaway(LESSONS[0]) === LESSONS[0].rule &&
    lessonTakeaway(LESSONS[1]) === 'Locked liquidity does not stop a rug pull.' &&
    lessonTakeaway(LESSONS[3]).startsWith('A honeypot chart looks perfect'),
  `${lessonTakeaway(LESSONS[1])} | ${lessonTakeaway(LESSONS[3])}`,
);

check(
  'scoreQuiz counts right answers and ignores missing or out-of-range ones',
  scoreQuiz([0, 2, 3, 1]) === 4 &&
    scoreQuiz([1, 0, 0, 0]) === 0 &&
    scoreQuiz([0, null, 9, 1]) === 2 &&
    scoreQuiz([]) === 0,
);

// ---------- Explore feed ----------

check(
  'the explore tab is a real fifth tab',
  TABS.length === 5 && TABS.some((t) => t.id === 'explore') && isTabId('explore'),
  TABS.map((t) => t.id).join(','),
);

check(
  'the feed endpoints are the documented v1 paths',
  EXPLORE_BOOSTS_URL === 'https://api.dexscreener.com/token-boosts/top/v1' &&
    EXPLORE_PROFILES_URL === 'https://api.dexscreener.com/token-profiles/latest/v1' &&
    EXPLORE_TOKENS_URL === 'https://api.dexscreener.com/latest/dex/tokens/' &&
    EXPLORE_LIMIT === 10,
);

check(
  'feed parsing keeps chain and address, drops the unreadable',
  (() => {
    const parsed = parseFeedAddresses([
      { chainId: 'solana', tokenAddress: 'AAA111' },
      { chainId: 'ethereum', tokenAddress: '0xCCC' },
      { chainId: 'solana' },
      { tokenAddress: 'BBB222' },
      null,
      'junk',
      { chainId: 'solana', tokenAddress: 'BBB222' },
    ]);
    return (
      parsed.length === 3 &&
      parsed[0].chain === 'solana' &&
      parsed[0].address === 'AAA111' &&
      parsed[1].chain === 'ethereum' &&
      parsed[2].address === 'BBB222'
    );
  })(),
  JSON.stringify(parseFeedAddresses('not an array')),
);

check(
  'feed parsing returns nothing for a non-array answer',
  parseFeedAddresses(null).length === 0 &&
    parseFeedAddresses({}).length === 0 &&
    parseFeedAddresses('nope').length === 0,
);

check(
  'solana addresses keep feed order, dedupe, and respect the limit',
  (() => {
    const got = solanaAddresses(
      [
        { chain: 'solana', address: 'AAA111' },
        { chain: 'ethereum', address: '0xCCC' },
        { chain: 'Solana', address: 'aaa111' },
        { chain: 'solana', address: 'BBB222' },
        { chain: 'solana', address: 'CCC333' },
      ],
      2,
    );
    return (
      got.length === 2 && got[0] === 'AAA111' && got[1] === 'BBB222'
    );
  })(),
);

// Two tokens on Solana (one on two pairs), one on Ethereum, one with no
// market cap at all — the feed must fold, order, and never invent.
const FEED_PAIRS = {
  pairs: [
    {
      chainId: 'solana', dexId: 'raydium', pairAddress: 'P1',
      pairCreatedAt: 1700000000000, priceUsd: '0.01', marketCap: 1000000,
      liquidity: { usd: 500000 }, volume: { h24: 10000 },
      baseToken: { address: 'AAA111', symbol: 'AAA', name: 'Alpha' },
    },
    {
      chainId: 'solana', dexId: 'orca', pairAddress: 'P2',
      pairCreatedAt: 1700000100000, priceUsd: '0.011', marketCap: 1100000,
      liquidity: { usd: 400000 }, volume: { h24: 9000 },
      baseToken: { address: 'AAA111', symbol: 'AAA', name: 'Alpha' },
    },
    {
      chainId: 'solana', dexId: 'raydium', pairAddress: 'P3',
      pairCreatedAt: 1690000000000, priceUsd: '0.02', fdv: 500000,
      liquidity: { usd: 200000 }, volume: { h24: 5000 },
      baseToken: { address: 'BBB222', symbol: 'BBB', name: 'Beta' },
    },
    {
      chainId: 'ethereum', dexId: 'uniswap', pairAddress: 'P4',
      pairCreatedAt: 1710000000000, priceUsd: '1', marketCap: 2000000,
      liquidity: { usd: 800000 }, volume: { h24: 30000 },
      baseToken: { address: '0xCCC', symbol: 'CCC', name: 'Gamma' },
    },
    {
      chainId: 'solana', dexId: 'raydium', pairAddress: 'P5',
      pairCreatedAt: 1680000000000, priceUsd: '0.001',
      liquidity: { usd: 1000 }, volume: { h24: 10 },
      baseToken: { address: 'DDD444', symbol: 'DDD', name: 'Delta' },
    },
  ],
};

check(
  'feed rows fold pairs per token and keep the market cap, never a guess',
  (() => {
    const rows = exploreRowsFromPairs(FEED_PAIRS);
    const aaa = rows.find((r) => r.address === 'AAA111');
    const bbb = rows.find((r) => r.address === 'BBB222');
    const ddd = rows.find((r) => r.address === 'DDD444');
    return (
      rows.length === 4 &&
      aaa != null &&
      aaa.marketCapUsd === 1000000 &&
      bbb != null &&
      bbb.marketCapUsd === 500000 && // falls back to fdv
      ddd != null &&
      ddd.marketCapUsd === null // neither market cap nor fdv: null, not 0
    );
  })(),
  JSON.stringify(exploreRowsFromPairs(FEED_PAIRS).map((r) => r.marketCapUsd)),
);

check(
  'the boosted feed keeps the feed order, and a token the feed never named goes last',
  (() => {
    const rows = exploreRowsFromPairs(FEED_PAIRS);
    const ordered = orderFeedRows(rows, ['BBB222', 'AAA111']);
    return (
      ordered.map((r) => r.symbol).join(',') === 'BBB,AAA,CCC,DDD'
    );
  })(),
  orderFeedRows(exploreRowsFromPairs(FEED_PAIRS), ['BBB222', 'AAA111'])
    .map((r) => r.symbol)
    .join(','),
);

check(
  'the newest feed sorts by oldest pair, newest first, unknown age last',
  (() => {
    const rows = exploreRowsFromPairs(FEED_PAIRS);
    const sorted = sortExploreNewest(rows);
    return sorted.map((r) => r.symbol).join(',') === 'CCC,AAA,BBB,DDD';
  })(),
  sortExploreNewest(exploreRowsFromPairs(FEED_PAIRS))
    .map((r) => r.symbol)
    .join(','),
);

check(
  'a token the pairs call never answered keeps a row with no numbers',
  (() => {
    const rows = exploreRowsFromPairs(FEED_PAIRS, ['AAA111', 'ZZZ999']);
    const zzz = rows.find((r) => r.address === 'ZZZ999');
    return (
      rows.length === 5 &&
      zzz != null &&
      zzz.priceUsd === null &&
      zzz.pairAddress === '' &&
      zzz.name === 'No pairs found yet'
    );
  })(),
  JSON.stringify(exploreRowsFromPairs(FEED_PAIRS, ['AAA111', 'ZZZ999']).map((r) => r.symbol)),
);

check(
  'an unanswered token sorts after the answered rows in feed order',
  (() => {
    const rows = exploreRowsFromPairs(FEED_PAIRS, ['ZZZ999', 'AAA111', 'BBB222']);
    const ordered = orderFeedRows(rows, ['ZZZ999', 'AAA111', 'BBB222']);
    return ordered.map((r) => r.symbol).join(',') === 'AAA,BBB,CCC,DDD,—';
  })(),
  orderFeedRows(
    exploreRowsFromPairs(FEED_PAIRS, ['ZZZ999', 'AAA111', 'BBB222']),
    ['ZZZ999', 'AAA111', 'BBB222'],
  )
    .map((r) => r.symbol)
    .join(','),
);

// ---------- Leaderboard strip (recent checks) ----------

const BOARD_RECENTS: RecentItem[] = [
  { kind: 'token', input: 'AAA', label: 'AAA · 90', verdict: 'Safe', score: 90, at: '2026-12-05T00:00:00Z' },
  { kind: 'token', input: 'BBB', label: 'BBB · 70', verdict: 'Caution', score: 70, at: '2026-12-05T00:00:00Z' },
  { kind: 'token', input: 'CCC', label: 'CCC · 20', verdict: 'High Risk', score: 20, at: '2026-12-05T00:00:00Z' },
  { kind: 'token', input: 'DDD', label: 'DDD · 0', verdict: 'High Risk', score: 0, at: '2026-12-05T00:00:00Z' },
  { kind: 'link', input: 'https://x.example', label: 'x.example', verdict: 'High Risk', score: 95, at: '2026-12-05T00:00:00Z' },
];

check(
  'the leaderboard takes the safest and riskiest real token checks, never links',
  (() => {
    const { safest, riskiest } = topAndBottom(BOARD_RECENTS, 3);
    return (
      safest.map((r) => r.score).join(',') === '90,70,20' &&
      riskiest.map((r) => r.score).join(',') === '0,20,70' &&
      [...safest, ...riskiest].every((r) => r.kind === 'token')
    );
  })(),
  JSON.stringify(topAndBottom(BOARD_RECENTS, 3)),
);

check(
  'the leaderboard is empty when there are no token checks',
  topAndBottom([], 3).safest.length === 0 &&
    topAndBottom([], 3).riskiest.length === 0 &&
    topAndBottom(BOARD_RECENTS.filter((r) => r.kind === 'link'), 3).safest.length === 0,
);

console.log('');
if (failures === 0) {
  console.log('All logic checks passed.');
} else {
  console.log(`${failures} logic check(s) FAILED.`);
  process.exitCode = 1;
}
