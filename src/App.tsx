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
            id={`tab-${t.id}`}
            role="tab"
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            className={tab === t.id ? 'active' : ''}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {/*
        Every panel stays mounted: a check result and a generated script
        survive switching tabs, so the demo never loses a scan.
      */}
      <main>
        <section
          role="tabpanel"
          id="panel-token"
          aria-labelledby="tab-token"
          hidden={tab !== 'token'}
        >
          <TokenTab
            onResult={(scan) => setLastCheck({ kind: 'token', scan })}
            onMakeContent={() => setTab('content')}
          />
        </section>

        <section
          role="tabpanel"
          id="panel-link"
          aria-labelledby="tab-link"
          hidden={tab !== 'link'}
        >
          <LinkTab
            onResult={(check) => setLastCheck({ kind: 'link', check })}
            onMakeContent={() => setTab('content')}
          />
        </section>

        <section
          role="tabpanel"
          id="panel-content"
          aria-labelledby="tab-content"
          hidden={tab !== 'content'}
        >
          <ContentTab lastCheck={lastCheck} />
        </section>
      </main>

      <footer className="footer">
        CheckFirst v1 — SLAY HACKS 2026. On-chain data via a Cloudflare Worker
        proxy + DexScreener + RugCheck + Jupiter. The link check is a heuristic,
        not a security vendor verdict. None of this is financial advice.
      </footer>
    </div>
  );
}
