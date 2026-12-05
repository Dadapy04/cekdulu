// CheckFirst — 7 languages: id, en, zh, es, pt, ru, vi.
// Modelled on RugRadar's i18n: one Dict interface, one dict per language
// in sibling files (i18n.zh.ts etc.) so each stays independently
// reviewable, STRINGS assembles them here. Default language is 'en' —
// the app is fully English since 1 Dec and the SLAY HACKS submission is
// English. The header toggle switches the whole UI immediately; the choice
// persists in localStorage.
//
// Scope, stated honestly: the dict covers the app shell, the Explore feed,
// the Learn lessons and quiz, and the main flows of Check Token / Check
// Link / Make Content (forms, buttons, verdicts, loading, empty and error
// states). Deliberately NOT in the dict yet, and still English: the AI
// explanation text (written by the Worker in English), the deep-check
// detail sentences, the wallet holdings table, and the About sheet body.
// Those are listed in the build report, not silently left behind.

import { id } from './i18n.id';
import { zh } from './i18n.zh';
import { es } from './i18n.es';
import { pt } from './i18n.pt';
import { ru } from './i18n.ru';
import { vi } from './i18n.vi';

export type Lang = 'id' | 'en' | 'zh' | 'es' | 'pt' | 'ru' | 'vi';

/** All supported languages, in toggle order. */
export const LANGS: Lang[] = ['id', 'en', 'zh', 'es', 'pt', 'ru', 'vi'];

/** Native display name per language (used by the header language select). */
export const LANG_NAMES: Record<Lang, string> = {
  id: 'Indonesia',
  en: 'English',
  zh: '中文',
  es: 'Español',
  pt: 'Português',
  ru: 'Русский',
  vi: 'Tiếng Việt',
};

/** BCP 47 locale per language (number/date formatting). */
export const LOCALES: Record<Lang, string> = {
  id: 'id-ID',
  en: 'en-US',
  zh: 'zh-CN',
  es: 'es-ES',
  pt: 'pt-BR',
  ru: 'ru-RU',
  vi: 'vi-VN',
};

export const LANG_STORAGE_KEY = 'checkfirst-lang';

export function detectLang(): Lang {
  try {
    // globalThis, not window: this file is also imported by the offline
    // self-test, which runs under a Node tsconfig with no DOM lib.
    const storage = (globalThis as { localStorage?: Storage }).localStorage;
    const saved = storage?.getItem(LANG_STORAGE_KEY);
    if (saved != null && (LANGS as string[]).includes(saved)) return saved as Lang;
  } catch {
    // storage unavailable — fall back to English (the default language)
  }
  return 'en';
}

/** The next language in toggle order, wrapping around. */
export function nextLang(lang: Lang): Lang {
  const index = LANGS.indexOf(lang);
  return LANGS[(index + 1) % LANGS.length];
}

