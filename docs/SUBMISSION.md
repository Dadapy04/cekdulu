# Submission pack — what is left, and in what order

Everything the code can do is done and deployed on every push to `main`. What is
left needs a phone, a Cloudflare token, a recording or a Devpost account: it is
listed here in the order that finishes fastest, with exactly what to click.

Deadline: **Monday 8 Dec 2026, 05:00 WIB.** If time runs out, a submission
missing only the video still scores, so do steps 1–4 first.

## 1. Deploy the Worker (5 min, needs a Cloudflare API token)

The live link fetch and the English AI answers both live in the Worker. The
current Worker (including the /rpc relay) is already deployed and was verified
live on 4 Dec 2026 — redeploy only if `worker/cekdulu-ai.js` changes after that:

```bash
python3 worker/deploy-cekdulu-ai.py deploy <account_id>
python3 worker/deploy-cekdulu-ai.py get-script <account_id>   # optional: confirms the bytes match
```

If it says "no credential", this machine does not have the connector helper: run
it with the token in the environment instead — never write that token to a file or
to the repository:

```bash
CLOUDFLARE_API_TOKEN=<token> python3 worker/deploy-cekdulu-ai.py deploy <account_id>
```

If a deploy fails with error 1042, the workers.dev route is off: enable it with
`POST /accounts/{id}/workers/scripts/cekdulu-ai/subdomain {"enabled": true}`.

## 2. Smoke test the live site (5 min, a phone)

Open <https://dadapy04.github.io/cekdulu/> and confirm, in this order:

1. **Try: BONK** → 79–81, Caution, and the explanation badge says **AI**.
2. **Try: PYUSD** → 0, High Risk (mint and freeze authority active, Token-2022
   extensions cost 35).
3. **Check Link** → **Try: fake airdrop** → High Risk, and a **Live fetch** row
   with the final destination (this needs step 1).
4. **Watch this token** on the BONK result → the **Watched** chip appears.
5. **Compare with** the PYUSD mint → two dials side by side.
6. **Download share image** → a 1080×1080 PNG lands in Photos.
7. **Make Content** → **Create Script from Check Result** → the badge says
   **in range (80–95)**.

Anything that fails: the fix is code, so ask for it — do not work around it in
the demo.

## 3. Screenshots (15 min, the same phone)

Each one is a screen `docs/DEVPOST.md` already lists. Use the smoke test above:
screenshot 1 (PYUSD 0), 2 (BONK breakdown + holder bar), 3 (fake airdrop link),
4 (Shorts script), 5 ("How the score works" opened), 6 (price chart opened),
7 (Watched row with a dropped badge), 8 (BONK vs PYUSD), 9 (downloaded share
card), 10 (sell test), 11 (holder groups), 12 (creator panel), 13 (liquidity
lock), 14 (wallet check), 15 (an explanation with its figures).

## 4. Demo video (2–4 min, a phone-size window)

Record after step 1 so the AI badge says AI and the answer is English. The shot
list with what to say at each second is the table in
[`docs/DEVPOST.md`](DEVPOST.md) — 2:20 long, so it also fits a 2–4 minute limit
with slack for a fumbled tap.

Record the screen with the phone's own recorder, keep the browser at a phone width,
and show the *live fetch* row and the *score dropped* badge: they are the two
things a screenshot cannot prove.

## 5. Devpost form (20 min, an account)

| Field | What to paste |
| --- | --- |
| Title | CheckFirst — check a token or a link before you trust it |
| Tagline | Check first, trust later. |
| Demo link | https://dadapy04.github.io/cekdulu/ |
| Code link | https://github.com/Dadapy04/cekdulu |
| Video link | the recording from step 4 |
| Built with | TypeScript, React, Vite, Solana, Cloudflare Workers, Workers AI, Helius, DexScreener, RugCheck, Jupiter, GitHub Actions, GitHub Pages |
| What it does | the "What it does" section of `docs/DEVPOST.md` |
| How we built it | its "How we built it" section |
| Challenges | its "Challenges" section |
| What we learned / next | its "What we learned" and "What is next" sections |

Repo description, for GitHub itself:
`CheckFirst — check a Solana token, check a suspicious link, then turn the result into a Shorts script. Check first, trust later.`

Add the topics: `solana`, `hackathon`, `cloudflare-workers`, `react`, `vite`,
`security`, `phishing`.

## 6. Eligibility — resolved, nothing to decide

The Devpost page's short list says "Students only", but the body copy welcomes
developers and independent builders — and the organizer confirmed by email on
30 Nov 2026 that graduates and non-students are welcome and prize-eligible.
Submit to this event. (If that ever changed, the same project fits Pi Next —
deadline 6 Jan 2027, free theme — and nothing in the app is tied to this
hackathon beyond the words "SLAY HACKS 2026" in the header and the footer.)

## 7. What is still not built, and why

| Item | State | Why it stays that way |
| --- | --- | --- |
| Orca + Meteora pool vaults | not derived | A wrong vault address would remove a real whale from the count, which is worse than the current honest warning ("the top-10 count may include the pool's own vault"). Raydium and PumpSwap are derived and verified. |
| Check Link reputation lookups | not built | Every keyless reputation API (Google Safe Browsing, urlscan) needs a key or sends the checked address to a third party. The app checks the address and its redirects instead, and says so on screen. |
| On-chain data without the Worker | working via the proxy | `getTokenAccountsByOwner` was added to the RugRadar proxy's allowlist on 4 Dec 2026, so the wallet check's RPC fallback works when Jupiter has no answer; the Worker relay stays as a second fallback. |
| A second mint readable from a screenshot | no | Nothing to fix: the app has no camera or image input, so this never applied. |
