// Client-side link heuristics for CheckFirst (original code).
//
// This is a HEURISTIC check — it looks at patterns in the address
// itself (suspicious TLD, punycode, shortener, IP host, lookalike
// characters, brand-impersonation keywords) and at the shape of the
// funnel a wallet drainer needs (connect / approve / "verify" /
// recovery phrase / an address already filled in). It is NOT a verdict
// from a security vendor and cannot see what the page behind the link
// does.

import { isBase58Pubkey } from './mintinput';

export interface LinkFlag {
  level: 'high' | 'medium' | 'low';
  label: string;
  detail: string;
}

export interface LinkCheck {
  url: string;
  host: string;
  verdict: 'Safe' | 'Caution' | 'High Risk';
  riskScore: number;
  flags: LinkFlag[];
  /** True when the link shows a wallet-drainer pattern: it wants a connect,
   *  an approval, a recovery phrase, or arrives with an address filled in. */
  drainRisk: boolean;
  checkedAt: string;
}

const SHORTENERS = new Set([
  'bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'is.gd', 'cutt.ly',
  'shorturl.at', 'rebrand.ly', 'shope.ee', 's.id', 'ow.ly', 'buff.ly',
  'adf.ly', 'bit.do', 'mcaf.ee', 'tiny.cc', 'rb.gy', 'cli.re',
]);

const SUSPICIOUS_TLDS = new Set([
  'xyz', 'top', 'click', 'link', 'zip', 'mov', 'tk', 'ml', 'ga', 'cf',
  'gq', 'su', 'buzz', 'work', 'cam', 'bar', 'party', 'trade', 'review',
  'country', 'kim', 'cricket', 'science', 'men', 'loan', 'racing',
]);

// Domains that impersonate a real product when the word appears on a
// domain that is not that product's own.
const BRAND_WORDS = [
  'metamask', 'phantom', 'trustwallet', 'solflare', 'backpack', 'solana',
  'binance', 'coinbase', 'ledger', 'trezor', 'uniswap',
];

// Lure words. These are not brands, so a domain may legitimately contain
// one (freecodecamp.org is not "free"), but in crypto they are the words
// a scam uses to pull people in — so they score lower than a brand, and
// they are labelled for what they are instead of "impersonation".
const LURE_WORDS = [
  'airdrop', 'giveaway', 'claim', 'bonus', 'reward', 'verify', 'wallet',
  'seed', 'mnemonic', 'free', 'pump', 'gift', 'prize',
];

// A wallet drainer has to get you to do one of these before it can take
// anything: connect, approve, "verify", or hand over a recovery phrase. The
// words are the funnel, not proof on their own.
const DRAIN_INTENT_WORDS = new Set([
  'connect', 'connectwallet', 'approve', 'approval', 'claim', 'verify',
  'validate',
]);

// Generic funnel words: on their own they also describe ordinary pages
// (a /rewards page, a /sync help article), so they only count when a
// wallet word is in the same route — /sync-wallet, /restore-wallet.
const DRAIN_WEAK_WORDS = new Set([
  'sync', 'restore', 'unlock', 'eligibility', 'migrate',
  'migration', 'rewards', 'reward',
]);

// Free hosting that drainer kits are often served from. Not proof of anything
// by itself, so it is only ever a note.
const FREE_HOSTING = [
  'vercel.app', 'pages.dev', 'web.app', 'firebaseapp.com', 'netlify.app',
  'workers.dev', 'glitch.me', 'repl.co', 'surge.sh', 'weebly.com',
];

// Query keys a drainer uses to arrive with a wallet address already in it.
const WALLET_QUERY_KEYS = new Set([
  'wallet', 'address', 'account', 'to', 'pubkey', 'recipient', 'receiver', 'sol',
]);

const OFFICIAL_DOMAINS = new Set([
  'metamask.io', 'phantom.app', 'solana.com', 'binance.com', 'coinbase.com',
  'trustwallet.com', 'ledger.com', 'trezor.io', 'uniswap.org', 'pump.fun',
  'youtube.com', 'google.com', 'facebook.com', 'instagram.com', 'x.com',
  'twitter.com', 'github.com', 'dexscreener.com', 'birdeye.so', 'solscan.io',
]);

/** Wording that only a wallet-stealing message needs. Scanned in the prose
 *  that came with a link, never in the address itself — a real site does not
 *  ask for a seed phrase, and it does not rush you. */
const LURE_PHRASES = [
  'seed phrase',
  'secret phrase',
  'recovery phrase',
  'private key',
  'connect your wallet',
  'validate your wallet',
  'verify your wallet',
  'sync your wallet',
  'restore your wallet',
  'unlock your wallet',
  'claim before',
  'last chance',
  'double your',
];

/** The labels of a host, so a word only matches where it stands on its
 *  own: "freecodecamp.org" is one label, not "free" + "code" + "camp". */
