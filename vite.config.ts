import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// CheckFirst — SLAY HACKS 2026. Static SPA; all on-chain reads go through
// the Cloudflare Worker proxy (client-side fetch, no keys in the bundle).
export default defineConfig({
  plugins: [react()],
  // GitHub Pages project site: https://dadapy04.github.io/cekdulu/
  base: '/cekdulu/',
});
