// Client-side link heuristics for CheckFirst (original code).
//
// This is a HEURISTIC check — it looks at patterns in the address
// itself (suspicious TLD, punycode, shortener, IP host, lookalike
// characters, brand-impersonation keywords). It is NOT a verdict from
// a security vendor and cannot see what the page behind the link does.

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

const BRAND_WORDS = [
  'metamask', 'phantom', 'solana', 'binance', 'coinbase', 'trustwallet',
  'ledger', 'trezor', 'uniswap', 'pump', 'airdrop', 'giveaway', 'claim',
  'free', 'bonus', 'reward', 'verify', 'wallet', 'seed', 'mnemonic',
];

const OFFICIAL_DOMAINS = new Set([
  'metamask.io', 'phantom.app', 'solana.com', 'binance.com', 'coinbase.com',
  'trustwallet.com', 'ledger.com', 'trezor.io', 'uniswap.org', 'pump.fun',
  'youtube.com', 'google.com', 'facebook.com', 'instagram.com', 'x.com',
  'twitter.com', 'github.com', 'dexscreener.com', 'birdeye.so', 'solscan.io',
]);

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
  // Brand word in a non-official domain.
  const brandHit = BRAND_WORDS.find((b) => host.includes(b));
  if (brandHit != null && !OFFICIAL_DOMAINS.has(host) && ![...OFFICIAL_DOMAINS].some((d) => host.endsWith(`.${d}`))) {
    add('medium', 'Impersonates a known brand', `The domain contains "${brandHit}" but is not that brand's official domain — watch out for impersonation.`, 20);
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
    if (shown && !host.endsWith(shown[1].toLowerCase())) {
      add('high', 'Display text ≠ real destination', `The text shows ${shown[1]}, but the link actually goes to ${host}. This is a classic phishing trick.`, 40);
    }
  }

  const verdict: LinkCheck['verdict'] =
    risk >= 40 ? 'High Risk' : risk >= 15 ? 'Caution' : 'Safe';
  return {
    url: withScheme,
    host,
    verdict,
    riskScore: Math.min(100, risk),
    flags: flags.sort((a, b) => {
      const rank = { high: 0, medium: 1, low: 2 };
      return rank[a.level] - rank[b.level];
    }),
    checkedAt: new Date().toISOString(),
  };
}
