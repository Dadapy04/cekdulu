// Which hosts the link fetcher must refuse.
//
// The Worker's /fetch-link follows a link on the server, so it must never be
// pointed at the server's own network or a cloud metadata service — the classic
// SSRF mistake. The rule lives here, as pure code, so the offline self-test can
// check it. The Worker has no build step to import from, so it carries an
// identical copy of isBlockedHost; the test below pins the behaviour both share.
//
// This checks the host as the URL parser normalises it. The Worker parses every
// hop with `new URL(...)` first, which turns decimal (2130706433) and hex
// (0x7f000001) IPv4 into dotted form, and IPv6 into compressed hex. DNS names
// are not resolved here: a Worker cannot resolve before it fetches, so a name
// that points at a private address is a known limit, stated in the README.

/** True for a host the server must not fetch: loopback, private, link-local,
 *  multicast and reserved ranges, internal names, and every IPv4-mapped IPv6
 *  address (`::ffff:169.254.169.254` is the cloud metadata address). */
export function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === '') return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.home') ||
    host.endsWith('.lan')
  ) {
    return true;
  }
  if (host.includes(':')) {
    // IPv6 literal: loopback, unspecified, unique-local, link-local, and every
    // IPv4-mapped address, since it can carry any IPv4 address at all.
    if (host === '::1' || host === '::') return true;
    if (/^::ffff:/i.test(host)) return true;
    if (/^f[cd]/i.test(host)) return true;
    if (/^fe[89ab]/i.test(host)) return true;
    return false;
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return isBlockedIPv4(host);
  return false;
}

/** A plain dotted IPv4 address that must not be fetched. */
export function isBlockedIPv4(host: string): boolean {
  const [a, b] = host.split('.').map(Number);
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}
