import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { extractMints } from '../lib/mintinput';
import { probeInput, type Probe } from '../lib/probe';
import { scanWallet, WalletReadError, type WalletReport } from '../lib/walletcheck';
import { DEMO_WALLET } from '../lib/demodata';
import { fmtUsd } from '../lib/format';
import { fmtTokens } from '../lib/sellquote';
import { copyText } from '../lib/clipboard';
import ScoreRing from './ScoreRing';

const TONES: Record<string, string> = {
  Safe: 'safe',
  Caution: 'caution',
  'High Risk': 'risk',
};

function tone(verdict: string | null): string {
  return verdict != null ? TONES[verdict] ?? 'neutral' : 'neutral';
}

function short(address: string): string {
  return address.length > 10 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address;
}

/** A wallet can hold dozens of tokens; the list shows the ones worth money. */
const HOLDING_ROWS = 20;

/** The pill for the drain risk: an approval that was really found, an account
 *  another address can close, or an unverified read — never "approval active"
 *  when none was found. Null when the check found nothing to say. */
function drainBadge(drain: WalletReport['drain']): { label: string; tone: string } | null {
  if (drain.approvals.length > 0) {
    return {
      label: drain.level === 'high' ? 'An approval can empty it' : 'Approval active',
      tone: drain.level === 'high' ? 'risk' : 'caution',
    };
  }
  // A closable account is a drain risk on its own, with no approval at all:
  // without this pill the card said "high" in the text but showed no badge.
  if (drain.closable > 0) {
    return { label: 'Another address can close an account', tone: 'risk' };
  }
  if (drain.unverified > 0) return { label: 'Approvals unverified', tone: 'caution' };
  return null;
}

/** A token with no ticker on DexScreener comes back as "???", which is not a
 *  name: the address stands alone instead. */
function tickerOf(symbol: string | null | undefined): string | null {
  return symbol != null && symbol !== '???' ? symbol : null;
}

/** Check a whole wallet: every token it holds, the largest ones scored with
 *  the same token check, and one verdict for the wallet. */
