# CheckFirst — Devpost copy and demo script

Everything below describes what the app actually does today. Claims that would
need a number the app cannot show (users, scams stopped) are deliberately left
out.

## Try it

Live demo: https://dadapy04.github.io/cekdulu/

One-tap links (each opens the right tab and runs the check live):

- BONK, a healthy token, sits right on the Safe/Caution line:
  https://dadapy04.github.io/cekdulu/?token=DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263
- PYUSD, a regulated stablecoin that still scores 0, because its mint and freeze
  authority are active and the Token-2022 extensions cost 35 points:
  https://dadapy04.github.io/cekdulu/?token=2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo
- A fake airdrop link:
  https://dadapy04.github.io/cekdulu/?link=https%3A%2F%2Fairdrop-solana-free.xyz%2Fclaim

## Tagline

Check first, trust later. Paste a token or a link, get an honest risk verdict,
then turn it into a Short.

## Inspiration

Rug pulls and phishing links spread faster than anyone can verify them, and the
people who get hurt are the ones who share the post. CheckFirst makes the
verifying step as cheap as the sharing step, and then makes the result itself
shareable.

## What it does

1. **Check Token.** Paste a Solana mint address, or a DexScreener / Pump.fun /
   Birdeye / Solscan link. The app reads the chain live and returns a 0-100 score
   with a Safe / Caution / High Risk verdict, a breakdown, the top holders, and a
   plain-English explanation.
2. **Check Link.** Paste any link before clicking it. It looks for lookalike
   domains, punycode, IP hosts, the "@" trick, shorteners, suspicious extensions,
   fake brand words, and a display text that does not match the real destination.
   Then the Worker fetches the address server-side — redirects, final domain and
   HTTP status — and adds what it finds. The fetched evidence can only raise the
   risk, never lower it, and if the fetch fails the app says so and keeps the
   address-only verdict.
3. **Make Content.** One tap turns a result into a Shorts script: the hook in the
   first sentence, 80-95 words, an ending that loops back to the hook, and
   hashtags that match the verdict.

## How it is honest

- **No fake scores.** If a fetch fails, the UI shows an error, not an invented
  number.
- **Holder fail-safe.** If holder data cannot be read, holders score a neutral
  15/30 and the total is capped at 79, so a token is never labelled Safe while
  its distribution is unverified.
- **Labelled AI.** Every explanation says whether it came from the AI or from a
  built-in template.
- **Link check is a heuristic.** It reads the address, then the Worker fetches the
  URL for its redirects and status (no cookies, private hosts refused). The page is
  never rendered, and the app says so on screen.
- **Shared links re-run the check.** A share link carries only the input, never
  a score, so nobody can pass around a stale or forged result.

## How we built it

Vite, React 19 and strict TypeScript, deployed as a static site on GitHub Pages
with no backend of our own.

- On-chain reads go through a Cloudflare Worker proxy (Helius RPC; the key is a
  Worker secret, there is no key in the repository), with DexScreener, RugCheck
  and Jupiter for market data and a sell test. A public RPC is the fallback.
- AI explanations come from a second Worker running Workers AI
  (`llama-3.2-3b-instruct`), rate-limited and capped, with a template fallback.
- The scoring model is plain code: mint authority 20, freeze authority 20, holder
  concentration 30, liquidity and market 30, minus up to 35 for risky Token-2022
  extensions.
- GitHub Actions runs an offline self-test (link verdicts, number formatting,
  share links, and a 27-case matrix proving every Shorts script lands in its
  80-95 word band) before it builds and deploys. A broken check never reaches
  the live demo.

## Challenges

- **Honesty under failure.** Free public data is flaky, so every path has to
  degrade to an honest "unavailable" instead of a made-up number.
- **Pool vaults look like whales.** The biggest "holder" of a token is often its
  own liquidity pool; we exclude pool vaults, burned supply and exchange wallets
  for Raydium and PumpSwap, and warn when a pool could not be derived.
- **Pair identity.** A DexScreener pair can list the scanned mint as the quote
  token, in which case the name and price belong to a different asset. We only
  show identity from pairs where the mint is the base token.

## What we learned

A score is only useful if people can see why. Putting the breakdown, the reasons
and the model's rules on screen mattered more than the number.

## What is next

- Derive Orca and Meteora pool vaults (today the app warns instead).
- A bundle and dev-wallet check.
- Check Link: opt-in reputation lookups that do not require opening the page.

## Built with

TypeScript, React, Vite, Solana web3.js, Cloudflare Workers, Workers AI, Helius,
DexScreener, RugCheck, Jupiter, GitHub Actions, GitHub Pages.

## Demo video script (about 2:20, record on a phone-size window)

Record after the Cloudflare Worker redeploy so the AI badge says AI and the
answer is in English.

| Time | Screen | Say |
| --- | --- | --- |
| 0:00 | Header | "Scams spread faster than anyone can check them. CheckFirst is the check, in one paste." |
| 0:12 | Open the PYUSD link above | "A regulated stablecoin. Score: zero. Not because it is a scam, but because the issuer keeps the power to mint, freeze, and charge fees. The score shows exactly why." |
| 0:35 | Scroll the breakdown, then tap "How the score works" | "Every point is explained. No hidden model. If data is missing, it says so and caps the score instead of guessing." |
| 0:55 | Open the BONK link | "A healthy community token sits right on the line between Safe and Caution. Holder concentration is what holds it back." |
| 1:10 | Check Link tab, tap "Try: fake airdrop" | "Now a link someone sent you. Two red flags: a cheap .xyz extension and a brand name that is not the brand." |
| 1:30 | Paste `[solana.com](https://scam.xyz)` | "If the text says solana.com but the link goes somewhere else, it catches that too." |
| 1:45 | Make Content tab, tap "Create Script from Check Result" | "One tap turns the result into a Short: a hook, 80 to 95 words, an ending that loops." |
| 2:00 | Tap "Copy share link", open it in a new tab | "And the result is shareable. The link carries only the input, so the check runs live for whoever opens it." |
| 2:15 | Header | "Check first, trust later." |

## Screenshots to capture

1. PYUSD result, score 0, with the red band.
2. BONK result with the breakdown bars.
3. Fake airdrop link with its two findings.
4. A generated Shorts script with the green "in range" badge.
5. "How the score works" opened.
