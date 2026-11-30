import { useState } from 'react';
import TokenTab from './components/TokenTab';
import LinkTab from './components/LinkTab';
import ContentTab from './components/ContentTab';
import type { TokenScan } from './lib/scan';
import type { LinkCheck } from './lib/linkcheck';

export type LastCheck =
  | { kind: 'token'; scan: TokenScan }
  | { kind: 'link'; check: LinkCheck };

type TabId = 'token' | 'link' | 'content';

const TABS: { id: TabId; label: string }[] = [
  { id: 'token', label: 'Check Token' },
  { id: 'link', label: 'Check Link' },
  { id: 'content', label: 'Make Content' },
];

export default function App() {
  const [tab, setTab] = useState<TabId>('token');
  const [lastCheck, setLastCheck] = useState<LastCheck | null>(null);

  return (
    <div className="app">
      <header className="header">
        <div className="brand">
          Check<span>First</span>
        </div>
        <p className="tagline">Check a token, check a link, then make the content. Check first, trust later.</p>
      </header>

      <nav className="tabs" role="tablist" aria-label="CheckFirst features">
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
            onMakeContent={() => setTab('content')}
          />
        )}
        {tab === 'link' && (
          <LinkTab
            onResult={(check) => setLastCheck({ kind: 'link', check })}
            onMakeContent={() => setTab('content')}
          />
        )}
        {tab === 'content' && <ContentTab lastCheck={lastCheck} />}
      </main>

      <footer className="footer">
        CheckFirst v1 — SLAY HACKS 2026. On-chain data via a Cloudflare Worker
        proxy + DexScreener + RugCheck + Jupiter. The link check is a heuristic,
        not a security vendor verdict. None of this is financial advice.
      </footer>
    </div>
  );
}
