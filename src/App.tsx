import { useState } from 'react';
import TokenTab from './components/TokenTab';
import LinkTab from './components/LinkTab';
import ContentTab from './components/ContentTab';
import type { TokenScan } from './lib/scan';
import type { LinkCheck } from './lib/linkcheck';

export type LastCheck =
  | { kind: 'token'; scan: TokenScan }
  | { kind: 'link'; check: LinkCheck };

type TabId = 'token' | 'link' | 'konten';

const TABS: { id: TabId; label: string }[] = [
  { id: 'token', label: 'Cek Token' },
  { id: 'link', label: 'Cek Link' },
  { id: 'konten', label: 'Jadiin Konten' },
];

export default function App() {
  const [tab, setTab] = useState<TabId>('token');
  const [lastCheck, setLastCheck] = useState<LastCheck | null>(null);

  return (
    <div className="app">
      <header className="header">
        <div className="brand">
          Cek<span>Dulu</span>
        </div>
        <p className="tagline">Cek token, cek link, baru bikin konten. Cek dulu sebelum percaya.</p>
      </header>

      <nav className="tabs" role="tablist" aria-label="Fitur CekDulu">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            className={tab === t.id ? 'active' : ''}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <main>
        {tab === 'token' && (
          <TokenTab
            onResult={(scan) => setLastCheck({ kind: 'token', scan })}
            onMakeContent={() => setTab('konten')}
          />
        )}
        {tab === 'link' && (
          <LinkTab
            onResult={(check) => setLastCheck({ kind: 'link', check })}
            onMakeContent={() => setTab('konten')}
          />
        )}
        {tab === 'konten' && <ContentTab lastCheck={lastCheck} />}
      </main>

      <footer className="footer">
        CekDulu v1 — SLAY HACKS 2026. Data on-chain via Cloudflare Worker
        proxy + DexScreener + RugCheck + Jupiter. Cek Link adalah pemeriksaan
        heuristik, bukan verdict vendor keamanan. Ini bukan nasihat finansial.
      </footer>
    </div>
  );
}