export interface Dict {
  // App shell
  appTagline: string;
  tabToken: string;
  tabLink: string;
  tabContent: string;
  tabLearn: string;
  tabExplore: string;
  footerVersion: string;
  footerSources: string;
  footerDisclaimer: string;
  footerAbout: string;
  aboutButton: string;
  langLabel: string;
  // Shared
  verdictSafe: string;
  verdictCaution: string;
  verdictHighRisk: string;
  commonRetry: string;
  commonClose: string;
  commonCopied: string;
  commonUnknown: string;
  commonYes: string;
  commonNo: string;
  demoLabel: string;
  recentTitle: string;
  recentClear: string;
  // Check Token — form
  tokenModeToken: string;
  tokenModeWallet: string;
  tokenTitle: string;
  tokenHint: string;
  tokenInputLabel: string;
  tokenPlaceholder: string;
  tokenClearBox: string;
  tokenCheckButton: string;
  tokenChecking: string;
  tokenTryBonk: string;
  tokenTryPyusd: string;
  tokenDemoButton: string;
  tokenCompareLabel: string;
  tokenComparePlaceholder: string;
  tokenCompareButton: string;
  tokenComparing: string;
  tokenCompareHint: string;
  tokenEmptyHint: string;
  tokenLoadingEvm: string;
  tokenLoadingSearch: string;
  tokenLoadingChain: string;
  tokenWatched: string;
  tokenSavedScore: (score: number) => string;
  tokenCapped: string;
  tokenCheckAgain: string;
  tokenWatch: string;
  tokenUnwatch: string;
  tokenSaveBaseline: (score: number) => string;
  tokenDownloadImage: string;
  tokenImageFailed: string;
  tokenChartTitle: string;
  tokenChartHint: string;
  tokenHowTitle: string;
  tokenHowIntro: string;
  tokenHowMintTitle: string;
  tokenHowMintBody: string;
  tokenHowFreezeTitle: string;
  tokenHowFreezeBody: string;
  tokenHowHoldersTitle: string;
  tokenHowHoldersBody: string;
  tokenHowLiquidityTitle: string;
  tokenHowLiquidityBody: string;
  tokenHowT22Title: string;
  tokenHowT22Body: string;
  tokenHowVerdicts: string;
  tokenPickerTitle: string;
  tokenEvmTitle: string;
  tokenPickerIntro: (query: string) => string;
  tokenPickerNote: string;
  tokenSavedTitle: (symbol: string, score: number) => string;
  tokenCompareTitle: string;
  tokenModeLabel: string;
  tokenEvmHint: string;
  tokenNameSearchHint: (query: string) => string;
  tokenEvmNoMarket: string;
  tokenSearchNone: (query: string) => string;
  tokenWatchFull: string;
  tokenPickerTotals: (liquidity: string, volume: string) => string;
  ageLabel: (kind: 'lessDay' | 'day' | 'days' | 'months' | 'year' | 'years', n: number) => string;
  tokenAgeUnknown: string;
  tokenEvmScope: string;
  // Check Token — result headings
  tokenScoreWhy: string;
  tokenBreakdownTitle: string;
  tokenHoldersTitle: string;
  tokenTopHolders: string;
  tokenLeftOut: string;
  tokenRugCheck: string;
  tokenEvmFacts: string;
  tokenCopySummary: string;
  tokenCopyLink: string;
  tokenMakeContent: string;
  tokenErrorGeneric: string;
  scoreAria: (score: number) => string;
  tokenPriceLabel: string;
  tokenEvmLiq: string;
  evmHoneypot: string;
  evmSellTax: string;
  evmBuyTax: string;
  evmTransferPausable: string;
  evmOpenSource: string;
  evmVolume24h: string;
  tokenContract: string;
  tokenChecked: string;
  tokenPoolLiquidity: string;
  tokenPairAge: string;
  tokenDays: (n: number) => string;
  tokenCompareNote: string;
  tokenScoreDropped: (oldScore: number, newScore: number) => string;
  tokenPartMint: string;
  tokenPartFreeze: string;
  tokenPartHolders: string;
  tokenPartLiquidity: string;
  tokenStatTop10: string;
  tokenUnavailable: string;
  tokenStatSellQuote: string;
  tokenStatT22: string;
  tokenT22YesFound: (found: string, penalty: number) => string;
  tokenT22YesClean: string;
  tokenT22No: string;
  tokenHolderAccount: string;
  tokenHolderShare: string;
  tokenLeftOutNone: string;
  tokenChipPool: string;
  tokenChipBurn: string;
  tokenChipExchange: string;
  tokenVaultWarning: (dex: string) => string;
  tokenExplaining: string;
  tokenExplanationTitle: string;
  tokenViewDex: string;
  tokenHoneypotYes: string;
  // Deeper checks
  deepLargestGroup: string;
  deepWallets: (n: number) => string;
  deepOneWallet: string;
  deepMintAuthority: string;
  deepFirstMinter: string;
  deepLiquidityLock: string;
  deepLpBurned: string;
  deepLpLocked: string;
  deepLargestLpHolder: string;
  deepLoading: string;
  deepHolderGroups: string;
  deepCreator: string;
  deepRetry: string;
  // Holder bar
  holderTop1: string;
  holderTop25: string;
  holderTop610: string;
  holderEveryone: string;
  holderAria: (parts: string) => string;
  // Sell test
  sellTestTitle: string;
  sellTestHintSellOnly: string;
  sellTestHintBuySell: string;
  sellTestBuy: (usd: string) => string;
  sellTestNoQuote: string;
  sellTestSell: (tokens: string, symbol: string) => string;
  sellTestRoundTrip: string;
  sellTestImpact: string;
  // Next steps
  nextStepsTitle: string;
  nextStepsHint: string;
  nextStepsHintBusy: string;
  // Transport-level failures (friendlyError): the advice differs per cause.
  errRateLimit: string;
  errTimeout: string;
  errNetwork: string;
  errServer: string;
  errSourceRateLimit: string;
  errSourceTimeout: string;
  errSourceServer: string;
  errSourceRejected: string;
  errSourceUnreachable: string;
  // Check Link
  linkTitle: string;
  linkHint: string;
  linkInputLabel: string;
  linkPlaceholder: string;
  linkCheckButton: string;
  linkChecking: string;
  linkDemoButton: string;
  linkTryFake: string;
  linkTrySafe: string;
  linkEmptyHint: string;
  linkTipStart: string;
  linkTipEnd: string;
  linkRiskScore: string;
  linkRiskAria: (score: number) => string;
  linkNoFlags: string;
  linkFindings: (n: number) => string;
  linkFlagDanger: string;
  linkFlagCaution: string;
  linkFlagNote: string;
  linkDrainerTitle: string;
  linkDrainerStep1a: string;
  linkDrainerStep1b: string;
  linkDrainerStep2a: string;
  linkDrainerStep2b: string;
  linkDrainerStep3a: string;
  linkDrainerStep3b: string;
  linkDoNow: string;
  linkDo1: string;
  linkDo2: string;
  linkDo3: string;
  linkFetching: string;
  linkLiveFetch: string;
  linkFetchLine: (status: number, redirects: number) => string;
  linkFinalDestination: string;
  linkFetchFailed: string;
  linkExplanation: string;
  linkExplaining: string;
  linkCheckedAt: (time: string) => string;
  linkCopySummary: string;
  linkCopyLink: string;
  linkCopied: string;
  linkLinkCopied: string;
  linkDownloadImage: string;
  linkImageFailed: string;
  linkMakeContent: string;
  linkErrorGeneric: string;
  // Make Content
  contentTitle: string;
  contentHint: string;
  contentSource: string;
  contentCreateFromCheck: string;
  contentWriteElse: string;
  contentManualHint: string;
  contentNoCheckHint: string;
  contentTopicLabel: string;
  contentTopicPlaceholder: string;
  contentTypeLabel: string;
  contentVerdictLabel: string;
  contentKindToken: string;
  contentKindLink: string;
  contentCreate: string;
  contentUseLastCheck: string;
  contentScriptTitle: string;
  contentWordCount: (n: number, inBand: boolean) => string;
  contentHashtags: string;
  contentCopyScript: string;
  contentCopyTags: string;
  contentCopyAll: string;
  contentCopied: string;
  // Learn
  learnTitle: string;
  learnIntro: string;
  learnDisclaimer: string;
  lessonHow: string;
  lessonExample: string;
  lessonUnknown: string;
  lessonRuleLabel: string;
  lessonCheckFirst: string;
  lessonDrainerTitle: string;
  lessonDrainerSteps: string[];
  lessonDrainerExample: string;
  lessonDrainerUnknown: string;
  lessonDrainerRule: string | undefined;
  lessonRugTitle: string;
  lessonRugSteps: string[];
  lessonRugExample: string;
  lessonRugUnknown: string;
  lessonRugRule: string | undefined;
  lessonPhishingTitle: string;
  lessonPhishingSteps: string[];
  lessonPhishingExample: string;
  lessonPhishingUnknown: string;
  lessonPhishingRule: string | undefined;
  lessonHoneypotTitle: string;
  lessonHoneypotSteps: string[];
  lessonHoneypotExample: string;
  lessonHoneypotUnknown: string;
  lessonHoneypotRule: string | undefined;
  // Learn quiz
  quizTitle: string;
  quizIntro: string;
  quizStart: string;
  quizProgress: (n: number, total: number) => string;
  quizNext: string;
  quizSeeScore: string;
  quizCorrect: string;
  quizWrong: string;
  quizWhyLabel: string;
  quizScore: (score: number, total: number) => string;
  quizScoreAll: string;
  quizScoreSome: string;
  quizScoreNone: string;
  quizRetry: string;
  quizDrainerQ: string;
  quizDrainerO0: string;
  quizDrainerO1: string;
  quizDrainerO2: string;
  quizDrainerO3: string;
  quizDrainerWhy: string;
  quizRugQ: string;
  quizRugO0: string;
  quizRugO1: string;
  quizRugO2: string;
  quizRugO3: string;
  quizRugWhy: string;
  quizPhishingQ: string;
  quizPhishingO0: string;
  quizPhishingO1: string;
  quizPhishingO2: string;
  quizPhishingO3: string;
  quizPhishingWhy: string;
  quizHoneypotQ: string;
  quizHoneypotO0: string;
  quizHoneypotO1: string;
  quizHoneypotO2: string;
  quizHoneypotO3: string;
  quizHoneypotWhy: string;
  // Explore
  exploreTitle: string;
  exploreIntro: string;
  exploreBoostedTitle: string;
  exploreBoostedNote: string;
  exploreNewestTitle: string;
  exploreNewestNote: string;
  exploreCheck: string;
  exploreRefresh: string;
  exploreLoading: string;
  exploreEmpty: string;
  exploreFailed: string;
  explorePrice: string;
  exploreMarketCap: string;
  exploreVolume: string;
  exploreLiquidity: string;
  exploreAge: string;
  exploreLeaderTitle: string;
  exploreLeaderNote: string;
  exploreSafest: string;
  exploreRiskiest: string;
  exploreLeaderEmpty: string;
  exploreScore: (score: number) => string;
  // Check Wallet
  walletTitle: string;
  walletHint: string;
  walletInputLabel: string;
  walletPlaceholder: string;
  walletChecking: string;
  walletCheckButton: string;
  walletDemoButton: string;
  walletEmptyHint: string;
  walletCheckingNote: string;
  walletStop: string;
  walletProgressHolding: (done: number, total: number, mint: string | null) => string;
  walletProgressReading: string;
  walletReadError: string;
  walletScored: (scored: number, total: number) => string;
  walletWeakest: (symbol: string, score: number) => string;
  walletPriced: (total: string) => string;
  walletPricedPartial: string;
  walletNoScore: string;
  walletPartial: string;
  walletTotalNote: string;
  walletHighRisk: string;
  walletNotScored: string;
  walletDrainTitle: string;
  walletDrainNoneSuffix: string;
  walletBadgeEmpty: string;
  walletBadgeApproval: string;
  walletBadgeClosable: string;
  walletBadgeUnverified: string;
  walletUnknownAmount: string;
  walletWholeBalance: string;
  walletRevokeApproval: string;
  walletRevokeUnverified: (n: number) => string;
  walletRevokeClosable: string;
  walletDrainDelegate: (symbols: string) => string;
  walletTokensHeld: string;
  walletDelegateRow: string;
  walletNotChecked: string;
  walletMoreHoldings: (n: number) => string;
  walletTapHolding: string;
  walletPartialNote: string;
  walletBasisValue: string;
  walletBasisMean: string;
  walletScoreNote: string;
  walletCheckAgain: string;
  walletCopySummary: string;
  // About sheet
  aboutTitle: string;
  aboutClose: string;
  aboutGotIt: string;
}


