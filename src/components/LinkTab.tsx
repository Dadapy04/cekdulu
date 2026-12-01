import { useEffect, useRef, useState } from 'react';
import { checkLink, type LinkCheck } from '../lib/linkcheck';
import { explainLink, type AIExplanation } from '../lib/ai';
import { copyText } from '../lib/clipboard';
import { buildShareUrl } from '../lib/share';
import { clearRecent, loadRecent, pushRecent, type RecentItem } from '../lib/recent';
import ScoreRing from './ScoreRing';

const FAKE_AIRDROP = 'https://airdrop-solana-free.xyz/claim';
const SAFE_SITE = 'https://solana.com';

function verdictClass(v: LinkCheck['verdict']): string {
  return v === 'Safe' ? 'safe' : v === 'Caution' ? 'caution' : 'risk';
}

/** The address check itself runs in the browser and cannot fail on the
 *  network — only an unexpected runtime error reaches this. */
function friendlyError(err: unknown): string {
  const msg = err instanceof Error ? err.message : '';
  return msg !== '' ? msg : 'Check failed. Please try again.';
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
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [emptyHint, setEmptyHint] = useState(false);
  const [check, setCheck] = useState<LinkCheck | null>(null);
  const [explanation, setExplanation] = useState<AIExplanation | null>(null);
  const [explaining, setExplaining] = useState(false);
  const [copied, setCopied] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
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
    setCopied(false);
    setLinkCopied(false);
    try {
      const result = checkLink(v);
      if (runId.current !== id) return;
      setCheck(result);
      onResult(result);
      setRecents(
        pushRecent({
          kind: 'link',
          input: v,
          label: result.host,
          verdict: result.verdict,
          score: result.riskScore,
          at: result.checkedAt,
        }),
      );
      // The address check itself is instant; only the explanation can be
      // slow, so the form unlocks as soon as the verdict is on screen.
      setLoading(false);
      setExplaining(true);
      const exp = await explainLink(result);
      if (runId.current !== id) return;
      setExplanation(exp);
    } catch (err) {
      if (runId.current !== id) return;
      setError(friendlyError(err));
    } finally {
      if (runId.current === id) {
        setLoading(false);
        setExplaining(false);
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
        <h2>Check Link</h2>
        <p className="hint">
          Paste any link before you click it. This check looks at the address pattern —
          lookalike domains, shorteners, IPs, fake brand words. It is a heuristic, not a
          security vendor verdict.
        </p>
        <label htmlFor="link-input">Link</label>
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
          placeholder="Example: https://airdrop-solana-free.xyz/claim"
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
          {loading ? 'Checking…' : 'Check Link'}
        </button>
        <div className="btn-row">
          <button className="btn secondary" disabled={loading} onClick={() => void run(FAKE_AIRDROP)}>
            Try: fake airdrop
          </button>
          <button className="btn secondary" disabled={loading} onClick={() => void run(SAFE_SITE)}>
            Try: solana.com
          </button>
        </div>
        {emptyHint && <p className="warn-hint">Paste a link first.</p>}
        {error != null && <div className="error">{error}</div>}
        <p className="hint" style={{ marginTop: 12 }}>
          Tip: if the link came from a chat or DM, also paste the display text shown with
          it — e.g. <span className="mono">[solana.com](https://scam.xyz)</span> — so a
          mismatch between the text and the real destination gets caught.
        </p>

        {recents.length > 0 && (
          <div className="recents">
            <div className="recents-head">
              <span>Recent checks</span>
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  clearRecent('link');
                  setRecents([]);
                }}
              >
                Clear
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
              ariaLabel={`Risk score ${check.riskScore} out of 100`}
            />
            <div className="score-meta">
              <div className="name host-name">{check.host}</div>
              <div className="sub">
                <span>Heuristic risk score</span>
              </div>
              <span className={`badge ${verdictClass(check.verdict)}`}>{check.verdict}</span>
            </div>
          </div>

          {check.flags.length === 0 ? (
            <p className="hint" style={{ marginTop: 14 }}>
              No suspicious traits found in this address. Stay careful: the page
              behind the link is not checked.
            </p>
          ) : (
            <>
              <h3>Findings ({check.flags.length})</h3>
              <ul className="flags">
                {check.flags.map((f) => (
                  <li key={f.label} className={`flag-item ${f.level}`}>
                    <span className={`flag-label ${f.level}`}>
                      {f.level === 'high' ? 'Danger' : f.level === 'medium' ? 'Caution' : 'Note'} — {f.label}
                    </span>
                    {f.detail}
                  </li>
                ))}
              </ul>
            </>
          )}

          {explanation != null ? (
            <>
              <h3>
                Explanation{' '}
                <span className={`badge ${explanation.source === 'ai' ? 'ai' : 'template'}`}>
                  {explanation.source === 'ai' ? 'AI' : 'Template'}
                </span>
              </h3>
              <p className="explain">{explanation.text}</p>
            </>
          ) : (
            explaining && (
              <p className="loading" role="status">
                Writing the explanation…
              </p>
            )
          )}

          <p className="hint" style={{ marginTop: 14 }}>
            Checked{' '}
            {new Date(check.checkedAt).toLocaleTimeString('en-US', {
              hour: '2-digit',
              minute: '2-digit',
            })}{' '}
            · the page behind the link is never opened.
          </p>

          <div className="btn-row">
            <button className="btn secondary" onClick={() => void copySummary()}>
              {copied ? 'Copied' : 'Copy summary'}
            </button>
            <button className="btn secondary" onClick={() => void copyShareLink()}>
              {linkCopied ? 'Link copied' : 'Copy share link'}
            </button>
          </div>
          <button className="btn" onClick={onMakeContent}>
            Make Content →
          </button>
        </div>
      )}
    </div>
  );
}