function hostLabels(host: string): string[] {
  return host.replace(/^www\./, '').split(/[.\-]+/).filter((l) => l !== '');
}

/** The first word of `words` that the host really contains. A long word
 *  may sit inside a squashed label ("solanaphantom.xyz"); a short one
 *  may not ("free" inside "freecodecamp"). */
function findWord(host: string, words: string[]): string | null {
  for (const label of hostLabels(host)) {
    for (const word of words) {
      if (label === word || (word.length >= 6 && label.includes(word))) return word;
    }
  }
  return null;
}

function isIpHost(host: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || /^\[?[0-9a-fA-F:]+\]?$/.test(host) && host.includes(':');
}

/** Parse a pasted link. Accepts "https://..." or a markdown-style
 *  [display text](url) / "display text — url" paste, so a mismatch
 *  between displayed text and the real href can be flagged. */
export function parsePastedLink(raw: string): { url: string; displayText: string | null } {
  const s = raw.trim();
  const md = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/.exec(s);
  if (md) return { url: md[2], displayText: md[1] };
  const urlMatch = /(https?:\/\/[^\s]+)/.exec(s);
  if (urlMatch) {
    const before = s.slice(0, urlMatch.index).trim().replace(/[-–—:]+$/, '').trim();
    return { url: urlMatch[1], displayText: before !== '' ? before : null };
  }
  return { url: s, displayText: null };
}