export default function WalletCheck({ onOpenToken }: { onOpenToken: (mint: string) => void }) {
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<{
    done: number;
    total: number;
    mint: string | null;
  } | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [report, setReport] = useState<WalletReport | null>(null);
  const [demo, setDemo] = useState(false);
  const [copied, setCopied] = useState(false);
  /** One short line per route that refused the wallet read, for "Why?". */
  const [details, setDetails] = useState<string[]>([]);
  // Debounced, network-free read of the box: "no address in this text" beats
  // a failed request two seconds later.
  const [hint, setHint] = useState<Probe | null>(null);
  const [emptyHint, setEmptyHint] = useState(false);
  // Only the newest run may write to the UI, and it can be stopped: a check
  // that looks stuck must have a way out, not just a spinner.
  const runId = useRef(0);
  const ctrlRef = useRef<AbortController | null>(null);
  const startedRef = useRef(0);

  useEffect(() => {
    const text = input.trim();
    if (text === '') {
      setHint(null);
      return;
    }
    const timer = window.setTimeout(() => setHint(probeInput(text, 'wallet')), 250);
    return () => window.clearTimeout(timer);
  }, [input]);

  // A visible clock is the difference between "working" and "frozen".
  useEffect(() => {
    if (!busy) return;
    const id = window.setInterval(
      () => setElapsed(Math.round((Date.now() - startedRef.current) / 1000)),
      1000,
    );
    return () => window.clearInterval(id);
  }, [busy]);

  // Switching away must not leave a check running for nobody.
  useEffect(() => () => ctrlRef.current?.abort(), []);

  async function run(value: string, fresh = false) {
    const address = extractMints(value)[0];
    if (address == null) {
      setEmptyHint(true);
      return;
    }
    const id = runId.current + 1;
    runId.current = id;
    ctrlRef.current?.abort();
    const ctrl = new AbortController();
    ctrlRef.current = ctrl;
    setEmptyHint(false);
    setError(null);
    setDetails([]);
    setReport(null);
    setCopied(false);
    // A real check replaces the example wallet.
    setDemo(false);
    setProgress({ done: 0, total: 0, mint: null });
    startedRef.current = Date.now();
    setElapsed(0);
    setBusy(true);
    try {
      const found = await scanWallet(address, {
        signal: ctrl.signal,
        fresh,
        onProgress: (done, total, mint) => {
          if (runId.current === id) setProgress({ done, total, mint });
        },
      });
      if (runId.current !== id) return;
      setReport(found);
    } catch (err) {
      if (runId.current !== id) return;
      setDetails(err instanceof WalletReadError ? err.details : []);
      setError(
        err instanceof Error && err.message !== ''
          ? err.message
          : 'The wallet could not be read. Check the address and try again.',
      );
    } finally {
      if (runId.current === id) {
        setBusy(false);
        setProgress(null);
        ctrlRef.current = null;
      }
    }
  }

  function stop() {
    ctrlRef.current?.abort();
  }

  /** Show the example wallet. It is labelled "Demo data" and is never written
   *  to the recent checks, so it cannot pass for a live read. */
  function showDemo() {
    ++runId.current;
    ctrlRef.current?.abort();
    ctrlRef.current = null;
    setEmptyHint(false);
    setError(null);
    setDetails([]);
    setBusy(false);
    setProgress(null);
    setReport(DEMO_WALLET);
    setDemo(true);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing || busy) return;
    void run(input);
  }

  /** The same plain text the token check copies: the wallet, its verdict, and
   *  the per-token rows behind that verdict. */
  async function copySummary() {
    if (report == null) return;
    const s = report.summary;
    const scored = report.rows.filter((row) => row.score != null).length;
    const lines = [
      `CheckFirst — wallet ${report.address}`,
      s.score != null && s.verdict != null
        ? `Wallet score ${s.score}/100 · ${s.verdict}`
        : 'No holding could be scored',
      `${scored} of ${report.holdings.length} tokens scored · Safe ${s.counts.safe} · Caution ${s.counts.caution} · High risk ${s.counts.risk}`,
      ...(report.drain.level !== 'none' ? [`Drain risk: ${report.drain.summary}`] : []),
      ...(s.worst != null
        ? [
            `Weakest holding: ${tickerOf(s.worst.symbol) ?? short(s.worst.mint)} at ${s.worst.score}/100`,
          ]
        : []),
      ...report.notes.map((note) => `Note: ${note}`),
      'Each row uses the same score model as Check Token. Not financial advice.',
    ];
    if (await copyText(lines.join('\n'))) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    }
  }

  const checkingMint = progress != null ? progress.mint : null;
  const drainPill = report != null ? drainBadge(report.drain) : null;
  const progressLabel =
    progress != null && progress.total > 0
      ? `Checking the largest holding ${Math.min(progress.done + 1, progress.total)} of ${
          progress.total
        }${checkingMint != null ? ` · ${short(checkingMint)}` : ''}`
      : 'Reading the wallet';

  return (
    <>
      <div className="card">
        <h2>Check a Wallet</h2>
        <p className="hint">
          Paste a Solana wallet address. Every token it holds is listed, the largest five
          are scored with the same token check, approvals that could drain it are
          flagged, and the wallet gets one overall verdict.
        </p>
        <label htmlFor="wallet-input">Wallet address</label>
        <input
          id="wallet-input"
          type="text"
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            if (emptyHint) setEmptyHint(false);
          }}
          onKeyDown={onKeyDown}
          placeholder="Example: 5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
        />
        <button className="btn" disabled={busy} aria-busy={busy} onClick={() => void run(input)}>
          {busy ? 'Checking…' : 'Check Wallet'}
        </button>
        <button className="btn secondary" disabled={busy} onClick={showDemo}>
          Demo: an example wallet
        </button>
        {emptyHint && <p className="warn-hint">Paste a wallet address first.</p>}
        {hint != null && hint.kind !== 'empty' && hint.kind !== 'no-address' && (
          <p className="hint" style={{ marginTop: 8, marginBottom: 0 }}>
            {hint.hint}
          </p>
        )}
        {hint != null && hint.kind === 'no-address' && (
          <p className="warn-hint">{hint.hint}</p>
        )}
        {error != null && (
          <>
            <div className="error">{error}</div>
            {details.length > 0 && (
              <p className="fetch-note">Why: {details.join(' · ')}</p>
            )}
            <button className="btn secondary" disabled={busy} onClick={() => void run(input)}>
              Retry
            </button>
          </>
        )}
        {busy && (
          <>
            <p className="loading" role="status" aria-live="polite">
              {progressLabel} · {elapsed}s
            </p>
            <p className="hint" style={{ margin: '6px 0 0' }}>
              The largest five tokens are checked one at a time. The first check of a
              wallet usually takes 10–40 seconds; a repeat within two minutes is faster.
            </p>
            <button className="btn secondary" onClick={stop}>
              Stop checking
            </button>
          </>
        )}
      </div>

      {report != null && (
        <div className={`card result ${tone(report.summary.verdict)}`} aria-live="polite">
          <div className="score-wrap">
            {report.summary.score != null && report.summary.verdict != null && (
              <ScoreRing
                size={116}
                score={report.summary.score}
                verdict={report.summary.verdict}
                ariaLabel={`Wallet score ${report.summary.score} out of 100`}
              />
            )}
            <div className="score-meta">
              <div className="name">{short(report.address)}</div>
              <div className="sub">
                <span>
                  {report.rows.filter((row) => row.score != null).length} of{' '}
                  {report.holdings.length} tokens scored
                </span>
                {report.summary.totalValueUsd != null && (
                  <span>
                    ≈ {fmtUsd(report.summary.totalValueUsd)} priced
                    {report.summary.basis !== 'value' ? ' on some holdings' : ''}
                  </span>
                )}
              </div>
              {report.summary.verdict != null ? (
                <span className={`badge ${tone(report.summary.verdict)}`}>
                  {report.summary.verdict} · {report.summary.score}/100
                </span>
              ) : (
                <span className="badge neutral">No token could be scored</span>
              )}
              {report.partial && (
                <span className="badge neutral">
                  Partial check — only the tokens read are scored
                </span>
              )}
              {demo && (
                <span className="badge neutral">Demo data — not a live read</span>
              )}
              {drainPill != null && (
                <span className={`badge ${drainPill.tone}`}>{drainPill.label}</span>
              )}
            </div>
          </div>

          {report.summary.totalValueUsd != null && report.summary.basis !== 'value' && (
            <p className="fetch-note">
              That total covers only the holdings with a known price — the verdict
              itself is the plain average of the scored tokens instead.
            </p>
          )}

          <div className="stat-grid">
            <div className="stat">
              <div className="k">Safe</div>
              <div className="v">{report.summary.counts.safe}</div>
            </div>
            <div className="stat">
              <div className="k">Caution</div>
              <div className="v">{report.summary.counts.caution}</div>
            </div>
            <div className="stat">
              <div className="k">High risk</div>
              <div className="v">{report.summary.counts.risk}</div>
            </div>
            <div className="stat">
              <div className="k">Not scored</div>
              <div className="v">{report.summary.counts.unscored}</div>
            </div>
          </div>

          <h3>Can someone else move these tokens?</h3>
          {report.drain.level === 'none' ? (
            <p className="hint" style={{ marginBottom: 8 }}>
              {report.drain.summary} A drainer needs a signature from you first.
            </p>
          ) : (
            <>
              {drainPill != null && (
                <span className={`badge ${drainPill.tone}`}>{drainPill.label}</span>
              )}
              <p className="hint" style={{ marginBottom: 6 }}>
                {report.drain.summary}
              </p>
              {report.drain.approvals.map((approval) => (
                <div className="holder-row" key={approval.mint}>
                  <span>
                    {short(approval.mint)}
                    <br />
                    <span className="mono">→ {short(approval.delegate)}</span>
                  </span>
                  <span>
                    {approval.coversAll
                      ? 'whole balance'
                      : fmtTokens(approval.delegatedAmount)}
                  </span>
                </div>
              ))}
              {report.drain.approvals.length > 0 ? (
                <p className="warn-hint">
                  An approval is how a drainer moves funds without asking you again. Open your
                  wallet app&apos;s connected-apps or approvals list and revoke anything you do
                  not recognise — then move what is left to a new wallet.
                </p>
              ) : report.drain.unverified > 0 ? (
                <p className="warn-hint">
                  Approvals could not be read on {report.drain.unverified} token account
                  {report.drain.unverified === 1 ? '' : 's'}, so this is unverified, not safe.
                  Open your wallet app&apos;s connected-apps or approvals list and check it
                  yourself.
                </p>
              ) : (
                <p className="warn-hint">
                  No approval was found on the token accounts that were read, so the only risk
                  here is the closable account above — open your wallet app and check it
                  yourself.
                </p>
              )}
            </>
          )}

          <h3>Tokens held</h3>
          {report.holdings.slice(0, HOLDING_ROWS).map((holding) => {
            const row = report.rows.find((candidate) => candidate.mint === holding.mint);
            return (
              <button
                type="button"
                className="holder-btn"
                key={holding.mint}
                onClick={() => onOpenToken(holding.mint)}
                title={`Check ${holding.mint}`}
              >
                <span>
                  {tickerOf(row?.symbol) != null ? (
                    <>
                      {tickerOf(row?.symbol)}
                      <br />
                      <span className="mono">{short(holding.mint)}</span>
                    </>
                  ) : (
                    <span className="mono">{short(holding.mint)}</span>
                  )}
                </span>
                <span style={{ textAlign: 'right' }}>
                  {fmtTokens(holding.amount)}
                  <br />
                  <span className={`badge ${tone(row?.verdict ?? null)}`}>
                    {row?.score != null ? `${row.score}/100` : 'not checked'}
                  </span>
                </span>
              </button>
            );
          })}
          {report.holdings.length > HOLDING_ROWS && (
            <p className="fetch-note">
              {report.holdings.length - HOLDING_ROWS} smaller holding
              {report.holdings.length - HOLDING_ROWS === 1 ? ' is' : 's are'} not listed —
              every token above is listed by what it is worth, so these are the smallest
              ones.
            </p>
          )}
          <p className="hint" style={{ marginTop: 8 }}>
            Tap a holding to run the full token check on it.{' '}
            {report.partial
              ? 'This verdict covers only the tokens read so far: a stopped check is not the whole wallet.'
              : report.summary.basis === 'value'
                ? 'The overall verdict is weighted by what each holding is worth.'
                : 'The overall verdict is the plain average of the scored tokens, because prices were not available.'}
          </p>
          <p className="fetch-note">
            Each row uses the same score model as Check Token. To keep this quick, a row is
            scored without the sell test and RugCheck — open the token for those.
          </p>
          {report.summary.worst != null && (
            <p className="warn-hint">
              Weakest holding:{' '}
              {tickerOf(report.summary.worst.symbol) ?? short(report.summary.worst.mint)}{' '}
              at {report.summary.worst.score}/100.
            </p>
          )}
          {report.notes.map((note) => (
            <p className="fetch-note" key={note}>
              {note}
            </p>
          ))}
          <div className="btn-row">
            <button
              className="btn secondary"
              disabled={busy}
              onClick={() => void run(report.address, true)}
            >
              Check live again
            </button>
            <button className="btn secondary" onClick={() => void copySummary()}>
              {copied ? 'Copied' : 'Copy summary'}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
