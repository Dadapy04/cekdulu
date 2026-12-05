# CheckFirst — Check Before You Trust

A 3-in-1 AI app for SLAY HACKS 2026 (Devpost, deadline Monday 8 Dec 2026, 05:00 WIB).
One story: **check first, then trust — then turn it into content.**

Live demo: <https://dadapy04.github.io/cekdulu/>

"CheckFirst" is the English name for this app (a direct translation of the original
Indonesian name, *CekDulu*).

1. **Check Token** — paste a token **name or ticker** (BONK), a Solana mint
   address, an EVM contract (`0x…`), or a DexScreener / Pump.fun / Birdeye /
   Solscan link. A Solana token gets a 0–100 risk score + a Safe / Caution /
   High Risk verdict + a plain-English explanation, computed live from on-chain
   data. A name is searched on DexScreener (see below); one clear match is then
   checked directly, and an EVM token gets its own, clearly labelled quick check.
   Every address in a pasted link is tried until one really is a mint, and a
   DexScreener **pair** link works too: the app asks DexScreener which token
   that pair trades.
2. **Check Link** — paste any link → a heuristic verdict (safe vs suspicious) +
   a list of red flags in plain English.
3. **Make Content** — one tap turns a check result into a Shorts script: the hook
   in the first line, 80–95 words, a loop ending that circles back to the hook,
   plus context-aware hashtags.
