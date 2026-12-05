import { useEffect, useRef, useState } from 'react';
import { checkLink, type LinkCheck } from '../lib/linkcheck';
import { explainLink, templateExplainLink, type AIExplanation } from '../lib/ai';
import { DEMO_LINK } from '../lib/demodata';
import {
  applyEvidence,
  fetchLinkEvidence,
  hostOf,
  type LinkEvidence,
} from '../lib/linkevidence';
import { linkCardModel } from '../lib/sharecard';
import { downloadShareCard } from '../lib/sharecardimage';
import { copyText } from '../lib/clipboard';
import { buildShareUrl } from '../lib/share';
import { clearRecent, loadRecent, pushRecent, type RecentItem } from '../lib/recent';
import ScoreRing from './ScoreRing';
import { useLang } from '../lib/language';
import { LOCALES, type Dict } from '../lib/i18n';

const FAKE_AIRDROP = 'https://airdrop-solana-free.xyz/claim';
const SAFE_SITE = 'https://solana.com';

function verdictClass(v: LinkCheck['verdict']): string {
  return v === 'Safe' ? 'safe' : v === 'Caution' ? 'caution' : 'risk';
}

/** The address check itself runs in the browser and cannot fail on the
 *  network — only an unexpected runtime error reaches this. */
function friendlyError(err: unknown, s: Dict): string {
  const msg = err instanceof Error ? err.message : '';
  return msg !== '' ? msg : s.linkErrorGeneric;
}

