import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { extractMints } from '../lib/mintinput';
import { probeInput, type Probe } from '../lib/probe';
import { scanWallet, WalletReadError, type WalletReport } from '../lib/walletcheck';
import { DEMO_WALLET } from '../lib/demodata';
import { fmtUsd } from '../lib/format';
import { fmtTokens } from '../lib/sellquote';
import { copyText } from '../lib/clipboard';
import { useLang } from '../lib/language';
import type { Dict } from '../lib/i18n';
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
function drainBadge(drain: WalletReport['drain'], s: Dict): { label: string; tone: string } | null {
  if (drain.approvals.length > 0) {
    return {
      label: drain.level === 'high' ? s.walletBadgeEmpty : s.walletBadgeApproval,
      tone: drain.level === 'high' ? 'risk' : 'caution',
    };
  }
  // A closable account is a drain risk on its own, with no approval at all:
  // without this pill the card said "high" in the text but showed no badge.
  if (drain.closable > 0) {
    return { label: s.walletBadgeClosable, tone: 'risk' };
  }
  if (drain.unverified > 0) return { label: s.walletBadgeUnverified, tone: 'caution' };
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
  const { s } = useLang();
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
          : s.walletReadError,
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
    const summary = report.summary;
    const scored = report.rows.filter((row) => row.score != null).length;
    const lines = [
      `CheckFirst — wallet ${report.address}`,
      summary.score != null && summary.verdict != null
        ? `Wallet score ${summary.score}/100 · ${summary.verdict}`
        : 'No holding could be scored',
      s.walletScored(scored, report.holdings.length) +
        ` · Safe ${summary.counts.safe} · Caution ${summary.counts.caution} · High risk ${summary.counts.risk}`,
      ...(report.drain.level !== 'none' ? [`Drain risk: ${report.drain.summary}`] : []),
      ...(summary.worst != null && summary.worst.score != null
        ? [
            s.walletWeakest(
              tickerOf(summary.worst.symbol) ?? short(summary.worst.mint),
              summary.worst.score,
            ),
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
  const drainPill = report != null ? drainBadge(report.drain, s) : null;
  const progressLabel =
    progress != null && progress.total > 0
      ? s.walletProgressHolding(
          Math.min(progress.done + 1, progress.total),
          progress.total,
          checkingMint != null ? short(checkingMint) : null,
        )
      : s.walletProgressReading;

  return (
    <>
      <div className="card">
        <h2>{s.walletTitle}</h2>
        <p className="hint">
          {s.walletHint}
        </p>
        <label htmlFor="wallet-input">{s.walletInputLabel}</label>
        <input
          id="wallet-input"
          type="text"
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            if (emptyHint) setEmptyHint(false);
          }}
          onKeyDown={onKeyDown}
          placeholder={s.walletPlaceholder}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
        />
        <button className="btn" disabled={busy} aria-busy={busy} onClick={() => void run(input)}>
          {busy ? s.walletChecking : s.walletCheckButton}
        </button>
        <button className="btn secondary" disabled={busy} onClick={showDemo}>
          {s.walletDemoButton}
        </button>
        {emptyHint && <p className="warn-hint">{s.walletEmptyHint}</p>}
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
              {s.walletCheckingNote}
            </p>
            <button className="btn secondary" onClick={stop}>
              {s.walletStop}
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
                  {s.walletScored(
                    report.rows.filter((row) => row.score != null).length,
                    report.holdings.length,
                  )}
                </span>
                {report.summary.totalValueUsd != null && (
                  <span>
                    {s.walletPriced(fmtUsd(report.summary.totalValueUsd))}
                    {report.summary.basis !== 'value' ? s.walletPricedPartial : ''}
                  </span>
                )}
              </div>
              {report.summary.verdict != null ? (
                <span className={`badge ${tone(report.summary.verdict)}`}>
                  {report.summary.verdict} · {report.summary.score}/100
                </span>
              ) : (
                <span className="badge neutral">{s.walletNoScore}</span>
              )}
              {report.partial && (
                <span className="badge neutral">
                  {s.walletPartial}
                </span>
              )}
              {demo && (
                <span className="badge neutral">Demo data — not a live read</span>
              )}
            </div>
          </div>

          {report.summary.totalValueUsd != null && report.summary.basis !== 'value' && (
            <p className="fetch-note">
              {s.walletTotalNote}
            </p>
          )}

          <div className="stat-grid">
            <div className="stat">
              <div className="k">{s.verdictSafe}</div>
              <div className="v">{report.summary.counts.safe}</div>
            </div>
            <div className="stat">
              <div className="k">{s.verdictCaution}</div>
              <div className="v">{report.summary.counts.caution}</div>
            </div>
            <div className="stat">
              <div className="k">{s.walletHighRisk}</div>
              <div className="v">{report.summary.counts.risk}</div>
            </div>
            <div className="stat">
              <div className="k">{s.walletNotScored}</div>
              <div className="v">{report.summary.counts.unscored}</div>
            </div>
          </div>

          <h3>{s.walletDrainTitle}</h3>
          {report.drain.level === 'none' ? (
            <p className="hint" style={{ marginBottom: 8 }}>
              {report.drain.summary}{s.walletDrainNoneSuffix}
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
                    {approval.amountUnknown
                      ? s.walletUnknownAmount
                      : approval.coversAll
                        ? s.walletWholeBalance
                        : fmtTokens(approval.delegatedAmount)}
                  </span>
                </div>
              ))}
              {report.drain.approvals.length > 0 ? (
                <p className="warn-hint">
                  {s.walletRevokeApproval}
                </p>
              ) : report.drain.unverified > 0 ? (
                <p className="warn-hint">
                  {s.walletRevokeUnverified(report.drain.unverified)}
                </p>
              ) : (
                <p className="warn-hint">
                  {s.walletRevokeClosable}
                </p>
              )}
            </>
          )}

          {/* A Token-2022 Permanent Delegate is a drain vector no approval
              shows: the mint can move or burn the balance without any
              signature from you. It is named here even when no approval
              was found, so a clean approvals read never hides it. */}
          {report.rows.some((row) => row.token2022?.found.includes('Permanent Delegate')) && (
            <p className="warn-hint">
              {s.walletDrainDelegate(
                report.rows
                  .filter((row) => row.token2022?.found.includes('Permanent Delegate'))
                  .map((row) => tickerOf(row.symbol) ?? short(row.mint))
                  .join(', '),
              )}
            </p>
          )}

          <h3>{s.walletTokensHeld}</h3>
          {report.holdings.slice(0, HOLDING_ROWS).map((holding) => {
            const row = report.rows.find((candidate) => candidate.mint === holding.mint);
            return (
              <button
                type="button"
                className="holder-btn"
                key={holding.mint}
                onClick={() => onOpenToken(holding.mint)}
                title={`Check ${holding.mint}${
                  row?.token2022?.found.includes('Permanent Delegate')
                    ? ' · Token-2022 Permanent Delegate — a third party can move this balance'
                    : ''
                }`}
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
                  {row?.token2022?.found.includes('Permanent Delegate') && (
                    <>
                      <br />
                      <span style={{ color: 'var(--amber)', fontSize: 12 }}>
                        {s.walletDelegateRow}
                      </span>
                    </>
                  )}
                </span>
                <span style={{ textAlign: 'right' }}>
                  {fmtTokens(holding.amount)}
                  <br />
                  <span className={`badge ${tone(row?.verdict ?? null)}`}>
                    {row?.score != null ? `${row.score}/100` : s.walletNotChecked}
                  </span>
                </span>
              </button>
            );
          })}
          {report.holdings.length > HOLDING_ROWS && (
            <p className="fetch-note">
              {s.walletMoreHoldings(report.holdings.length - HOLDING_ROWS)}
            </p>
          )}
          <p className="hint" style={{ marginTop: 8 }}>
            {s.walletTapHolding}{' '}
            {report.partial
              ? s.walletPartialNote
              : report.summary.basis === 'value'
                ? s.walletBasisValue
                : s.walletBasisMean}
          </p>
          <p className="fetch-note">
            {s.walletScoreNote}
          </p>
          {report.summary.worst != null && report.summary.worst.score != null && (
            <p className="warn-hint">
              {s.walletWeakest(
                tickerOf(report.summary.worst.symbol) ?? short(report.summary.worst.mint),
                report.summary.worst.score,
              )}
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
              {s.walletCheckAgain}
            </button>
            <button className="btn secondary" onClick={() => void copySummary()}>
              {copied ? s.commonCopied : s.walletCopySummary}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
