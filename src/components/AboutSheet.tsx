// "About" — what this app is actually for, in one place.
//
// A sheet rather than a sixth tab: the five tabs stay for the checks, and
// the honest scope (what CheckFirst can prove, and what it cannot) belongs
// next to the checks, not buried in a README. Everything here is true of the
// code as it stands; nothing promises a depth the app does not have.

import { useEffect, useRef } from 'react';
import { useLang } from '../lib/language';

export default function AboutSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { s } = useLang();
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="sheet-backdrop" onClick={onClose} role="presentation">
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-head">
          <h2 id="about-title">{s.aboutTitle}</h2>
          <button
            type="button"
            className="sheet-close"
            onClick={onClose}
            ref={closeRef}
            aria-label={s.aboutClose}
          >
            ×
          </button>
        </div>

        <h3>What it is for</h3>
        <p className="hint">
          CheckFirst is for the moment before you trust something: someone sent you a
          token or a link, and you want to know what it is before you buy, sign or
          share. It answers that in one paste, in plain English, and then turns the
          answer into a Short so the next person can be warned too.
        </p>

        <h3>The five tabs</h3>
        <ul className="about-list">
          <li>
            <strong>Check Token</strong> — paste a mint or contract address, or type a
            token name. A Solana token gets the full check. An EVM token gets the
            quick check (below). A name that matches several tokens shows a picker
            instead of a guess.
          </li>
          <li>
            <strong>Check Link</strong> — paste a link, and the text that came with it
            if you have it. It reads the address pattern, then follows the redirects
            from a server so it can tell you where the link really ends up.
          </li>
          <li>
            <strong>Make Content</strong> — turns any result into a Shorts script:
            hook first, 80–95 words, an ending that loops back to the hook, plus
            hashtags that match the verdict.
          </li>
          <li>
            <strong>Learn</strong> — four lessons for someone who has never used
            crypto: the drainer signature, the rug pull, the fake airdrop link and
            the honeypot. Each one is how the trap works, one example, the fact most
            people learn too late, and a link into the check that catches it. Each
            lesson ends in a quiz question, with the score at the end.
          </li>
          <li>
            <strong>Explore</strong> — browse the most-boosted and newest Solana
            tokens from DexScreener without knowing an address: the boosted list is
            a paid spotlight, not an organic trend. Tap Check on any row for the
            real score, and see the safest and riskiest tokens from your own
            checks.
          </li>
        </ul>

        <h3>What it can prove</h3>
        <ul className="about-list">
          <li>
            <strong>Solana tokens — deep.</strong> Mint and freeze authority, holder
            concentration with pool vaults, burned supply and exchange wallets
            removed, liquidity, pair age and volume, risky Token-2022 extensions, a
            real sell test, plus a wallet check for delegates, approvals and closable
            accounts.
          </li>
          <li>
            <strong>EVM tokens — quick.</strong> Ethereum, BSC, Base, Polygon,
            Optimism, Arbitrum, Avalanche, Fantom and Sonic get a scored
            honeypot check: can you sell, what taxes are taken, can transfers
            be paused, is the contract open source, and how deep is the
            liquidity. On any other chain you see the market basics only —
            price, liquidity, volume, pair age — with the limit said on
            screen.
          </li>
          <li>
            <strong>Links — address plus redirects.</strong> Lookalike and punycode
            domains, the "@" trick, shorteners, IP hosts, brand impersonation, a
            display text that points somewhere else, wallet-stealing wording, and
            where the redirect chain really lands.
          </li>
        </ul>

        <h3>What it cannot prove</h3>
        <ul className="about-list">
          <li>
            Not a guarantee. A good score means nothing obviously wrong was found, not
            that the token is safe, and a bad one is a reason to stop, not a verdict
            from a security vendor.
          </li>
          <li>
            The link check is a heuristic on the address plus HTTP facts. It does not
            run the page, and it is not a reputation database — malware or injected
            scripts behind a clean-looking domain are invisible to it.
          </li>
          <li>
            The EVM quick check cannot see holder distribution, mint authority or a
            dev wallet, because that depth does not exist on those chains the way it
            does on Solana. Never read an EVM score as equal to a Solana one.
          </li>
          <li>None of this is financial advice.</li>
        </ul>

        <h3>Your data</h3>
        <ul className="about-list">
          <li>
            No account, no cookies, no analytics. Your watchlist and recent checks stay
            in this browser&apos;s storage and never leave it.
          </li>
          <li>
            Every Demo button shows an example result marked &quot;Demo data&quot;, drawn
            from this app&apos;s own model. It is never saved as a recent check, never
            added to your watchlist, and replaced by the next real check.
          </li>
          <li>
            On-chain reads go through our Cloudflare Worker proxy, plus DexScreener,
            RugCheck and Jupiter. No API key is in the page.
          </li>
          <li>
            A link check sends that address to our Worker so it can follow the
            redirects and read only the HTTP status and content type. The page itself
            is never opened on your phone.
          </li>
          <li>
            The explanation sends the result summary — never your wallet or your
            address — to a Workers AI model. When it cannot answer, the app says
            &quot;Template&quot; instead of pretending it was the AI.
          </li>
        </ul>

        <p className="hint" style={{ marginTop: 14 }}>
          Check first, trust later. Built for SLAY HACKS 2026.
        </p>

        <button type="button" className="btn" onClick={onClose}>
          {s.aboutGotIt}
        </button>
      </div>
    </div>
  );
}
