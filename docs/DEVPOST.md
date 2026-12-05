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

## The world of Solana meme tokens — in plain English

Solana is a blockchain where creating a new token costs almost nothing and
takes minutes. So thousands of new "meme tokens" appear every day — coins
named after dogs, cats, jokes, or whatever is trending online. Anyone can make
one, anyone can buy one, and prices can jump 100x in a day. That is why
millions of people buy them: the dream of turning a few dollars into a fortune
overnight.

But the same freedom is the trap. Four things can go wrong, and all four are
invisible on the token's pretty website:

1. **The creator can print more tokens.** If the creator keeps the power to
   mint, they can flood the market with new coins and your share becomes
   worthless overnight.
2. **The creator can freeze your coins.** A freeze switch lets them lock
   everyone's tokens so nobody can sell.
3. **A few wallets can own almost everything.** If the top holders control
   most of the supply, one sell-off crashes the price for everyone else.
4. **The money pool can be drained.** Trading needs a pool of money locked in
   the market. If the creator pulls that money out, the token cannot be sold
   at all — that is the classic "rug pull."

And the hype is easy to fake: bought followers, paid influencers, and a
busy-looking chat can all be rented. A token can look like the next big thing
and be a trap underneath.

Checking all of this means reading the token's public on-chain data — who
holds what, who can still mint, whether the money pool is locked. Almost
nobody knows how, and nobody does it before every trade.

That is what CheckFirst does. Paste a token address and in three seconds you
get a 0–100 safety score with a plain-language explanation of exactly what is
risky and why — before you spend a single dollar.

It also covers the two moments when people actually lose their money. First,
the link itself: scammers send fake airdrop and wallet-verify links that look
exactly like the real site, but steal your wallet the moment you connect it.
Check Link reads the address before you click and flags the tricks — lookalike
domains, the "@" trick, shorteners, suspicious endings, and display text that
points somewhere else. Second, the trade itself: a scam token can let you buy
but never sell, freeze your coins after you buy, or drain the money pool the
moment you trade. The token score flags exactly those traps, and the sell test
proves whether the token can actually be sold: the app asks Jupiter for a small
buy quote, then for the sell quote of exactly the tokens that buy would return,
and reports both numbers and what the round trip costs. No trade is ever signed
or sent. When no sell quote comes back the result says "sellability unknown",
never "sellable" — and a round trip that loses most of its value is called out
as extreme slippage or a hidden transfer tax.

And because scams spread through shares, one tap turns any result into a
Shorts script, so the warning travels as fast as the hype.

And this matters most for students. Students learning to trade or invest in
crypto are the easiest targets: they have small savings, big dreams, and a
feed full of influencers flashing profits. They buy what a stranger shilled,
join paid "signal" groups, click airdrop links, and trade with leverage they
do not understand — money they cannot afford to lose, sometimes tuition money.
Nobody teaches them what a mint authority is, or why a token held by ten
wallets is a trap, until after the money is gone.

CheckFirst is the lesson before the loss. A three-second check shows a
student exactly why a token is risky, in words they can understand — and every
check teaches the pattern, so the next scam is easier to spot. It does not
tell anyone what to buy. It tells them what to check first.

## What it does

1. **Check Token.** Paste a token name or ticker (BONK), a Solana mint address, an
   EVM contract (0x…), or a DexScreener / Pump.fun / Birdeye / Solscan link. For
   Solana the app reads the chain live and returns a 0-100 score with a Safe /
   Caution / High Risk verdict, a breakdown, the top holders, and a plain-English
   explanation. A name is searched on DexScreener: one clear match is checked
   directly, several tokens sharing the name become a picker of up to five, and no
   match says so — it never guesses. An EVM token gets a quick check instead.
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
4. **Learn.** Four lessons for someone who has never used crypto — the drainer
   signature, the rug pull, the fake airdrop link and the honeypot. Each has how
   the trap works in 3-4 steps, one generic example with no invented names,
   dates or amounts, one thing most people only learn after the money is gone, and
   a "Check first" link into the tab that checks it. Static text only: no network,
   no quiz, no account.

