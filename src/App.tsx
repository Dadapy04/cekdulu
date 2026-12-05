import { useState, type KeyboardEvent, type ReactNode } from 'react';
import TokenTab from './components/TokenTab';
import LinkTab from './components/LinkTab';
import ContentTab from './components/ContentTab';
import AboutSheet from './components/AboutSheet';
import LearnTab from './components/LearnTab';
import ExploreTab from './components/ExploreTab';
import { TABS, type TabId } from './lib/tabs';
import type { TokenScan } from './lib/scan';
import type { LinkCheck } from './lib/linkcheck';
import { parseShareParams } from './lib/share';
import { LANGS, LANG_NAMES, type Dict, type Lang } from './lib/i18n';
import { LangProvider, useLang } from './lib/language';

export type LastCheck =
  | { kind: 'token'; scan: TokenScan }
  | { kind: 'link'; check: LinkCheck };

function IconToken() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3l7 2.8v5.7c0 4.2-2.9 7.7-7 9.2-4.1-1.5-7-5-7-9.2V5.8L12 3z" />
      <path d="M8.8 12.2l2.2 2.2 4.2-4.4" />
    </svg>
  );
}

function IconLink() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10.6 13.4a3.8 3.8 0 005.4 0l2.6-2.6a3.8 3.8 0 10-5.4-5.4l-1.3 1.3" />
      <path d="M13.4 10.6a3.8 3.8 0 00-5.4 0l-2.6 2.6a3.8 3.8 0 105.4 5.4l1.3-1.3" />
    </svg>
  );
}

function IconContent() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M11 3.5l1.7 4.3 4.3 1.7-4.3 1.7L11 15.5 9.3 11.2 5 9.5l4.3-1.7L11 3.5z" />
      <path d="M17.5 14.5l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9.9-2.1z" />
    </svg>
  );
}

function IconLearn() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 5.5A1.5 1.5 0 015.5 4H11v16H5.5A1.5 1.5 0 014 18.5v-13z" />
      <path d="M20 5.5A1.5 1.5 0 0018.5 4H13v16h5.5a1.5 1.5 0 001.5-1.5v-13z" />
    </svg>
  );
}

function IconExplore() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M15.5 8.5l-1.8 4.7-4.7 1.8 1.8-4.7 4.7-1.8z" />
    </svg>
  );
}

const ICONS: Record<TabId, ReactNode> = {
  token: <IconToken />,
  link: <IconLink />,
  content: <IconContent />,
  learn: <IconLearn />,
  explore: <IconExplore />,
};

/** Tab labels come from the language dict, so the tab bar switches language
 *  with the rest of the UI. TABS itself stays the id list the lessons check. */
const TAB_LABEL_KEYS: Record<TabId, keyof Dict> = {
  token: 'tabToken',
  link: 'tabLink',
  content: 'tabContent',
  learn: 'tabLearn',
  explore: 'tabExplore',
};

function Shell() {
  const { s, lang, setLang } = useLang();
  // A shared link (?token=… / ?link=…) opens on the matching tab and runs
  // that check once, live.
  const [share] = useState(() => parseShareParams(window.location.search));
  const [tab, setTab] = useState<TabId>(share?.kind ?? 'token');
  const [lastCheck, setLastCheck] = useState<LastCheck | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  // A Learn link can ask for a sub-view too: "See what your wallet approved"
  // must open the wallet check, not whichever half was open last.
  const [modeRequest, setModeRequest] = useState<{
    mode: 'token' | 'wallet';
    seq: number;
  } | null>(null);
  // An Explore "Check" tap asks the token tab to run a real check for that
  // address. The seq makes a second tap for the same token work.
  const [checkRequest, setCheckRequest] = useState<{
    value: string;
    seq: number;
  } | null>(null);

  /** Roving focus + arrow keys, the way a real tablist behaves. */
  function onTabKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    const index = TABS.findIndex((t) => t.id === tab);
    let next = index;
    if (e.key === 'ArrowRight') next = (index + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') next = (index - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = TABS.length - 1;
    else return;
    e.preventDefault();
    const id = TABS[next].id;
    setTab(id);
    document.getElementById(`tab-${id}`)?.focus();
  }

  return (
    <div className="app">
      <header className="header">
        <div className="brand">
          Check<span className="brand-accent">First</span>
          <span className="sparkle sparkle-1" aria-hidden="true" />
          <span className="sparkle sparkle-2" aria-hidden="true" />
          <span className="sparkle sparkle-3" aria-hidden="true" />
          <span className="sparkle sparkle-4" aria-hidden="true" />
        </div>
        <p className="tagline">{s.appTagline}</p>
        <div className="header-meta">
          <span className="pill">
            <span className="live-dot" aria-hidden="true" />
            SLAY HACKS 2026
          </span>
          <select
            className="lang-select"
            value={lang}
            onChange={(e) => setLang(e.target.value as Lang)}
            aria-label={s.langLabel}
          >
            {LANGS.map((l) => (
              <option key={l} value={l}>
                {LANG_NAMES[l]}
              </option>
            ))}
          </select>
          <button type="button" className="about-btn" onClick={() => setAboutOpen(true)}>
            {s.aboutButton}
          </button>
        </div>
      </header>

      <nav className="tabs" role="tablist" aria-label="CheckFirst features">
        {TABS.map((t) => (
          <button
            key={t.id}
            id={`tab-${t.id}`}
            role="tab"
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            className={tab === t.id ? 'active' : ''}
            onKeyDown={onTabKeyDown}
            onClick={() => setTab(t.id)}
          >
            <span className="tab-icon">{ICONS[t.id]}</span>
            {/* Tab labels are all plain strings in the dict; the cast keeps
                the union of every dict value (strings, arrays, functions)
                from leaking into the JSX. */}
            <span className="tab-label">{s[TAB_LABEL_KEYS[t.id]] as string}</span>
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
            autoRun={share?.kind === 'token' ? share.value : undefined}
            modeRequest={modeRequest}
            checkRequest={checkRequest}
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
            autoRun={share?.kind === 'link' ? share.value : undefined}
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

        <section
          role="tabpanel"
          id="panel-learn"
          aria-labelledby="tab-learn"
          hidden={tab !== 'learn'}
        >
          <LearnTab
            onOpenTab={(next, mode) => {
              setTab(next);
              if (mode != null) {
                setModeRequest((prev) => ({ mode, seq: (prev?.seq ?? 0) + 1 }));
              }
            }}
          />
        </section>

        <section
          role="tabpanel"
          id="panel-explore"
          aria-labelledby="tab-explore"
          hidden={tab !== 'explore'}
        >
          <ExploreTab
            active={tab === 'explore'}
            onCheck={(value) => {
              setCheckRequest((prev) => ({ value, seq: (prev?.seq ?? 0) + 1 }));
              setTab('token');
            }}
          />
        </section>
      </main>

      <footer className="footer">
        <p>
          <strong>{s.footerVersion}</strong>
        </p>
        <p>{s.footerSources}</p>
        <p>{s.footerDisclaimer}</p>
        <p>
          <button type="button" className="link-btn" onClick={() => setAboutOpen(true)}>
            {s.footerAbout}
          </button>
        </p>
      </footer>

      <AboutSheet open={aboutOpen} onClose={() => setAboutOpen(false)} />
    </div>
  );
}

export default function App() {
  return (
    <LangProvider>
      <Shell />
    </LangProvider>
  );
}
