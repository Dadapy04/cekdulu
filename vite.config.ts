import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// CheckFirst — SLAY HACKS 2026. Static SPA; all on-chain reads go through
// the Cloudflare Worker proxy (client-side fetch, no keys in the bundle).

// GitHub Pages serves this project from /cekdulu/, while the local dev
// server and the FreeMilk preview serve it from the root. Hard-coding the
// sub-path made every non-Pages build load a script it could not find, so
// the base is chosen per build: BASE_PATH wins, Actions falls back to the
// Pages sub-path, everything else stays at the root.
declare const process: { env: Record<string, string | undefined> };

const base = process.env.BASE_PATH ?? (process.env.GITHUB_ACTIONS ? '/cekdulu/' : '/');

export default defineConfig({
  plugins: [react()],
  base,
});
