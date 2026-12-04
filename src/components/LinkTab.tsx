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
      setExplaining(true);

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
      // destination from the live fetch is passed with the check.
      const exp = await explainLink(final, live != null ? hostOf(live.finalUrl) : null);
      if (runId.current !== id) return;
      setExplanation(exp);
    } catch (err) {
      if (runId.current !== id) return;
      setError(friendlyError(err));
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
        <h2>Check Link</h2>
        <p className="hint">
          Paste any link before you click it. The address pattern is checked here —
          lookalike domains, shorteners, IPs, fake brand words — then the Worker fetches
          it for its redirects, final domain and HTTP status. Not a security vendor
          verdict.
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
        <button className="btn secondary" disabled={loading} onClick={showDemo}>
          Demo: an example link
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
              {demo && (
                <span className="badge neutral">Demo data — not a live check</span>
              )}
            </div>
          </div>

          {check.flags.length === 0 ? (
            <p className="hint" style={{ marginTop: 14 }}>
              No suspicious traits found in this address. Stay careful: only the address and
              its redirects were looked at — the page itself was never rendered.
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

          {(check.drainRisk || check.verdict === 'High Risk') && (
            <>
              <h3>How a drainer empties a wallet</h3>
              <ol className="next-steps">
                <li className="next-step high">
                  <span className="step-action">It gets you to connect</span>
                  <span className="step-because">
                    The page looks like a wallet, an airdrop or a &quot;verify&quot; step, and asks
                    you to connect yours to continue.
                  </span>
                </li>
                <li className="next-step high">
                  <span className="step-action">It asks you to sign one approval</span>
                  <span className="step-because">
                    That single signature is permission to move your tokens. After it, nothing
                    else is required from you.
                  </span>
                </li>
                <li className="next-step high">
                  <span className="step-action">It takes the balance later</span>
                  <span className="step-because">
                    Often days later, when the wallet looks quiet. SOL, tokens and NFTs can go in
                    one transaction, and nobody can reverse it.
                  </span>
                </li>
              </ol>
              <h3>What to do now</h3>
              <ul className="reasons">
                <li>Do not open this link. If you need the site, type its real address yourself.</li>
                <li>
                  Never type a recovery phrase anywhere — no app, wallet or support agent ever
                  needs it.
                </li>
                <li>
                  If you already connected: revoke that site in your wallet app&apos;s
                  connected-apps list, then move your funds to a new wallet.
                </li>
              </ul>
            </>
          )}

          {fetching && (
            <p className="loading" role="status">
              Checking the live page…
            </p>
          )}

          {evidence != null && (
            <>
              <h3>Live fetch</h3>
              <p className="hint" style={{ marginBottom: 0 }}>
                HTTP {evidence.status}
                {evidence.redirectChain.length === 0
                  ? ' · no redirects'
                  : ` · ${evidence.redirectChain.length} redirect${evidence.redirectChain.length === 1 ? '' : 's'}`}
                <br />
                Final destination: <span className="mono">{evidence.finalUrl}</span>
              </p>
            </>
          )}

          {fetchFailed && (
            <p className="fetch-note">
              Live fetch unavailable — this verdict comes from the address pattern only.
            </p>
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
              {explanation.note != null && (
                <p className="fetch-note">{explanation.note}</p>
              )}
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
            · the page is fetched server-side for its redirects and status, never in
            your browser.
          </p>

          <div className="btn-row">
            <button className="btn secondary" onClick={() => void copySummary()}>
              {copied ? 'Copied' : 'Copy summary'}
            </button>
            <button className="btn secondary" onClick={() => void copyShareLink()}>
              {linkCopied ? 'Link copied' : 'Copy share link'}
            </button>
          </div>
          <button
            className="btn secondary"
            onClick={() => {
              if (check == null) return;
              setImageFailed(!downloadShareCard(linkCardModel(check)));
            }}
          >
            Download share image
          </button>
          {imageFailed && (
            <p className="fetch-note">
              This browser could not draw the image. A screenshot still works.
            </p>
          )}
          <button className="btn" onClick={onMakeContent}>
            Make Content →
          </button>
        </div>
      )}
    </div>
  );
}