export default function LinkTab({
  autoRun,
  onResult,
  onMakeContent,
}: {
  /** Input from a shared link; when set, it is checked once on load. */
  autoRun?: string;
  onResult: (check: LinkCheck) => void;
  onMakeContent: () => void;
}) {
  const { s, lang } = useLang();
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [emptyHint, setEmptyHint] = useState(false);
  const [check, setCheck] = useState<LinkCheck | null>(null);
  const [demo, setDemo] = useState(false);
  const [explanation, setExplanation] = useState<AIExplanation | null>(null);
  const [explaining, setExplaining] = useState(false);
  // Live evidence from the Worker: where the link really ends up.
  const [evidence, setEvidence] = useState<LinkEvidence | null>(null);
  const [fetching, setFetching] = useState(false);
  const [fetchFailed, setFetchFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const [recents, setRecents] = useState<RecentItem[]>(() => loadRecent('link'));
  // Only the newest run may write to the UI (see TokenTab.run).
  const runId = useRef(0);
  const autoStarted = useRef(false);

  // Opening a shared link checks that address once (heuristic only — the
  // page behind it is never opened). The ref keeps React's development
  // double-mount from running it twice.
  useEffect(() => {
    if (autoStarted.current || autoRun == null) return;
    autoStarted.current = true;
    void run(autoRun);
  }, []);

  /** Show the example link check. It is labelled "Demo data" and never written
   *  to the recent checks, so it cannot pass for a live check. */
  function showDemo() {
    ++runId.current;
    setEmptyHint(false);
    setInput(DEMO_LINK.url);
    setLoading(false);
    setExplaining(false);
    setFetching(false);
    setFetchFailed(false);
    setError(null);
    setEvidence(null);
    setCheck(DEMO_LINK);
    setExplanation({ text: templateExplainLink(DEMO_LINK), source: 'template' });
    setDemo(true);
    // The demo is a real check on screen, so Make Content must use it —
    // not whatever check ran before — and stale Copied labels go away.
    onResult(DEMO_LINK);
    setCopied(false);
    setLinkCopied(false);
    setImageFailed(false);
  }

  async function run(value?: string) {
    const v = (value ?? input).trim();
    if (v === '') {
      setEmptyHint(true);
      return;
    }
    const id = ++runId.current;
    setEmptyHint(false);
    setInput(v);
    setLoading(true);
    setExplaining(false);
    setError(null);
    setCheck(null);
    setExplanation(null);
    setEvidence(null);
    setFetching(false);
    setFetchFailed(false);
    // A real check replaces the example link.
    setDemo(false);
    setCopied(false);
    setLinkCopied(false);
    try {
      const base = checkLink(v);
      if (runId.current !== id) return;
      // The address verdict is shown first: it never waits for the network.
      setCheck(base);
      onResult(base);
      setLoading(false);

      // Then the live evidence — redirects, final domain, HTTP status. It can
      // raise the risk, never lower it, and a failure only adds a note.
      setFetching(true);
      const live = await fetchLinkEvidence(base.url);
      if (runId.current !== id) return;
      setFetching(false);
      let final = base;
      if (live != null) {
        final = applyEvidence(base, live);
        setEvidence(live);
        setCheck(final);
        onResult(final);
      } else {
        setFetchFailed(true);
      }

      setRecents(
        pushRecent({
          kind: 'link',
          input: v,
          label: final.host,
          verdict: final.verdict,
          score: final.riskScore,
          at: final.checkedAt,
        }),
      );

      // The explanation must name where the link really ends up, so the
      // destination from the live fetch is passed with the check. Only now
      // does the explanation start — showing "Writing…" during the fetch
      // above would claim work that has not begun.
      setExplaining(true);
      const exp = await explainLink(final, live != null ? hostOf(live.finalUrl) : null);
      if (runId.current !== id) return;
      setExplanation(exp);
    } catch (err) {
      if (runId.current !== id) return;
      setError(friendlyError(err, s));
    } finally {
      if (runId.current === id) {
        setLoading(false);
        setExplaining(false);
        setFetching(false);
      }
    }
  }

  async function copySummary() {
    if (check == null) return;
    const lines = [
      `CheckFirst — ${check.host}`,
      `Risk ${check.riskScore}/100 · ${check.verdict}`,
      ...(check.flags.length > 0
        ? [`Findings: ${check.flags.slice(0, 3).map((f) => f.detail).join(' ')}`]
        : ['No suspicious traits found in the address pattern.']),
      'Heuristic check, not a security vendor verdict.',
    ];
    if (await copyText(lines.join('\n'))) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    }
  }

  async function copyShareLink() {
    if (check == null) return;
    const base = `${window.location.origin}${window.location.pathname}`;
    if (await copyText(buildShareUrl(base, 'link', check.url))) {
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 2200);
    }
  }

  return (
    <div>
      <div className="card">
        <h2>{s.linkTitle}</h2>
        <p className="hint">{s.linkHint}</p>
        <label htmlFor="link-input">{s.linkInputLabel}</label>
        <textarea
          id="link-input"
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            if (emptyHint) setEmptyHint(false);
          }}
          onKeyDown={(e) => {
            // Enter checks the link; Shift+Enter still adds a line for
            // pasting display text on a second line.
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void run();
            }
          }}
          placeholder={s.linkPlaceholder}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
        />
        <button
          className="btn"
          disabled={loading}
          aria-busy={loading}
          onClick={() => void run()}
        >
          {loading ? s.linkChecking : s.linkCheckButton}
        </button>
        <button className="btn secondary" disabled={loading} onClick={showDemo}>
          {s.linkDemoButton}
        </button>
        <div className="btn-row">
          <button className="btn secondary" disabled={loading} onClick={() => void run(FAKE_AIRDROP)}>
            {s.linkTryFake}
          </button>
          <button className="btn secondary" disabled={loading} onClick={() => void run(SAFE_SITE)}>
            {s.linkTrySafe}
          </button>
        </div>
        {emptyHint && <p className="warn-hint">{s.linkEmptyHint}</p>}
        {error != null && <div className="error">{error}</div>}
        <p className="hint" style={{ marginTop: 12 }}>
          {s.linkTipStart}<span className="mono">[solana.com](https://scam.xyz)</span>{s.linkTipEnd}
        </p>

        {recents.length > 0 && (
          <div className="recents">
            <div className="recents-head">
              <span>{s.recentTitle}</span>
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  clearRecent('link');
                  setRecents([]);
                }}
              >
                {s.recentClear}
              </button>
            </div>
            <div className="chips">
              {recents.map((r) => (
                <button
                  key={r.input}
                  type="button"
                  className="chip chip-btn"
                  disabled={loading}
                  onClick={() => void run(r.input)}
                  title={r.input}
                >
                  <span
                    className={`dot ${r.verdict === 'Safe' ? 'safe' : r.verdict === 'Caution' ? 'caution' : 'risk'}`}
                    aria-hidden="true"
                  />
                  <span className="chip-label">{r.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {check != null && (
        <div className={`card result ${verdictClass(check.verdict)}`} aria-live="polite">
          <div className="score-wrap">
            <ScoreRing
              score={check.riskScore}
              verdict={check.verdict}
              ariaLabel={s.linkRiskAria(check.riskScore)}
            />
            <div className="score-meta">
              <div className="name host-name">{check.host}</div>
              <div className="sub">
                <span>{s.linkRiskScore}</span>
              </div>
              <span className={`badge ${verdictClass(check.verdict)}`}>{check.verdict}</span>
              {demo && (
                <span className="badge neutral">{s.demoLabel}</span>
              )}
            </div>
          </div>

          {check.flags.length === 0 ? (
            <p className="hint" style={{ marginTop: 14 }}>
              {s.linkNoFlags}
            </p>
          ) : (
            <>
              <h3>{s.linkFindings(check.flags.length)}</h3>
              <ul className="flags">
                {check.flags.map((f) => (
                  <li key={f.label} className={`flag-item ${f.level}`}>
                    <span className={`flag-label ${f.level}`}>
                      {f.level === 'high' ? s.linkFlagDanger : f.level === 'medium' ? s.linkFlagCaution : s.linkFlagNote} — {f.label}
                    </span>
                    {f.detail}
                  </li>
                ))}
              </ul>
            </>
          )}

          {/* The drainer steps assume a drainer pattern, so they show only
              when one was found. "What to do now" shows for any High Risk
              verdict — but the revoke step only when a wallet may have been
              connected, i.e. a drainer pattern. */}
          {check.drainRisk && (
            <>
              <h3>{s.linkDrainerTitle}</h3>
              <ol className="next-steps">
                <li className="next-step high">
                  <span className="step-action">{s.linkDrainerStep1a}</span>
                  <span className="step-because">{s.linkDrainerStep1b}</span>
                </li>
                <li className="next-step high">
                  <span className="step-action">{s.linkDrainerStep2a}</span>
                  <span className="step-because">{s.linkDrainerStep2b}</span>
                </li>
                <li className="next-step high">
                  <span className="step-action">{s.linkDrainerStep3a}</span>
                  <span className="step-because">{s.linkDrainerStep3b}</span>
                </li>
              </ol>
            </>
          )}

          {(check.drainRisk || check.verdict === 'High Risk') && (
            <>
              <h3>{s.linkDoNow}</h3>
              <ul className="reasons">
                <li>{s.linkDo1}</li>
                <li>{s.linkDo2}</li>
                {check.drainRisk && <li>{s.linkDo3}</li>}
              </ul>
            </>
          )}

          {fetching && (
            <p className="loading" role="status">
              {s.linkFetching}
            </p>
          )}

          {evidence != null && (
            <>
              <h3>{s.linkLiveFetch}</h3>
              <p className="hint" style={{ marginBottom: 0 }}>
                {s.linkFetchLine(evidence.status, evidence.redirectChain.length)}
                <br />
                {s.linkFinalDestination} <span className="mono">{evidence.finalUrl}</span>
              </p>
            </>
          )}

          {fetchFailed && (
            <p className="fetch-note">{s.linkFetchFailed}</p>
          )}

          {explanation != null ? (
            <>
              <h3>
                {s.linkExplanation}{' '}
                <span className={`badge ${explanation.source === 'ai' ? 'ai' : 'template'}`}>
                  {explanation.source === 'ai' ? 'AI' : 'Template'}
                </span>
              </h3>
              <p className="explain">{explanation.text}</p>
              {explanation.note != null && (
                <p className="fetch-note">{explanation.note}</p>
              )}
            </>
          ) : (
            explaining && (
              <p className="loading" role="status">
                {s.linkExplaining}
              </p>
            )
          )}

          <p className="hint" style={{ marginTop: 14 }}>
            {s.linkCheckedAt(
              new Date(check.checkedAt).toLocaleTimeString(LOCALES[lang], {
                hour: '2-digit',
                minute: '2-digit',
              }),
            )}
          </p>

          <div className="btn-row">
            <button className="btn secondary" onClick={() => void copySummary()}>
              {copied ? s.linkCopied : s.linkCopySummary}
            </button>
            <button className="btn secondary" onClick={() => void copyShareLink()}>
              {linkCopied ? s.linkLinkCopied : s.linkCopyLink}
            </button>
          </div>
          <button
            className="btn secondary"
            onClick={() => {
              if (check == null) return;
              setImageFailed(!downloadShareCard(linkCardModel(check)));
            }}
          >
            {s.linkDownloadImage}
          </button>
          {imageFailed && (
            <p className="fetch-note">{s.linkImageFailed}</p>
          )}
          <button className="btn" onClick={onMakeContent}>
            {s.linkMakeContent}
          </button>
        </div>
      )}
    </div>
  );
}