export const STRINGS: Record<Lang, Dict> = {
  id,
  en: {
    appTagline:
      'Check a token, check a link, explore what is new, make the content — and learn the four traps. Check first, trust later.',
    tabToken: 'Check Token',
    tabLink: 'Check Link',
    tabContent: 'Make Content',
    tabLearn: 'Learn',
    tabExplore: 'Explore',
    footerVersion: 'CheckFirst v1 — SLAY HACKS 2026',
    footerSources:
      'On-chain data via Cloudflare Worker proxy + DexScreener + RugCheck + Jupiter.',
    footerDisclaimer:
      'The link check is a heuristic, not a security vendor verdict. Not financial advice.',
    footerAbout: 'What this app does and does not prove',
    aboutButton: 'About',
    langLabel: 'Language',
    verdictSafe: 'Safe',
    verdictCaution: 'Caution',
    verdictHighRisk: 'High Risk',
    commonRetry: 'Retry',
    commonClose: 'Close',
    commonCopied: 'Copied',
    commonUnknown: 'Unknown',
    commonYes: 'Yes',
    commonNo: 'No',
    demoLabel: 'Demo data — not a live check',
    recentTitle: 'Recent checks',
    recentClear: 'Clear',
    tokenModeToken: 'Check a token',
    tokenModeWallet: 'Check a wallet',
    tokenTitle: 'Check a Token',
    tokenHint:
      'Paste a token name, a ticker, a Solana mint, or an EVM contract (0x…) — try BONK. A name is looked up on DexScreener; an EVM token gets a quick honeypot, tax and liquidity check. No fake scores.',
    tokenInputLabel: 'Token name, symbol, or contract address',
    tokenPlaceholder: 'Token name, symbol, or address — try BONK',
    tokenClearBox: 'Clear the box',
    tokenCheckButton: 'Check Token',
    tokenChecking: 'Checking…',
    tokenTryBonk: 'Try: BONK',
    tokenTryPyusd: 'Try: PYUSD',
    tokenDemoButton: 'Demo: an example result',
    tokenCompareLabel: 'Compare with (optional)',
    tokenComparePlaceholder: 'A second mint address',
    tokenCompareButton: 'Compare two tokens',
    tokenComparing: 'Comparing…',
    tokenCompareHint: 'Fill in both mint addresses to compare them.',
    tokenEmptyHint: 'Paste a mint address or a token link first.',
    tokenLoadingEvm:
      'Running the EVM quick check… (honeypot, buy/sell tax, liquidity)',
    tokenLoadingSearch: 'Searching DexScreener for that token name…',
    tokenLoadingChain: 'Fetching on-chain data… (mint, holders, liquidity, market)',
    tokenWatched: 'Watched',
    tokenSavedScore: (score) => `saved ${score}`,
  tokenCapped: 'Capped at 79 — holders unverified',
  tokenCheckAgain: 'Check it again',
  tokenWatch: 'Watch this token',
  tokenUnwatch: 'Stop watching',
  tokenSaveBaseline: (score) => `Save the new score (${score}) as the baseline`,
  tokenDownloadImage: 'Download share image',
  tokenImageFailed: 'This browser could not draw the image. A screenshot still works.',
  tokenChartTitle: 'Price chart',
  tokenChartHint: 'Open to load the live DexScreener chart for this pair. It is a third-party embed from dexscreener.com.',
  tokenHowTitle: 'How the score works',
  tokenHowIntro: '100 points, computed in your browser from live on-chain data. No fake scores: if a fetch fails you see an error, never an invented number.',
  tokenHowMintTitle: 'Mint authority revoked — 20.',
  tokenHowMintBody: 'The developer can no longer print new tokens.',
  tokenHowFreezeTitle: 'Freeze authority revoked — 20.',
  tokenHowFreezeBody: 'Holder balances cannot be frozen.',
  tokenHowHoldersTitle: 'Holder concentration — up to 30.',
  tokenHowHoldersBody: 'Top-10 wallets under 20% of supply scores 30; 70% or more scores 0. Pool vaults, burned tokens and exchange wallets are not counted.',
  tokenHowLiquidityTitle: 'Liquidity & market — up to 30.',
  tokenHowLiquidityBody: 'Pool liquidity (15), pair age (8) and 24h volume (7).',
  tokenHowT22Title: 'Token-2022 penalty — up to −35.',
  tokenHowT22Body: 'Permanent Delegate, Transfer Fee and Transfer Hook extensions.',
  tokenHowVerdicts: 'Safe is 80 and up, Caution 50–79, High Risk below 50. If holder data cannot be read, holders score a neutral 15/30 and the total is capped at 79, so a token is never labelled Safe while its distribution is unverified.',
    tokenPickerTitle: 'Which token?',
    tokenEvmTitle: 'EVM quick check',
    tokenPickerIntro: (query) => `“${query}” matches more than one token. Tap the one you mean — nothing is checked until you pick.`,
    tokenPickerNote: 'These are the matches DexScreener returned, ranked by trading volume and age: a copycat with a big pool number cannot jump ahead. If the token you mean is not here, paste its contract address.',
    tokenSavedTitle: (symbol, score) => `Check ${symbol} again — saved score ${score}`,
    tokenCompareTitle: 'Compare',
    tokenModeLabel: 'What to check',
    tokenEvmHint: 'EVM address — a quick honeypot and liquidity check on Ethereum, BSC, Base or Arbitrum.',
    tokenNameSearchHint: (query) => `Name search: Check looks for “${query}” on DexScreener, across chains.`,
    tokenEvmNoMarket: 'DexScreener has no market for this address on any chain yet, so there is nothing to check. A brand-new token may not be trading, or the address may belong to a different chain than the pool you mean.',
    tokenSearchNone: (query) => `No token found named “${query}” on any chain — try the contract address instead.`,
    tokenWatchFull: 'The watchlist holds ten tokens, so the oldest one was dropped.',
    tokenPickerTotals: (liquidity, volume) => `${liquidity} total liq · ${volume} total 24h`,
    ageLabel: (kind, n) =>
      kind === 'lessDay'
        ? 'less than a day old'
        : kind === 'day'
          ? '1 day old'
          : kind === 'days'
            ? `${n} days old`
            : kind === 'months'
              ? `${n} months old`
              : kind === 'year'
                ? '1 year old'
                : `${n} years old`,
    tokenAgeUnknown: 'age unknown',
    tokenEvmScope: 'EVM quick check — honeypot, buy/sell tax and liquidity only. The full Solana-style checks (mint and freeze authority, holder distribution) do not apply to this chain.',
    tokenScoreWhy: 'Why this score',
    tokenBreakdownTitle: 'Score breakdown',
    tokenHoldersTitle: 'Holder distribution',
    tokenTopHolders: 'Top 5 holders',
    tokenLeftOut: 'Left out of the count',
    tokenRugCheck: 'RugCheck',
    tokenEvmFacts: 'Quick-check facts',
    tokenCopySummary: 'Copy summary',
    tokenCopyLink: 'Copy link',
    tokenMakeContent: 'Make Content →',
    tokenErrorGeneric: 'Check failed. Please try again.',
    scoreAria: (score) => `Score ${score} out of 100`,
    tokenPriceLabel: 'Price',
    tokenEvmLiq: 'Liq',
    evmHoneypot: 'Honeypot',
    evmSellTax: 'Sell tax',
    evmBuyTax: 'Buy tax',
    evmTransferPausable: 'Transfers pausable',
    evmOpenSource: 'Open source',
    evmVolume24h: '24h volume',
    tokenContract: 'Contract',
    tokenChecked: 'Checked',
    tokenPoolLiquidity: 'Pool liquidity',
    tokenPairAge: 'Pair age',
    tokenDays: (n) => `${n} days`,
    tokenCompareNote: 'A highlighted value is the better one where that is unambiguous — a higher score, or a lower top-10 share.',
    tokenScoreDropped: (oldScore, newScore) => `Score dropped ${oldScore} → ${newScore}`,
    tokenPartMint: 'Mint authority',
    tokenPartFreeze: 'Freeze authority',
    tokenPartHolders: 'Holder concentration',
    tokenPartLiquidity: 'Liquidity & market',
    tokenStatTop10: 'Top-10 holders',
    tokenUnavailable: 'UNAVAILABLE',
    tokenStatSellQuote: 'Sell quote',
    tokenStatT22: 'Token-2022',
    tokenT22YesFound: (found, penalty) => `Yes — ${found} (−${penalty} points)`,
    tokenT22YesClean: 'Yes — no risky extension',
    tokenT22No: 'No (standard SPL)',
    tokenHolderAccount: 'Token account',
    tokenHolderShare: 'Share',
    tokenLeftOutNone: 'No pool vault, burned supply or exchange wallet was among the largest accounts this time.',
    tokenChipPool: 'Pool vault',
    tokenChipBurn: 'Burned supply',
    tokenChipExchange: 'Exchange wallet',
    tokenVaultWarning: (dex) => `Pool vault not derived for ${dex} yet — the top-10 count can still include the pool's own vault, so concentration may look higher than it is.`,
    tokenExplaining: 'Writing the explanation…',
    tokenExplanationTitle: 'Explanation',
    tokenViewDex: 'View on DexScreener',
    tokenHoneypotYes: 'Yes — cannot sell',
    // Deeper checks
    deepLargestGroup: 'Largest group',
    deepWallets: (n) => `${n} wallets`,
    deepOneWallet: '1 wallet',
    deepMintAuthority: 'mint authority',
    deepFirstMinter: 'first minter',
    deepLiquidityLock: 'Liquidity lock',
    deepLpBurned: 'LP burned',
    deepLpLocked: 'LP locked (locker)',
    deepLargestLpHolder: 'Largest LP holder',
    deepLoading: 'Running the deeper checks… (holder groups, creator, LP lock)',
    deepHolderGroups: 'Holder groups',
    deepCreator: 'Creator',
    deepRetry: 'Retry the deeper checks',
    // Holder bar
    holderTop1: 'Top 1',
    holderTop25: 'Top 2–5',
    holderTop610: 'Top 6–10',
    holderEveryone: 'Everyone else',
    holderAria: (parts) => `Distribution of supply: ${parts}`,
    // Sell test
    sellTestTitle: 'Sell test',
    sellTestHintSellOnly: 'Read-only quotes only: no buy quote came back, so just the sell side was tested. Nothing is signed, nothing is traded.',
    sellTestHintBuySell: 'Two read-only quotes: a small buy, then selling exactly what that buy would return. Nothing is signed, nothing is traded.',
    sellTestBuy: (usd) => `Buy ${usd}`,
    sellTestNoQuote: 'no quote',
    sellTestSell: (tokens, symbol) => `Sell ${tokens} ${symbol}`,
    sellTestRoundTrip: 'Round trip cost',
    sellTestImpact: 'Sell price impact',
    // Next steps
    nextStepsTitle: 'What to check next',
    nextStepsHint: 'Checks to make, not advice to take.',
    nextStepsHintBusy: 'The deeper checks are still running, so this list may grow.',
    errRateLimit:
      'The RPC is busy right now (rate limit). Wait a few seconds, then press Retry — nothing is wrong with your input.',
    errTimeout:
      'The RPC took too long to answer. Your connection may be slow — press Retry.',
    errNetwork:
      'Could not reach the RPC at all. Check your connection or a blocker, then press Retry.',
    errServer: 'The RPC returned a server error. Press Retry in a moment.',
    errSourceRateLimit:
      'The data source is rate-limiting requests right now. Wait a few seconds and try again.',
    errSourceTimeout:
      'The on-chain data source took too long to answer. Check your connection and try again.',
    errSourceServer: 'The data source returned a server error. Try again in a moment.',
    errSourceRejected: 'The data source rejected the request. Wait a moment and try again.',
    errSourceUnreachable:
      'Could not reach the data source. Check your connection and try again.',
    linkTitle: 'Check Link',
    linkHint:
      'Paste any link before you click it. The address pattern is checked here — lookalike domains, shorteners, IPs, fake brand words — then the Worker fetches it for its redirects, final domain and HTTP status. Not a security vendor verdict.',
    linkInputLabel: 'Link',
    linkPlaceholder: 'Example: https://airdrop-solana-free.xyz/claim',
    linkCheckButton: 'Check Link',
    linkChecking: 'Checking…',
    linkDemoButton: 'Demo: an example link',
    linkTryFake: 'Try: fake airdrop',
    linkTrySafe: 'Try: solana.com',
    linkEmptyHint: 'Paste a link first.',
    linkTipStart:
      'Tip: if the link came from a chat or DM, also paste the display text shown with it — e.g. ',
    linkTipEnd:
      ' — so a mismatch between the text and the real destination gets caught.',
    linkRiskScore: 'Heuristic risk score',
    linkRiskAria: (score) => `Risk score ${score} out of 100`,
    linkNoFlags:
      'No suspicious traits found in this address. Stay careful: only the address and its redirects were looked at — the page itself was never rendered.',
    linkFindings: (n) => `Findings (${n})`,
    linkFlagDanger: 'Danger',
    linkFlagCaution: 'Caution',
    linkFlagNote: 'Note',
    linkDrainerTitle: 'How a drainer empties a wallet',
    linkDrainerStep1a: 'It gets you to connect',
    linkDrainerStep1b:
      'The page looks like a wallet, an airdrop or a "verify" step, and asks you to connect yours to continue.',
    linkDrainerStep2a: 'It asks you to sign one approval',
    linkDrainerStep2b:
      'That single signature is permission to move your tokens. After it, nothing else is required from you.',
    linkDrainerStep3a: 'It takes the balance later',
    linkDrainerStep3b:
      'Often days later, when the wallet looks quiet. SOL, tokens and NFTs can go in one transaction, and nobody can reverse it.',
    linkDoNow: 'What to do now',
    linkDo1:
      'Do not open this link. If you need the site, type its real address yourself.',
    linkDo2:
      'Never type a recovery phrase anywhere — no app, wallet or support agent ever needs it.',
    linkDo3:
      'If you already connected: revoke that site in your wallet app’s connected-apps list, then move your funds to a new wallet.',
    linkFetching: 'Checking the live page…',
    linkLiveFetch: 'Live fetch',
    linkFetchLine: (status, redirects) =>
      `HTTP ${status} · ${redirects === 0 ? 'no redirects' : `${redirects} redirect${redirects === 1 ? '' : 's'}`}`,
    linkFinalDestination: 'Final destination:',
    linkFetchFailed:
      'Live fetch unavailable — this verdict comes from the address pattern only.',
    linkExplanation: 'Explanation',
    linkExplaining: 'Writing the explanation…',
    linkCheckedAt: (time) =>
      `Checked ${time} · the page is fetched server-side for its redirects and status, never in your browser.`,
    linkCopySummary: 'Copy summary',
    linkCopyLink: 'Copy share link',
    linkCopied: 'Copied',
    linkLinkCopied: 'Link copied',
    linkDownloadImage: 'Download share image',
    linkImageFailed: 'This browser could not draw the image. A screenshot still works.',
    linkMakeContent: 'Make Content →',
    linkErrorGeneric: 'Check failed. Please try again.',
    contentTitle: 'Make Content',
    contentHint:
      'One tap turns the check above into a Shorts script — hook in the first sentence, 80–95 words, ending that loops back to the hook — plus hashtags that fit the context.',
    contentSource: 'Source material:',
    contentCreateFromCheck: 'Create Script from Check Result',
    contentWriteElse: 'Write about something else',
    contentManualHint: 'Manual mode — write a script about any topic.',
    contentNoCheckHint:
      'No check result yet — fill in manually below, or check a token/link first.',
    contentTopicLabel: 'Topic',
    contentTopicPlaceholder: 'Example: BONK, or a fake airdrop scam link',
    contentTypeLabel: 'Type',
    contentVerdictLabel: 'Verdict',
    contentKindToken: 'Token',
    contentKindLink: 'Link',
    contentCreate: 'Create Script',
    contentUseLastCheck: 'Use the last check instead',
    contentScriptTitle: 'Shorts Script',
    contentWordCount: (n, inBand) =>
      `${n} words${inBand ? ' — in range (80–95)' : ' — outside 80–95'}`,
    contentHashtags: 'Hashtags',
    contentCopyScript: 'Copy Script',
    contentCopyTags: 'Copy Hashtags',
    contentCopyAll: 'Copy All',
    contentCopied: 'Copied.',
    learnTitle: 'Learn the four traps',
    learnIntro:
      'Four ways people lose crypto, in plain words. Each one is a real pattern — once you have seen it, the next message that uses it is much easier to spot. Read one card, then use the check it links to on something you actually received.',
    learnDisclaimer:
      'This is a lesson, not advice to buy or sell anything, and it is not financial advice.',
    lessonHow: 'How the trap works',
    lessonExample: 'An example',
    lessonUnknown: 'Something most people don’t know',
    lessonRuleLabel: 'One line to remember:',
    lessonCheckFirst: 'Check first',
    lessonDrainerTitle: 'One signature can empty your wallet',
    lessonDrainerSteps: [
      'A post or a message promises a free mint or an airdrop. It looks like a friend or a project you have heard of.',
      'The link opens a site that copies the real project: the same logo, the same wording, a slightly different address.',
      'It asks you to connect your wallet, then to sign. A "signature" here is not just a login: it can approve another address to move your tokens.',
      'Nothing happens at first. Hours or days later your tokens and NFTs are moved away, without asking you again.',
    ],
    lessonDrainerExample:
      'A "free mint" link in a chat. You connect and sign what looks like a login. A week later the tokens in that wallet are gone, and the site no longer exists.',
    lessonDrainerUnknown:
      'The approval you signed does not expire on its own. It stays active until you revoke it, and the thief often waits days or weeks — until you have stopped watching — before moving anything. Revoke the approvals you no longer use.',
    lessonDrainerRule: 'A real project never asks for your seed phrase.',
    lessonRugTitle: 'The rug pull: when the liquidity disappears',
    lessonRugSteps: [
      'A new token gets a trading pool, so anyone can buy it. The pool is the money that buyers and sellers trade against.',
      'The creator keeps most of the supply, or keeps the keys that control the pool.',
      'The creator removes the pool, or prints a huge amount of new tokens and sells them.',
      'The price falls to almost nothing, and nobody can sell for anything.',
    ],
    lessonRugExample:
      'A new token pumps on a social post. Many people buy. The pool is emptied in one transaction, the price falls to almost zero, and everyone still holding is stuck.',
    lessonRugUnknown:
      'Locked liquidity does not stop a rug pull. If the creator kept the power to mint (to create new tokens), they can print more and sell them even while the pool is locked. A lock that unlocks tomorrow is also not a lock.',
    lessonRugRule: undefined,
    lessonPhishingTitle: 'The fake airdrop link',
    lessonPhishingSteps: [
      'A post or an account copies a real project and announces free tokens.',
      'The link goes to a lookalike site: a different ending on the address, a hyphen added, or an extra word in front.',
      'It asks you to connect and sign, or to type your seed phrase — the secret words that restore a wallet.',
      'Typing those words hands over the whole wallet, and connecting your wallet is enough for the signature trick in lesson one.',
    ],
    lessonPhishingExample:
      'A message claims you won tokens. The link looks almost like the real site. It asks for a "recovery phrase" to release the prize.',
    lessonPhishingUnknown:
      'Connecting your wallet is not the step that steals money — the signature is. A signing request can look like a simple login, but it can be a transfer approval in disguise. If you cannot explain in one sentence what you are signing, do not sign it. And no real airdrop ever asks for your seed phrase — a site that asks for it is not giving you tokens, it is taking your wallet.',
    lessonPhishingRule: 'No real airdrop ever asks for a seed phrase.',
    lessonHoneypotTitle: 'The honeypot: you can buy, but you cannot sell',
    lessonHoneypotSteps: [
      'The token contract blocks selling, or takes almost all of the money when you sell.',
      'The price chart only goes up, because nobody can sell.',
      'Buyers are stuck holding a token they cannot sell for anything.',
    ],
    lessonHoneypotExample:
      'A token whose chart never falls. Buyers are excited until they try to sell, and the sale returns almost nothing.',
    lessonHoneypotUnknown:
      'A honeypot chart looks perfect — always green — because nobody can sell. A token whose price never falls, and where no one seems to be selling, is a warning sign, not a winner. Some honeypots even let only the creator’s own wallets sell.',
    lessonHoneypotRule: undefined,
    quizTitle: 'Test yourself',
    quizIntro:
      'Four quick questions — one per lesson. A wrong answer is fine: the lesson’s one line shows up right away.',
    quizStart: 'Start the quiz',
    quizProgress: (n, total) => `Question ${n} of ${total}`,
    quizNext: 'Next question',
    quizSeeScore: 'See my score',
    quizCorrect: 'Correct',
    quizWrong: 'Not quite — the right answer is:',
    quizWhyLabel: 'Why:',
    quizScore: (score, total) => `You scored ${score} out of ${total}`,
    quizScoreAll: 'Perfect — you spotted all four traps.',
    quizScoreSome: 'Good start — re-read the lesson behind any question you missed.',
    quizScoreNone:
      'No correct answers yet — the four lessons above are short, and worth the read.',
    quizRetry: 'Try again',
    quizDrainerQ: 'What does a real project never ask for?',
    quizDrainerO0: 'your seed phrase',
    quizDrainerO1: 'your wallet address',
    quizDrainerO2: 'your username',
    quizDrainerO3: 'your email',
    quizDrainerWhy: 'A real project never asks for your seed phrase.',
    quizRugQ: 'What can a creator still do even when the liquidity is locked?',
    quizRugO0: 'close the trading pool',
    quizRugO1: 'burn the whole supply',
    quizRugO2: 'print more and sell them',
    quizRugO3: 'change the token name',
    quizRugWhy: 'Locked liquidity does not stop a rug pull.',
    quizPhishingQ: 'What is the step that actually steals the money in a fake airdrop?',
    quizPhishingO0: 'connecting your wallet',
    quizPhishingO1: 'opening the link',
    quizPhishingO2: 'reading the post',
    quizPhishingO3: 'the signature',
    quizPhishingWhy: 'No real airdrop ever asks for a seed phrase.',
    quizHoneypotQ: 'Why is a honeypot chart always green?',
    quizHoneypotO0: 'the chart is fake',
    quizHoneypotO1: 'nobody can sell',
    quizHoneypotO2: 'the price is locked',
    quizHoneypotO3: 'everyone keeps buying',
    quizHoneypotWhy: 'A honeypot chart looks perfect — always green — because nobody can sell.',
    exploreTitle: 'Explore',
    exploreIntro:
      'New and boosted tokens on Solana, straight from DexScreener. Nothing here is a safety verdict — tap Check on any token to run the real check.',
    exploreBoostedTitle: 'Most boosted on Solana',
    exploreBoostedNote:
      'These tokens paid DexScreener for a boost — a paid spotlight, not an organic trend. A boost is not a safety signal.',
    exploreNewestTitle: 'New on Solana',
    exploreNewestNote:
      'The newest token profiles on DexScreener. New does not mean safe — most new tokens are unproven.',
    exploreCheck: 'Check',
    exploreRefresh: 'Refresh',
    exploreLoading: 'Loading the feed…',
    exploreEmpty: 'No Solana tokens with trading pairs in this feed right now.',
    exploreFailed: 'Could not load this feed. Check your connection and try again.',
    explorePrice: 'Price',
    exploreMarketCap: 'Market cap',
    exploreVolume: 'Volume 24h',
    exploreLiquidity: 'Liquidity',
    exploreAge: 'Age',
    exploreLeaderTitle: 'From your own checks',
    exploreLeaderNote: 'Only tokens you checked yourself — never demo data.',
    exploreSafest: 'Safest you checked',
    exploreRiskiest: 'Riskiest you checked',
    exploreLeaderEmpty: 'Check a token first — your safest and riskiest checks will show up here.',
    exploreScore: (score) => `Score ${score}`,
    // Check Wallet
    walletTitle: 'Check a Wallet',
    walletHint: 'Paste a Solana wallet address. Every token it holds is listed, the largest five are scored with the same token check, approvals that could drain it are flagged, and the wallet gets one overall verdict.',
    walletInputLabel: 'Wallet address',
    walletPlaceholder: 'Example: 5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9',
    walletChecking: 'Checking…',
    walletCheckButton: 'Check Wallet',
    walletDemoButton: 'Demo: an example wallet',
    walletEmptyHint: 'Paste a wallet address first.',
    walletCheckingNote: 'The largest five tokens are checked one at a time. The first check of a wallet usually takes 10–40 seconds; a repeat within two minutes is faster.',
    walletStop: 'Stop checking',
    walletProgressHolding: (done, total, mint) => `Checking the largest holding ${done} of ${total}${mint != null ? ` · ${mint}` : ''}`,
    walletProgressReading: 'Reading the wallet',
    walletReadError: 'The wallet could not be read. Check the address and try again.',
    walletScored: (scored, total) => `${scored} of ${total} tokens scored`,
    walletWeakest: (symbol, score) => `Weakest holding: ${symbol} at ${score}/100.`,
    walletPriced: (total) => `≈ ${total} priced`,
    walletPricedPartial: ' on some holdings',
    walletNoScore: 'No token could be scored',
    walletPartial: 'Partial check — only the tokens read are scored',
    walletTotalNote: 'That total covers only the holdings with a known price — the verdict itself is the plain average of the scored tokens instead.',
    walletHighRisk: 'High risk',
    walletNotScored: 'Not scored',
    walletDrainTitle: 'Can someone else move these tokens?',
    walletDrainNoneSuffix: ' A drainer needs a signature from you first.',
    walletBadgeEmpty: 'An approval can empty it',
    walletBadgeApproval: 'Approval active',
    walletBadgeClosable: 'Another address can close an account',
    walletBadgeUnverified: 'Approvals unverified',
    walletUnknownAmount: 'unknown amount',
    walletWholeBalance: 'whole balance',
    walletRevokeApproval: 'An approval is how a drainer moves funds without asking you again. Open your wallet app’s connected-apps or approvals list and revoke anything you do not recognise — then move what is left to a new wallet.',
    walletRevokeUnverified: (n) => `Approvals could not be read on ${n} token account${n === 1 ? '' : 's'}, so this is unverified, not safe. Open your wallet app’s connected-apps or approvals list and check it yourself.`,
    walletRevokeClosable: 'No approval was found on the token accounts that were read, so the only risk here is the closable account above — open your wallet app and check it yourself.',
    walletDrainDelegate: (symbols) => `Token-2022 Permanent Delegate on ${symbols}: a third party can move or burn this balance without any signature from you.`,
    walletTokensHeld: 'Tokens held',
    walletDelegateRow: 'Permanent Delegate',
    walletNotChecked: 'not checked',
    walletMoreHoldings: (n) => `${n} smaller holding${n === 1 ? ' is' : 's are'} not listed — every token above is listed by what it is worth, so these are the smallest ones.`,
    walletTapHolding: 'Tap a holding to run the full token check on it.',
    walletPartialNote: 'This verdict covers only the tokens read so far: a stopped check is not the whole wallet.',
    walletBasisValue: 'The overall verdict is weighted by what each holding is worth.',
    walletBasisMean: 'The overall verdict is the plain average of the scored tokens, because prices were not available.',
    walletScoreNote: 'Each row uses the same score model as Check Token. To keep this quick, a row is scored without the sell test and RugCheck — open the token for those.',
    walletCheckAgain: 'Check live again',
    walletCopySummary: 'Copy summary',
    aboutTitle: 'About CheckFirst',
    aboutClose: 'Close',
    aboutGotIt: 'Got it',
  },
  zh,
  es,
  pt,
  ru,
  vi,
};
