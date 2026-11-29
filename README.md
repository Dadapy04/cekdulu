# CekDulu — Cek Dulu Sebelum Percaya

3-in-1 AI app untuk SLAY HACKS 2026 (Devpost, deadline Senin 8 Des 2026 05:00 WIB).
Satu cerita: **cek dulu, baru percaya — lalu jadiin konten.**

1. **Cek Token** — tempel alamat mint Solana (atau link DexScreener / Pump.fun /
   Birdeye / Solscan) → skor risiko 0–100 + verdict Aman / Waspada / Berisiko Tinggi +
   penjelasan bahasa awam. Skor dihitung live dari data on-chain.
2. **Cek Link** — tempel link apa pun → verdict heuristik (aman vs mencurigakan) +
   daftar red flag dalam bahasa awam.
3. **Jadiin Konten** — satu ketuk mengubah hasil cek jadi naskah Shorts: hook di
   kalimat pertama, 80–95 kata, ending loop balik ke hook, plus hashtag kontekstual.

## Stack

Vite + React 19 + TypeScript (strict). Tidak ada backend sendiri.

## Data on-chain

- Cloudflare Worker proxy `https://rugradar-proxy.dadapy04.workers.dev` —
  `POST /rpc` (JSON-RPC ke Helius mainnet; method yang diizinkan:
  `getAccountInfo`, `getTokenLargestAccounts`, `getSignaturesForAddress`,
  `getTransaction`, `getTokenSupply`), `GET /rugcheck/<mint>`,
  `GET /jupiter/quote`. API key tersimpan sebagai Worker secret — **tidak ada
  key di repo ini**.
- DexScreener public API (langsung, CORS-open) untuk data pasar/pair.
- Fallback RPC publik `https://solana-rpc.publicnode.com` kalau proxy gagal.

## Model skor (100 poin)

- Mint authority dicabut: 20 · Freeze authority dicabut: 20
- Konsentrasi holder (top-10): 30 — &lt;20% = 30, &lt;30% = 24, &lt;40% = 18,
  &lt;50% = 10, &lt;70% = 5, ≥70% = 0; top-1 &gt;50% = 0
- Likuiditas & pasar: 30 — likuiditas 15 (≥$1jt = 15, ≥$250rb = 12, ≥$50rb = 8,
  ≥$10rb = 4) + umur pair 8 (≥90 hari = 8, ≥30 = 6, ≥7 = 3) + volume 24j 7
  (≥$100rb = 7, ≥$10rb = 5, ≥$1rb = 2)
- Penalti Token-2022: Permanent Delegate −15, Transfer Fee −10, Transfer Hook
  −10 (maks −35, total tidak pernah di bawah 0)
- Verdict: ≥80 Aman, 50–79 Waspada, &lt;50 Berisiko Tinggi
- Fail-safe jujur: data holder tidak terbaca → holder 15/30 netral, total
  dibatasi maksimal 79 + badge "TIDAK TERSEDIA". **Tidak ada skor palsu** —
  kalau fetch gagal, UI menampilkan error, bukan angka karangan.

## AI — SELESAI (live 29 Nov 2026)

- Proxy: Cloudflare Worker **`cekdulu-ai`** di
  `https://cekdulu-ai.dadapy04.workers.dev` — `POST / { prompt }` → `{ text }`.
  Model **Workers AI `@cf/meta/llama-3.2-3b-instruct`** (binding `AI`, free tier).
  Prompt maks 2000 karakter, balasan maks 400 token, rate limit 30 req/menit/IP.
  Deploy: `python3 worker/deploy-cekdulu-ai.py deploy <account_id>`.
- `explainWithAI()` POST `{ prompt }` ke URL proxy dari `VITE_AI_PROXY_URL`
  (build: `VITE_AI_PROXY_URL=https://cekdulu-ai.dadapy04.workers.dev npm run build`).
  Kalau proxy tidak terjangkau, aplikasi memakai penjelasan template bawaan dan
  **melabelinya jelas sebagai "Template"** (bukan AI).
- Verifikasi live: penjelasan BONK (79 Waspada) + link airdrop-solana-free.xyz
  (Waspada) keduanya HTTP 200 dengan teks Indonesia asli.
- Pelajaran: (1) Worker baru via API **workers.dev-nya mati default** —
  error 1042 = "workers.dev URL with no Worker serving it"; nyalakan via
  `POST /accounts/{id}/workers/scripts/{name}/subdomain {"enabled": true}`.
  (2) Hcnsec gateway masih rusak 29 Nov: model sensenova-6.8-flash HTTP 500,
  `auto` hidup tapi routing tak terduga — dan key-nya tidak bisa diekstrak ke
  Worker secret, jadi Workers AI yang dipakai. (3) Llama 3.1 8B + fp8
  dideprecate (Mei/Nov 2026), gpt-oss-20b balas kosong (reasoning token makan
  budget), glm-4.7-flash tidak dikenal API — 3.2-3b-instruct yang jalan.

## Jalankan

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # tsc -b && vite build (harus lolos bersih)
npm run test-scan  # scan live BONK (~79-81) + PYUSD (0), print skor
```

## Yang masih kurang (v1 → submit)

- [x] Wiring proxy AI (Cloudflare Worker `cekdulu-ai` + Workers AI llama-3.2-3b-instruct, live 29 Nov 2026) + label AI/Template di UI
- [ ] Deploy demo (GitHub Pages / Vercel / Netlify) + repo GitHub
- [ ] Video demo 2–4 menit + screenshot
- [ ] Registrasi + submit di Devpost — **JANGAN dulu**: daftar eligibility resmi
      Devpost menyebut "Students only" (berbeda dengan body copy yang menyambut
      developer/independent builder); status mahasiswa Yukka belum dikonfirmasi.
      Kalau bukan mahasiswa, proyek ini dialihkan ke hackathon lain (mis. Pi Next,
      deadline 6 Jan 2027, tema bebas).
- [ ] Pool vault Orca/Meteora belum di-derive (v1 hanya Raydium + PumpSwap);
      token Orca/Meteora menampilkan catatan bahwa vault belum diverifikasi.
- [ ] Cek bundle/dev-wallet (seperti RugRadar) belum ada — sengaja di luar v1.
