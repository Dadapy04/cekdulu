// Client-side link heuristics for CekDulu (original code).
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
  verdict: 'Aman' | 'Waspada' | 'Berisiko Tinggi';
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
    throw new Error('Link tidak valid. Tempel alamat lengkap, contoh: https://contoh.com/halaman');
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new Error('Hanya link http/https yang bisa diperiksa.');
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
    add('high', 'Karakter aneh di domain', 'Domain memakai punycode atau karakter non-ASCII — ciri klasik domain tiruan yang terlihat seperti situs asli.', 40);
  }
  // IP literal as host.
  if (isIpHost(host)) {
    add('high', 'Host berupa alamat IP', 'Link langsung ke alamat IP, bukan nama domain — situs resmi hampir tidak pernah begitu.', 35);
  }
  // '@' trick: https://situs-asli.com@penipu.com
  if (u.username !== '') {
    add('high', 'Ada "@" di alamat', 'Bagian sebelum "@" diabaikan browser — kamu sebenarnya diarahkan ke domain setelah "@".', 35);
  }
  // URL shortener hides the real destination.
  if (SHORTENERS.has(host) || SHORTENERS.has(host.replace(/^www\./, ''))) {
    add('medium', 'Link pendek (shortener)', 'Tujuan aslinya disembunyikan di balik shortener — tidak bisa dinilai sebelum dibuka.', 20);
  }
  // Suspicious TLD.
  const tld = host.split('.').pop() ?? '';
  if (SUSPICIOUS_TLDS.has(tld)) {
    add('medium', 'Ekstensi domain mencurigakan', `Domain berakhiran .${tld} — ekstensi ini sering dipakai situs penipuan karena murah dan mudah didapat.`, 15);
  }
  // Excessive subdomains: a.b.c.d.example.com
  const parts = host.split('.');
  if (parts.length >= 5) {
    add('medium', 'Subdomain berlapis', 'Alamat punya terlalu banyak subdomain — sering dipakai untuk menyamarkan domain aslinya.', 15);
  }
  // Brand word in a non-official domain.
  const brandHit = BRAND_WORDS.find((b) => host.includes(b));
  if (brandHit != null && !OFFICIAL_DOMAINS.has(host) && ![...OFFICIAL_DOMAINS].some((d) => host.endsWith(`.${d}`))) {
    add('medium', 'Mengaku-ngaku brand terkenal', `Domain mengandung kata "${brandHit}" tapi bukan domain resmi brand tersebut — waspada peniruan.`, 20);
  }
  // Plain http (no TLS).
  if (u.protocol === 'http:') {
    add('medium', 'Tidak pakai HTTPS', 'Koneksi tidak terenkripsi — data yang kamu kirim bisa disadap.', 10);
  }
  // Hyphen-heavy host: pay-pal-secure-login.com
  const hyphens = (host.match(/-/g) ?? []).length;
  if (hyphens >= 3) {
    add('low', 'Domain penuh tanda hubung', 'Domain memakai banyak tanda hubung — pola umum domain tiruan.', 8);
  }
  // Very long URL.
  if (withScheme.length > 120) {
    add('low', 'Alamat sangat panjang', 'Alamat yang sangat panjang kadang dipakai untuk menyembunyikan bagian mencurigakan di ujungnya.', 5);
  }
  // Display text shows a different domain than the real href.
  if (displayText != null) {
    const shown = /(?:https?:\/\/)?([a-z0-9.-]+\.[a-z]{2,})/i.exec(displayText);
    if (shown && !host.endsWith(shown[1].toLowerCase())) {
      add('high', 'Teks tampilan ≠ tujuan asli', `Teksnya menampilkan ${shown[1]}, tapi link sebenarnya mengarah ke ${host}. Ini teknik phishing klasik.`, 40);
    }
  }

  const verdict: LinkCheck['verdict'] =
    risk >= 40 ? 'Berisiko Tinggi' : risk >= 15 ? 'Waspada' : 'Aman';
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
