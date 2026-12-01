import { useState } from 'react';
import { checkLink, type LinkCheck } from '../lib/linkcheck';
import { explainLink, type AIExplanation } from '../lib/ai';
import { copyText } from '../lib/clipboard';
import { clearRecent, loadRecent, pushRecent, type RecentItem } from '../lib/recent';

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
  onResult,
  onMakeContent,
}: {
  onResult: (check: LinkCheck) => void;
  onMakeContent: () => void;
}) {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [emptyHint, setEmptyHint] = useState(false);
  const [check, setCheck] = useState<LinkCheck | null>(null);
  const [explanation, setExplanation] = useState<AIExplanation | null>(null);
  const [copied, setCopied] = useState(false);
  const [recents, setRecents] = useState<RecentItem[]>(() => loadRecent('link'));

  async function run(value?: string) {
    const v = (value ?? input).trim();
    if (v === '') {
      setEmptyHint(true);
      return;
    }
    setEmptyHint(false);
    setInput(v);
    setLoading(true);
    setError(null);
    setCheck(null);
    setExplanation(null);
    setCopied(false);
    try {
      const result = checkLink(v);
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
      const exp = await explainLink(result);
      setExplanation(exp);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setLoading(false);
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
          placeholder="Example: https://airdrop-solana-free.xyz/claim"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
        />
        <button className="btn" disabled={loading} onClick={() => void run()}>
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
          it — e.g. <span className="mono">[solana.com](https://scammer.xyz)</span> — so a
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
          <div className="score-meta">
            <div className="name" style={{ wordBreak: 'break-all' }}>
              {check.host}
            </div>
            <div className="sub">Heuristic risk score: {check.riskScore}/100</div>
            <span className={`badge ${verdictClass(check.verdict)}`}>{check.verdict}</span>
          </div>

          <div style={{ marginTop: 14 }}>
            <div className="bar-track">
              <div
                className={`bar-fill ${check.verdict === 'Safe' ? 'good' : check.verdict === 'Caution' ? 'warn' : 'bad'}`}
                style={{ width: `${check.riskScore}%` }}
              />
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
            loading && (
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
            <button className="btn" onClick={onMakeContent}>
              Make Content →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