export function checkLink(raw: string): LinkCheck {
  const { url: pastedUrl, displayText } = parsePastedLink(raw);
  const withScheme = /^https?:\/\//i.test(pastedUrl) ? pastedUrl : `https://${pastedUrl}`;
  let u: URL;
  try {
    u = new URL(withScheme);
  } catch {
    throw new Error('Invalid link. Paste the full address, for example: https://example.com/page');
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new Error('Only http/https links can be checked.');
  }

  const host = u.hostname.toLowerCase();
  const flags: LinkFlag[] = [];
  let risk = 0;
  const add = (level: LinkFlag['level'], label: string, detail: string, points: number) => {
    flags.push({ level, label, detail });
    risk += points;
  };

  // Punycode / non-ASCII (homoglyph lookalikes like "paypaI.com").
  if (host.includes('xn--') || /[^\x00-\x7F]/.test(host)) {
    add('high', 'Odd characters in the domain', 'The domain uses punycode or non-ASCII characters — a classic sign of a lookalike domain built to pass for a real site.', 40);
  }
  // IP literal as host.
  if (isIpHost(host)) {
    add('high', 'Host is an IP address', 'The link goes straight to an IP address instead of a domain name — real sites almost never do that.', 35);
  }
  // '@' trick: https://real-site.com@scammer.com
  if (u.username !== '') {
    add('high', 'An "@" in the address', 'Browsers ignore everything before the "@" — you are actually sent to the domain after it.', 35);
  }
  // URL shortener hides the real destination.
  if (SHORTENERS.has(host) || SHORTENERS.has(host.replace(/^www\./, ''))) {
    add('medium', 'Shortened link', 'The real destination is hidden behind a shortener — it cannot be judged before it is opened.', 20);
  }
  // Suspicious TLD.
  const tld = host.split('.').pop() ?? '';
  if (SUSPICIOUS_TLDS.has(tld)) {
    add('medium', 'Suspicious domain extension', `The domain ends in .${tld} — this extension is often used by scam sites because it is cheap and easy to get.`, 15);
  }
  // Excessive subdomains: a.b.c.d.example.com
  const parts = host.split('.');
  if (parts.length >= 5) {
    add('medium', 'Stacked subdomains', 'The address has too many subdomains — often used to disguise the real domain.', 15);
  }
  // Brand or lure word on a domain that is not the brand's own.
  const official =
    OFFICIAL_DOMAINS.has(host) ||
    [...OFFICIAL_DOMAINS].some((d) => host.endsWith(`.${d}`));
  const brandHit = findWord(host, BRAND_WORDS);
  const lureHit = brandHit == null ? findWord(host, LURE_WORDS) : null;
  if (!official) {
    if (brandHit != null) {
      add('medium', 'Impersonates a known brand', `The domain contains "${brandHit}" but is not that brand's official domain — a favourite trick of phishing sites.`, 20);
    } else if (lureHit != null) {
      add('low', 'Lure word in the domain', `The domain contains "${lureHit}" — the kind of word used to pull people into a fake giveaway or wallet check.`, 12);
    }
  }
  // ---- Wallet-drainer patterns ----
  // A drainer cannot take anything without a step you take: connecting,
  // approving, or handing over a phrase. These look at that funnel.
  const route = `${u.pathname}${u.search}${u.hash}`.toLowerCase();
  const routeWords = route.split(/[^a-z]+/);
  const intentWord = [...DRAIN_INTENT_WORDS].find((word) => routeWords.includes(word)) ?? null;
  // A generic funnel word only counts beside a wallet word: /rewards alone
  // is an ordinary page, /sync-wallet is the drainer funnel.
  const weakWord =
    intentWord == null
      ? ([...DRAIN_WEAK_WORDS].find(
          (word) =>
            routeWords.includes(word) &&
            (routeWords.includes('wallet') ||
              [...DRAIN_INTENT_WORDS].some((strong) => routeWords.includes(strong))),
        ) ?? null)
      : null;
  const drainWord = intentWord ?? weakWord;
  // 'secret' alone is too generic — /secret-santa is not a seed phrase.
  // A real phrase ask still matches on 'seed', 'mnemonic', 'phrase' or
  // 'privatekey' ('secret-phrase' matches on 'phrase').
  const wantsSeed = routeWords.some((word) =>
    ['seed', 'mnemonic', 'phrase', 'privatekey'].includes(word),
  );
  let prefilledWallet = false;
  u.searchParams.forEach((value, key) => {
    if (WALLET_QUERY_KEYS.has(key.toLowerCase()) && isBase58Pubkey(value.trim())) {
      prefilledWallet = true;
    }
  });
  let drain = false;
  if (wantsSeed && !official) {
    drain = true;
    add('high', 'Asks for a recovery phrase', 'The link asks for a seed, recovery phrase or private key. No real app, wallet or support agent ever needs it — whoever gets it owns your wallet, and no check can undo that.', 45);
  }
  if (prefilledWallet && !official) {
    drain = true;
    add('medium', 'A wallet address is already in the link', 'The address arrives already filled in — the "you have been chosen" pattern a drainer uses to make the page feel personal.', 15);
  }
  if (official && prefilledWallet) {
    add('low', 'A wallet address is in the link', 'The official domain helps, but a link that arrives with an address in it is still worth reading before you connect anything.', 5);
  }
  if (drainWord != null && !official) {
    drain = true;
    add('medium', 'A step that wants your wallet', `The link goes to a "${drainWord}" step. Connect, claim, verify and approval steps are how a drainer gets permission — a real site never needs your wallet just to show you something.`, 18);
  }
  const hostBare = host.replace(/^www\./, '');
  if (FREE_HOSTING.some((suffix) => hostBare === suffix || hostBare.endsWith(`.${suffix}`))) {
    add('low', 'Hosted on a free site builder', 'Free hosting is not proof of anything, but drainer kits are often served from it because it is anonymous and quick to set up.', 6);
  }

  // Plain http (no TLS).
  if (u.protocol === 'http:') {
    add('medium', 'No HTTPS', 'The connection is not encrypted — anything you send can be intercepted.', 10);
  }
  // Hyphen-heavy host: pay-pal-secure-login.com
  const hyphens = (host.match(/-/g) ?? []).length;
  if (hyphens >= 3) {
    add('low', 'Domain full of hyphens', 'The domain uses many hyphens — a common pattern in lookalike domains.', 8);
  }
  // Very long URL.
  if (withScheme.length > 120) {
    add('low', 'Very long address', 'A very long address is sometimes used to hide the suspicious part at the end.', 5);
  }
  // Display text shows a different domain than the real href.
  if (displayText != null) {
    const shown = /(?:https?:\/\/)?([a-z0-9.-]+\.[a-z]{2,})/i.exec(displayText);
    const shownHost = shown?.[1].toLowerCase().replace(/\.+$/, '') ?? null;
    // The same site under a parent or child domain is not a mismatch:
    // "[docs.solana.com](https://solana.com)" goes to the same place.
    const bare = host.replace(/^www\./, '');
    const related =
      shownHost != null &&
      (shownHost === bare ||
        bare.endsWith(`.${shownHost}`) ||
        shownHost.endsWith(`.${bare}`));
    if (shownHost != null && !related) {
      add('high', 'Display text ≠ real destination', `The text shows ${shownHost}, but the link actually goes to ${host}. This is a classic phishing trick.`, 40);
    }
  }

  // Wallet-stealing wording in the message that came with the link. The
  // drainer checks above read the URL; a lure lives in the prose.
  if (displayText != null) {
    const prose = displayText.toLowerCase();
    const lure = LURE_PHRASES.find((phrase) => prose.includes(phrase));
    if (lure != null) {
      add('medium', 'Asks for a wallet secret or rushes you', `The message that came with this link says “${lure}”. No real site needs your seed phrase or private key, and none needs a wallet connection you were hurried into.`, 20);
    }
  }

  const verdict: LinkCheck['verdict'] =
    risk >= 40 ? 'High Risk' : risk >= 15 ? 'Caution' : 'Safe';
  return {
    url: withScheme,
    host,
    verdict,
    riskScore: Math.min(100, risk),
    drainRisk: drain,
    flags: flags.sort((a, b) => {
      const rank = { high: 0, medium: 1, low: 2 };
      return rank[a.level] - rank[b.level];
    }),
    checkedAt: new Date().toISOString(),
  };
}