Both checks also cover the moment money is actually taken, not only the moment a
price collapses. **Check Link** looks for the funnel a wallet drainer needs —
connect, approve, "verify", a recovery phrase, a wallet address already filled in
— explains how a drain works, and says what to do if you already connected.
**Check a wallet** reads the SPL approvals on every token account, so an approval
that can move the whole balance (or an account someone else can close) is shown
with how to revoke it, and a Token-2022 Permanent Delegate is called out as a way
for a third party to move your tokens.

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
- **The sell test says what it really measured.** The card calls itself a matched
  round trip only when a buy quote came back for the test amount; when the buy
  side did not answer, it says the sell side was tested on a fixed token amount
  instead — and a missing sell quote is always "sellability unknown", never
  "sellable".
- **Groups, not single wallets.** The top ten holders are clustered where two
  wallets were funded by the same wallet, first appeared within two minutes of
  each other, or hold near-identical balances; one group holding a large share
  is flagged, in the same bands the holder score uses. Grouping is information
  only — it never changes the score. The creator is named when it still holds
  supply, and the card names what the top-10 count **left out** (the pool vault,
  burned supply, a verified exchange wallet) so the figure can be audited.
- **The creator's record.** When the mint authority is still active that wallet
  is the creator; otherwise the wallet that paid for the transaction that
  created the mint, and only when that transaction really contains the mint's
  own initializeMint. The creator's recent mints are listed with each token's
  own status — alive, dead or rugged — read from its liquidity and 24h change.
  A token whose market did not answer is "unknown", never "dead", and the app
  says so when the creator cannot be identified at all.
- **The lock is proved, not asserted.** The pool's LP mint comes from the pool
  state, its supply from the mint, and the incinerator's share from that
  account's own balance — so "burned" means the LP really sits in the
  incinerator, "locked" means a locker program reports it (with the unlock date
  when one is published), and anything unreadable says "lock unverified"
  instead. A locker's percentage is reported, never trusted as proof.
- **The whole wallet, not just one token.** Paste a wallet address and every
  token it holds is listed in one request from Jupiter's own holdings endpoint
  (keyless and open to a browser — the RPC method a wallet read needs is not in
  the proxy's allowlist and the public RPCs refuse it), the largest five scored
  one at a time with the same token check (minus the sell test and RugCheck,
  which score nothing), and the wallet gets one verdict — weighted by what each
  holding is worth when prices are known, a plain average otherwise. A holding
  that could not be scored is counted as unscored, never as safe. Tapping any
  holding runs the full token check on it. The check can be stopped or runs out
  of time after 45 s, and either way it keeps what it read and says so.
  Approvals are read from the wallet's own token accounts — one jsonParsed request
  per token program, which carries every delegate and close authority — so no
  token in the list is left unverified; only what that answer did not name falls
  back to per-account reads, and that remainder is called **unverified**, never
  "nothing can move it".
- **Every AI sentence is audited.** The explanation is written from a data
  block of the exact figures the check produced — score, top-10 share, the
  largest holder, LP lock, mint and freeze state, the sell test — every number
  in the answer is checked against that block before it is shown, and the block
  also says what a figure *means* (a revoked authority is good news, 30 of 30 is
  full marks, a part that lost points is only partly met), so the model cannot
  call full marks a risk, or a half-met part a strength. A
  figure the evidence does not contain means the draft is thrown away and the
  built-in template, which quotes the same numbers, is used instead. A figure
  the check could not get is written as "not available", never invented. A link
  answer is audited the same way: a draft that calls a High Risk link safe is
  replaced by the template, and a reply cut off mid-sentence is trimmed to its
  last complete sentence.
- **It says what to check next.** Every token result ends with at most four
  concrete steps, each naming the figure that triggered it — no sell quote, a
  bundle holding most of the supply, a creator whose other tokens are rugged, a
  pool nobody locked. They are checks to make, never advice to buy.
- **Shared links re-run the check.** A share link carries only the input, never
  a score, so nobody can pass around a stale or forged result.
- **An example is always labelled.** Every ticker and the wallet tab have a Demo
  button: one example result marked "Demo data — not a live check", never saved as
  a recent check, and replaced by the next real check. The demo therefore works
  with no network, and its figures are the model's own (score = the sum of its
  parts, verdict = the band of that score) rather than invented numbers.