4. **Learn** — four lessons for people who have never used crypto: the drainer
   signature, the rug pull, the fake airdrop link and the honeypot. Each has how
   the trap works in 3–4 steps, one generic example, one thing most people only
   learn after the money is gone, and a "Check first" link into the right tab.
   The two signature lessons also carry their one line ("a real project never asks
   for your seed phrase"). Static text only: no network, no quiz, no account.

Both check tabs remember the last six checks of their own kind in
`localStorage` (no account, no server) as tappable chips — tapping one re-runs
the check live, never a cached score. Results also carry a "Copy summary"
button so a finding can be pasted into a post or a DM as plain text. Both
result cards can also be downloaded as a 1080×1080 PNG, drawn on the device in
a canvas — no server and no image service.

Every check tab has a **Demo** button as well: one example result, marked **"Demo
data — not a live check"** on the card, never written to recent checks or the
watchlist, and replaced the moment a real check runs. That is what keeps the demo
working with no network at all — and the example figures are the model's own
(score = the sum of its parts, and the verdict is the band of that score), not
invented numbers. Typing a token name also suggests up to three real tickers as
chips; tapping one fills in the real address and runs the live check.

A token result can also be **watched**: up to ten tokens stay in
`localStorage`, each with the score that was seen when it was watched. Tapping
a watched chip re-runs the check live, and if the score fell the result says
"score dropped 81 → 60" instead of quietly changing.

The second input on Check Token is optional: **compare two tokens** and both
checks run at once, then show two dials, both verdicts and the key stats side
by side. Only the score and the smaller top-10 share get a "better" highlight —
an unknown value never wins. With the second input empty the single check runs
exactly as before.

A token result also ends with **"What to check next"**: at most four concrete
checks, each with the figure that triggered it — a sell quote that never came
back, an active mint authority, one group holding most of the supply, a creator
whose other tokens are rugged, a pool nobody locked. They are checks to make,
never advice to buy.

The top-10 figure can be audited: the card names what was **left out of the
count** (the pool vault, burned supply, a verified exchange wallet), so a
concentration number is never just a mystery. A result can also be **checked
again** live, the deeper pass can be **retried** when one of its reads failed,
and a watched token whose score fell offers to save the new score as the
baseline. The sell test only calls itself a matched round trip when a buy quote
came back; without one it says the sell side was tested on a fixed token amount,
and the cost always reads "0.06% lost" or "0.06% gained", never a bare signed
number that could be read the wrong way.

**Drain, not only rug.** Money is taken two ways, and the app now covers both.
The link check looks for the funnel a wallet drainer needs — a "connect / claim /
verify" step, a recovery phrase, a wallet address already filled in — and says
in plain words how a drain works and what to do if you already connected. The
wallet check reads the SPL approvals on the token accounts: an approval that
can move the whole balance, or an account someone else can close, is reported as
a drain risk with how to revoke it. Approvals are read for **every** token
account Jupiter names: the wallet's own accounts come back in one
`getTokenAccountsByOwner` per token program, and that jsonParsed answer already
carries each `delegate`, `delegatedAmount` and `closeAuthority` — so a wallet
holding 95 tokens is covered completely, not only its largest 25. An account the
answer did not name falls back to `getMultipleAccounts` (100 per request) and
then to one read per account for the largest 25; a token whose approval none of
them reached is called **unverified**, never "nothing can move it" (the report
says how many of how many were read). A Token-2022
Permanent Delegate on a token is called out as a way for a third party to move
your balance.

### Share links

Every result has a "Copy share link". The link carries only the input, so
opening it re-runs the check live — nobody can pass around a stale or forged
score. A shared link re-runs the whole check: the address heuristic, plus the
Worker's redirect/status fetch when it is available, and never a stored result:

- `?token=<mint or token link>` — opens Check Token and scans it
  ([BONK](https://dadapy04.github.io/cekdulu/?token=DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263),
  [PYUSD](https://dadapy04.github.io/cekdulu/?token=2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo))
- `?link=<url>` — opens Check Link and checks it
  ([fake airdrop](https://dadapy04.github.io/cekdulu/?link=https%3A%2F%2Fairdrop-solana-free.xyz%2Fclaim))

Devpost copy, a timed demo-video script and a screenshot list live in
[`docs/DEVPOST.md`](docs/DEVPOST.md). Everything still to do before the
deadline — the Worker redeploy, the smoke test, the 15 screenshots, the video,
the Devpost fields and the eligibility decision — is in
[`docs/SUBMISSION.md`](docs/SUBMISSION.md).

## Stack

Vite + React 19 + TypeScript (strict). No backend of its own.

## On-chain data

- Cloudflare Worker proxy `https://rugradar-proxy.dadapy04.workers.dev` —
  `POST /rpc` (JSON-RPC to Helius mainnet; allowed methods: `getAccountInfo`,
  `getTokenLargestAccounts`, `getSignaturesForAddress`, `getTransaction`,
  `getTokenSupply`), `GET /rugcheck/<mint>`, `GET /jupiter/quote`. The API key
  is stored as a Worker secret — **there is no key in this repository**.
- Jupiter's own holdings endpoint (`lite-api.jup.ag/ultra/v1/holdings/<wallet>`,
  keyless and CORS-open) is the one route a browser can use to list **every
  token a wallet holds** in one request; `getTokenAccountsByOwner` is not in the
  proxy's allowlist and the public RPCs refuse it. It carries balances but no
  approvals, so approvals are then read from the token accounts the answer names
  (up to 25, the largest first, four at a time) and every token whose approval
  was not read is reported as **unverified**, never as "nothing can move it".
- DexScreener public API (direct, CORS-open) for market/pair data.
- Public RPC fallback `https://solana-rpc.publicnode.com` when the proxy fails.

## Caching, retries and cancelling

Every read that feeds a score is cached for **two minutes** (in memory, plus a
`localStorage` mirror for the plain-JSON ones) — the mint account, the holder
list, the supply, the DexScreener pair, RugCheck, a Jupiter quote, signatures
and transactions. **The score itself is never cached**: it is recomputed from
those reads on every check, and "Check it again" drops the entries first, so a
re-check is always live. A read is never destructive: an entry past its two
minutes is only a **miss** for a normal read, kept so the stale path can still
use the last reading and say how old it is. Entries are dropped by "Check it
again", by the self-test, and by a cap that keeps a long session's map bounded
at 300 entries (the oldest go, never the newest). Failures are never cached.

JSON-RPC goes through the Worker proxy first, then two public RPCs in turn.
Each endpoint gets up to three tries with exponential backoff (400 ms → 800 ms →
1.6 s, jittered, capped at 4 s), but only for failures a retry can fix: 429,
timeouts, 5xx and network/CORS errors. "This address is not a token mint" is an
answer — it is never retried and never sent to another endpoint.

Every check owns an `AbortController`: starting a new check cancels the old
one's in-flight requests, and a cancelled run never writes to the screen. The
input box is read locally after a 250 ms pause (no request), so a beginner sees
"no Solana address in this text" while typing instead of after a failed check.
Errors are classified before they are worded — a busy RPC says so and offers a
**Retry** button, separately from a wrong address.

## Link fetching (live evidence)

`GET /fetch-link?url=…` on the same Worker (`cekdulu-ai`) looks at a link the way
a browser would, without opening it in yours: redirects are followed up to 5
hops, 8 s timeout, **no cookies or credentials are sent**, and private/local hosts
are refused. It answers `{ finalUrl, redirectChain, status, contentType }`.

What is refused is decided on the host as the URL parser writes it: localhost and
internal names, loopback, private and link-local IPv4 (including the cloud
metadata address `169.254.169.254`), and every IPv4-mapped IPv6 address such as
`::ffff:169.254.169.254`. The rule is in `src/lib/linkguard.ts`, and the Worker
carries an identical copy; the offline self-test pins both. The limit is stated
plainly: a public DNS name that is later pointed at a private address is not
resolved before the fetch, because a Worker cannot resolve DNS before it fetches.
The host is checked again on every redirect hop, so a public link that redirects
to a private address is refused at that hop. The fetch also never carries
credentials, so a crafted link cannot make the Worker act as the user.

The client shows the address verdict first, then adds that evidence: a redirect
to another domain, a non-200 status or a non-HTML answer each add a finding. The
score can only go **up**, and the verdict is the worse of the two. If the Worker
cannot answer (for example before `cekdulu-ai` is redeployed with this route),
the result keeps the heuristic verdict and says "live fetch unavailable".

The wallet check says what it could not read: an approval is only called
"unverified" when some token account's approval was not read, a closable account
is flagged on its own even when no approval was found, and the "checked the five
largest" note is dropped after a stop. A partial check carries a **Partial**
badge, and a price total is only called the basis of the verdict when every
scored holding was priced.

An explanation is audited before it is shown: an AI draft that calls a
**High Risk** link safe or trusted, or quotes a figure the check did not
produce, is replaced by the built-in template (labelled as such, with the reason),
and a reply cut off mid-sentence is trimmed to its last complete sentence.

## Name search (all chains)

Most beginners know a token's name, not its contract address. Typing a name or
ticker (anything that is not a Solana mint and not a `0x` address) searches
DexScreener: `GET api.dexscreener.com/latest/dex/search?q=…` — **one request,
direct from the browser** (CORS-open, verified live), no Worker and no key.

Matches are ranked: exact ticker first, then exact name, then a name that really
contains the query, then the rest — deeper liquidity breaks a tie, and the same
token on two pairs is offered once. One clear winner is checked directly;
several plausible matches become a picker of up to five rows (token, name, chain,
liquidity) and nothing is checked until one is tapped. No match says "no token
found named X — try the contract address", never a guess.

## EVM quick check — honestly narrower

A Solana token can be read deeply here (mint and freeze authority, holder
distribution, pool vaults). An EVM token cannot, so the app never pretends the
same depth. **Any** chain DexScreener knows resolves — the deepest market for
the address wins — and the four chains with a verified honeypot.is id
(Ethereum, BSC, Base, Arbitrum) get a score; every other chain shows the market
basics only, naming the chain and saying the scored check does not cover it.
Every scored EVM card says: **"EVM quick check — honeypot, buy/sell tax and
liquidity only. The full Solana-style checks do not apply to this chain."**

- `GET api.honeypot.is/v2/IsHoneypot?address=<0x>&chainID=<id>` — direct from
  the browser (CORS-open, verified live). Chains: Ethereum (1), BSC (56), Base
  (8453), Arbitrum (42161).
- Score 0–100: start 100; honeypot → 0; cannot sell → 0; sell tax above 25% →
  −40; buy tax above 10% → −20; transfers pausable → −20; liquidity under $10K
  → −15; pair younger than a day → −10; not open source → −5; floor 0. Bands:
  ≥80 Safe, 50–79 Caution, <50 High Risk — the same bands as Solana, so the UI
  stays consistent, and each figure in the reasons matches the deduction.
- A fact this check could not read **deducts nothing** — an unknown is not a
  problem, the same rule as the Solana fail-safe.
- If honeypot.is fails, or the chain is not supported: the DexScreener basics
  (price, pool liquidity, 24h volume, pair age) and **"Full risk check is not
  available for this chain yet"** — never an invented score.

## Score model (100 points)

- Mint authority revoked: 20 · Freeze authority revoked: 20
- Holder concentration (top-10): 30 — &lt;20% = 30, &lt;30% = 24, &lt;40% = 18,
  &lt;50% = 10, &lt;70% = 5, ≥70% = 0; top-1 &gt;50% = 0
- Liquidity & market: 30 — liquidity 15 (≥$1M = 15, ≥$250K = 12, ≥$50K = 8,
  ≥$10K = 4) + pair age 8 (≥90 days = 8, ≥30 = 6, ≥7 = 3) + 24h volume 7
  (≥$100K = 7, ≥$10K = 5, ≥$1K = 2)
- Token-2022 penalty: Permanent Delegate −15, Transfer Fee −10, Transfer Hook
  −10 (max −35, total never below 0)
- Verdict: ≥80 Safe, 50–79 Caution, &lt;50 High Risk
- Honest fail-safe: holder data unreadable → neutral 15/30 for holders, total
  capped at 79 + an "UNAVAILABLE" badge. **No fake scores** — when a fetch
  fails the UI shows an error, not an invented number.

## AI — done (live 29 Nov 2026)

- Proxy: Cloudflare Worker **`cekdulu-ai`** at
  `https://cekdulu-ai.dadapy04.workers.dev` — `POST / { prompt }` → `{ text }`.
  Model **Workers AI `@cf/meta/llama-3.2-3b-instruct`** (binding `AI`, free
  tier). Prompts are capped at 2000 characters, replies at 400 tokens, rate
  limit 30 req/min/IP. Deploy: `python3 worker/deploy-cekdulu-ai.py deploy <account_id>`.
- `explainWithAI()` POSTs `{ prompt }` to the proxy URL from `VITE_AI_PROXY_URL`
  (build: `VITE_AI_PROXY_URL=https://cekdulu-ai.dadapy04.workers.dev npm run build`).
  When the proxy is unreachable, the app uses its built-in template explanation
  and **labels it clearly as "Template"** (not AI).
- Prompts are written in English, so AI explanations come back in English.
- The prompt states what each figure means — a revoked mint or freeze authority
  is good news, 30 of 30 is full marks — so the model cannot call full marks a
  risk, and every number in its answer is audited against the data block before
  anyone sees it.
- The Worker's system message is English too (`worker/cekdulu-ai.js`), so the
  answer language no longer depends on the model. Editing that file changes
  nothing until the Worker is redeployed:
  `python3 worker/deploy-cekdulu-ai.py deploy <account_id>`
  (`WORKER_SRC` resolves to `worker/cekdulu-ai.js` next to that script, so it
  runs from any checkout; with no connector helper on the machine, pass the
  token as `CLOUDFLARE_API_TOKEN=…` — it is never written to a file).
- Verified live: the BONK explanation (79 Caution) and the
  `airdrop-solana-free.xyz` link (Caution) both returned HTTP 200 with real text.
- Lessons: (1) a Worker created through the API has its workers.dev URL off by
  default — error 1042 = "workers.dev URL with no Worker serving it"; turn it on
  with `POST /accounts/{id}/workers/scripts/{name}/subdomain {"enabled": true}`.
  (2) The Hcnsec gateway was still broken on 29 Nov: model
  `sensenova-6.8-flash` returned HTTP 500, `auto` worked but routed
  unpredictably — and its key could not be extracted into a Worker secret, so
  Workers AI was used instead. (3) Llama 3.1 8B + fp8 was deprecated (May/Nov
  2026), `gpt-oss-20b` replied empty (reasoning tokens ate the budget),
  `glm-4.7-flash` was unknown to the API — `3.2-3b-instruct` is what works.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # tsc -b && vite build (must pass clean)
npm run test-logic # offline: link verdicts, number formatting, mint-address
                   # extraction, recent-check store, Shorts word band
npm run test-scan  # live scan BONK (~79-81) + PYUSD (0), prints the scores
```

## Local verification (before pushing to Pages)

```bash
npm ci
npm run test-logic            # offline: 200+ checks, no network, must print "All logic checks passed."
npm run build                 # tsc -b && vite build — must be clean
BASE_PATH=/cekdulu/ npm run build   # the Pages build: every asset must load from /cekdulu/
npm run preview               # serves dist/ at http://localhost:4173/cekdulu/ — click through
```

What to look at in `npm run preview` (or `npx serve dist -p 4173`):

1. **No blank first paint.** A hard reload on a throttled connection shows the
   brand, the tagline and the dial from `index.html` before the bundle mounts;
   the mounted screen lands in the same place (no visible jump).
2. **Subpath safety.** Open `/cekdulu/` and confirm the favicon, the CSS and the
   JS all return 200 and that a share link
   (`/cekdulu/?token=DezXAZ8z…`) re-runs a check.
3. **Meta tags.** View source (or `curl -s http://localhost:4173/cekdulu/ | grep -E 'og:|twitter:|canonical'`)
   and check the title, description, canonical, og/twitter set, and that
   `og:image` points at `/cekdulu/og-image.png`.
4. **The preview image.** `ls dist/og-image.png` after the CI build (the deploy
   renders `public/og-image.svg` to 1200×630 with `rsvg-convert`). Export it
   locally the same way if you change the SVG:
   `rsvg-convert -w 1200 -h 630 public/og-image.svg -o og-image.png`.
5. **A rate limit is survivable.** In DevTools → Network, block the Worker proxy
   host: the check must fall through to a public RPC, and if everything is
   blocked it must show "Could not reach the RPC at all" with a working Retry —
   never a blank result or an invented score.
6. **Cache hit vs live.** Check one token, then press "Check it again": the
   second run must read live (the two-minute cache is dropped first). Tapping a
   recent chip inside the two minutes reuses the reads and still recomputes the
   score.

## Deploy

Every push to `main` builds the app and publishes it to the `gh-pages` branch
through GitHub Actions (`.github/workflows/deploy.yml`). The workflow runs
`npm run test-logic` first and stops there if a check fails, so a broken script
generator or link heuristic never reaches the live demo. The live demo is
<https://dadapy04.github.io/cekdulu/>.

`vite.config.ts` picks the asset base per build: `BASE_PATH` when set (the
workflow passes `/cekdulu/`), else the Pages sub-path when running in GitHub
Actions, else `/`. That keeps the Pages deploy working while the local dev
server and the in-app preview load from the root. If the repository is renamed,
change the workflow's `BASE_PATH` with it.

## Still open (v1 → submission)

- [x] AI proxy wired (Cloudflare Worker `cekdulu-ai` + Workers AI
      llama-3.2-3b-instruct, live 29 Nov 2026) + AI/Template label in the UI
- [x] Demo deployed to GitHub Pages + GitHub repository (live at
      <https://dadapy04.github.io/cekdulu/>)
- [ ] 2–4 minute demo video + screenshots
- [ ] Devpost registration + submission — **not yet**: the official Devpost
      eligibility list says "Students only" (the body copy welcomes
      developers/independent builders); Yukka's student status is unconfirmed.
      If he is not a student, this project moves to another hackathon (e.g. Pi
      Next, deadline 6 Jan 2027, free theme).
- [x] Orca/Meteora pool vaults are still not derived (v1 covers Raydium +
      PumpSwap only) — but the UI now says so: when the pool vault could not be
      verified, the result warns that the top-10 count may include the pool's
      own vault. The DEX of the chosen pair is shown too.
- [x] Bundle/dev-wallet check — done: the top ten holders are grouped where two
      wallets were funded by the same wallet, first appeared within two minutes
      of each other, or hold near-identical balances. One group holding 30% or
      more is flagged in the holder-score bands, and the creator is named when
      the mint authority still holds supply. Information only — the score is
      untouched.
- [x] The deeper checks ship too: a buy-quote + sell-quote simulation (honeypot
      proof), the creator's other tokens with their status, an LP burn/lock
      proof, a whole-wallet check, and AI explanations audited against the exact
      numbers they quote. All informational; the 0-100 model is unchanged.
