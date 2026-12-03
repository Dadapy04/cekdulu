import { useEffect, useState, type KeyboardEvent } from 'react';
import { extractMints } from '../lib/mintinput';
import { probeInput, type Probe } from '../lib/probe';
import { scanWallet, type WalletReport } from '../lib/walletcheck';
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

/** Check a whole wallet: every token it holds, the largest ones scored with
 *  the same token check, and one verdict for the wallet. */
export default function WalletCheck({ onOpenToken }: { onOpenToken: (mint: string) => void }) {
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [report, setReport] = useState<WalletReport | null>(null);
  // Debounced, network-free read of the box: "no address in this text" beats
  // a failed request two seconds later.
  const [hint, setHint] = useState<Probe | null>(null);
  const [emptyHint, setEmptyHint] = useState(false);

  useEffect(() => {
    const text = input.trim();
    if (text === '') {
      setHint(null);
      return;
    }
    const timer = window.setTimeout(() => setHint(probeInput(text, 'wallet')), 250);
    return () => window.clearTimeout(timer);
  }, [input]);
  const [copied, setCopied] = useState(false);

  async function run(value: string) {
    const address = extractMints(value)[0];
    if (address == null) {
      setEmptyHint(true);
      return;
    }
    setEmptyHint(false);
    setError(null);
    setReport(null);
    setCopied(false);
    setBusy(true);
    setProgress({ done: 0, total: 0 });
    try {
      const found = await scanWallet(address, (done, total) => setProgress({ done, total }));
      setReport(found);
    } catch (err) {
      setError(
        err instanceof Error && err.message !== ''
          ? err.message
          : 'The wallet could not be read. Check the address and try again.',
      );
    } finally {
      setBusy(false);
      setProgress(null);
    }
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
      ...(s.worst != null
        ? [`Weakest holding: ${s.worst.symbol ?? short(s.worst.mint)} at ${s.worst.score}/100`]
        : []),
      'Each row uses the same score model as Check Token. Not financial advice.',
    ];
    if (await copyText(lines.join('\n'))) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    }
  }

  return (
    <>
      <div className="card">
        <h2>Check a Wallet</h2>
        <p className="hint">
          Paste a Solana wallet address. Every token it holds is listed, the largest ones are
          scored with the same token check, and the wallet gets one overall verdict.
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
        {emptyHint && <p className="warn-hint">Paste a wallet address first.</p>}
        {hint != null && hint.kind !== 'empty' && hint.kind !== 'no-address' && (
          <p className="hint" style={{ marginTop: 8, marginBottom: 0 }}>
            {hint.hint}
          </p>
        )}
        {hint != null && hint.kind === 'no-address' && (
          <p className="warn-hint">{hint.hint}</p>
        )}
        {error != null && <div className="error">{error}</div>}
        {busy && (
          <p className="loading" role="status">
            {progress != null && progress.total > 0
              ? `Checking holding ${Math.min(progress.done + 1, progress.total)} of ${progress.total}…`
              : 'Reading the wallet…'}
          </p>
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
                  <span>≈ {fmtUsd(report.summary.totalValueUsd)} priced</span>
                )}
              </div>
              {report.summary.verdict != null ? (
                <span className={`badge ${tone(report.summary.verdict)}`}>
                  {report.summary.verdict} · {report.summary.score}/100
                </span>
              ) : (
                <span className="badge neutral">No token could be scored</span>
              )}
              {report.drain.level !== 'none' && (
                <span className="badge risk">Approvals active</span>
              )}
            </div>
          </div>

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
              <span className={`badge ${report.drain.level === 'high' ? 'risk' : 'caution'}`}>
                {report.drain.level === 'high' ? 'An approval can empty it' : 'Approval active'}
              </span>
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
              <p className="warn-hint">
                An approval is how a drainer moves funds without asking you again. Open your
                wallet app&apos;s connected-apps or approvals list and revoke anything you do not
                recognise — then move what is left to a new wallet.
              </p>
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
                  {row?.symbol ?? short(holding.mint)}
                  <br />
                  <span className="mono">{short(holding.mint)}</span>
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
              {report.holdings.length - HOLDING_ROWS === 1 ? ' is' : 's are'} not listed — every
              token above is listed by what it is worth, so these are the smallest ones.
            </p>
          )}
          <p className="hint" style={{ marginTop: 8 }}>
            Tap a holding to run the full token check on it. The overall verdict is{' '}
            {report.summary.basis === 'value'
              ? 'weighted by what each holding is worth.'
              : 'the plain average of the scored tokens, because prices were not available.'}
          </p>
          <p className="fetch-note">
            Each row uses the same score model as Check Token. To keep this quick, a row is
            scored without the sell test and RugCheck — open the token for those.
          </p>
          {report.summary.worst != null && (
            <p className="warn-hint">
              Weakest holding: {report.summary.worst.symbol ?? short(report.summary.worst.mint)} at{' '}
              {report.summary.worst.score}/100.
            </p>
          )}
          {report.note != null && <p className="fetch-note">{report.note}</p>}
          <div className="btn-row">
            <button className="btn secondary" onClick={() => void copySummary()}>
              {copied ? 'Copied' : 'Copy summary'}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