- **The EVM check is narrower, and says so.** Ethereum, BSC, Base, Polygon,
  Optimism, Arbitrum, Avalanche, Fantom and Sonic tokens get a quick check —
  honeypot, buy and sell tax, liquidity — from honeypot.is (Ethereum, BSC,
  Base) and GoPlus (the rest), plus DexScreener, all keyless and CORS-open.
  Every card says that the Solana-style checks (mint and freeze authority,
  holder distribution) do not apply, a fact it could not read deducts
  nothing, and an unsupported chain shows the market basics with "full risk
  check is not available" instead of a score. Nothing here is ever made up
  to look as deep as the Solana check.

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
- Public data is flaky and phones are slow, so the client treats the network as
  hostile: every score input is cached for two minutes (never the score itself),
  JSON-RPC falls through the Worker to two public RPCs, each with bounded
  exponential backoff for 429s, timeouts and network errors, and every check
  owns an `AbortController` so a new check cancels the old one. Errors are
  classified before they are worded, so a busy RPC and a wrong address read
  differently and a Retry button appears where retrying can work.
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

Shipped since the first version: check a token by name (not only by address),
a quick check for EVM tokens, a Learn tab with four risk lessons and a quiz,
an Explore tab with the most-boosted and newest Solana tokens, and the whole
app in seven languages.

- Derive Orca and Meteora pool vaults (today the app warns instead).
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
| 1:10 | Check Link tab, tap "Try: fake airdrop" | "Now a link someone sent you. Two red flags: a cheap .xyz extension and a brand name that is not the brand — plus a 'claim' step, which is the step a wallet drainer needs." |
| 1:30 | Paste `[solana.com](https://scam.xyz)` | "If the text says solana.com but the link goes somewhere else, it catches that too." |
| 1:45 | Make Content tab, tap "Create Script from Check Result" | "One tap turns the result into a Short: a hook, 80 to 95 words, an ending that loops." |
| 2:00 | Tap "Copy share link", open it in a new tab | "And the result is shareable. The link carries only the input, so the check runs live for whoever opens it." |
| 2:15 | Header | "Check first, trust later." |

## Screenshots to capture

1. PYUSD result, score 0, with the red band.
2. BONK result with the breakdown bars and the holder distribution bar.
3. Fake airdrop link with its two findings.
4. A generated Shorts script with the green "in range" badge.
5. "How the score works" opened.
6. The price chart opened on a token result (DexScreener embed).
7. The Watched row with a "score dropped" badge after re-checking a token.
8. A comparison of BONK and PYUSD, with the better value highlighted.
9. A downloaded share card image (1080x1080).
10. The sell test on a real token: buy quote, sell quote and the round-trip cost.
11. Holder groups, with the "one group controls X%" flag and the signals behind it.
12. The creator panel, with their other tokens labelled alive / dead / rugged.
13. Liquidity lock: "LP burned" or "lock unverified", with the LP percentages.
14. The wallet check: a per-token list with scores and one verdict for the wallet.
15. An explanation where every figure can be traced back to the result card.
16. Typing "USDC" and the picker of its four chains, with each liquidity.
17. An EVM quick check (BONK on Base), with the honest "EVM quick check —
    honeypot, buy/sell tax and liquidity only" line.
18. The About sheet, scrolled to "What it can prove" and "What it cannot prove"
    — the two sections a judge will read to test whether the claims hold.
19. A token on a chain the scored check does not cover (for example a Polygon
    meme token by name), showing the market basics and the note that names the
    chain instead of a score.
20. The Learn tab: all four lesson cards, with the numbered steps and the
    "Something most people don't know" line.
21. One lesson's "Check first" button, showing it opens the right tab — the link
    lesson into Check Link, the rug and honeypot lessons into Check Token. Add the
    About sheet's "The three tabs" section, which lists Learn as the fourth.
22. The demo result on each tab: the "Demo: an example result / wallet / link"
    button with its "Demo data — not a live check" badge on the card.
23. Typing "bon" in Check Token: the ticker suggestion chip that fills in the
    real address.
