import { useEffect, useState } from 'react';
import { scanToken, type TokenScan, type Verdict } from '../lib/scan';
import { explainToken, type AIExplanation } from '../lib/ai';
import { fmtPct, fmtUsd } from '../lib/format';
import { copyText } from '../lib/clipboard';
import { clearRecent, loadRecent, pushRecent, type RecentItem } from '../lib/recent';

const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const PYUSD = '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo';

const DEX_LABELS: Record<string, string> = {
  raydium: 'Raydium',
  raydiumcpmm: 'Raydium CPMM',
  'raydium-cpmm': 'Raydium CPMM',
  pumpswap: 'PumpSwap',
  pumpfun: 'Pump.fun',
  moonshot: 'Moonshot',
  orca: 'Orca',
  meteora: 'Meteora',
  'meteora-dlmm': 'Meteora DLMM',
  fluxbeam: 'Fluxbeam',
  lifinity: 'Lifinity',
};

function dexLabel(id: string): string {
  return DEX_LABELS[id] ?? id;
}

function verdictClass(v: Verdict): string {
  return v === 'Safe' ? 'safe' : v === 'Caution' ? 'caution' : 'risk';
}

/** Turn transport-level failures into an explanation a user can act on.
 *  Validation messages from scan.ts are already plain English and pass
 *  through untouched. */
function friendlyError(err: unknown): string {
  const msg = err instanceof Error ? err.message : '';
  if (/429|rate limit|too many/i.test(msg)) {
    return 'The data source is rate-limiting requests right now. Wait a few seconds and try again.';
  }
  if (/abort|timeout|timed out/i.test(msg)) {
    return 'The on-chain data source took too long to answer. Check your connection and try again.';
  }
  if (/HTTP 5\d\d/.test(msg)) {
    return 'The data source returned a server error. Try again in a moment.';
  }
  if (/failed to fetch|networkerror|network error/i.test(msg)) {
    return 'Could not reach the data source. Check your connection and try again.';
  }
  return msg !== '' ? msg : 'Check failed. Please try again.';
}

function ScoreRing({ score, verdict }: { score: number; verdict: Verdict }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const target = c - (score / 100) * c;
  const [offset, setOffset] = useState(c);
  useEffect(() => {
    const id = requestAnimationFrame(() => setOffset(target));
    return () => cancelAnimationFrame(id);
  }, [target]);
  const color = verdict === 'Safe' ? '#22c55e' : verdict === 'Caution' ? '#f59e0b' : '#ef4444';
  return (
    <svg
      className="score-ring"
      width="132"
      height="132"
      viewBox="0 0 132 132"
      role="img"
      aria-label={`Score ${score} out of 100`}
    >
      <circle cx="66" cy="66" r={r} fill="none" stroke="#182131" strokeWidth="11" />
      <circle
        className="arc"
        cx="66"
        cy="66"
        r={r}
        fill="none"
        stroke={color}
        strokeWidth="11"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={offset}
        transform="rotate(-90 66 66)"
        style={{ filter: `drop-shadow(0 0 9px ${color}55)` }}
      />
      <text x="66" y="65" textAnchor="middle" fill="#e9eef7" fontSize="32" fontWeight="800">
        {score}
      </text>
      <text x="66" y="84" textAnchor="middle" fill="#64748b" fontSize="11">
        / 100
      </text>
    </svg>
  );
}

function PartBar({ label, pts, max }: { label: string; pts: number; max: number }) {
  const ratio = max > 0 ? pts / max : 0;
  const cls = ratio >= 1 ? 'good' : ratio >= 0.4 ? 'warn' : 'bad';
  return (
    <div className="bar-row">
      <span>{label}</span>
      <div className="bar-track">
        <div className={`bar-fill ${cls}`} style={{ width: `${Math.round(ratio * 100)}%` }} />
      </div>
      <span className="pts">
        {pts}/{max}
      </span>
    </div>
  );
}

export default function TokenTab({
  onResult,
  onMakeContent,
}: {
  onResult: (scan: TokenScan) => void;
  onMakeContent: () => void;
}) {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [emptyHint, setEmptyHint] = useState(false);
  const [scan, setScan] = useState<TokenScan | null>(null);
  const [explanation, setExplanation] = useState<AIExplanation | null>(null);
  const [copied, setCopied] = useState(false);
  const [recents, setRecents] = useState<RecentItem[]>(() => loadRecent('token'));

  async function run(value: string) {
    const v = value.trim();
    if (v === '') {
      setEmptyHint(true);
      return;
    }
    setEmptyHint(false);
    setInput(v);
    setLoading(true);
    setError(null);
    setScan(null);
    setExplanation(null);
    setCopied(false);
    try {
      const result = await scanToken(v);
      setScan(result);
      onResult(result);
      setRecents(
        pushRecent({
          kind: 'token',
          input: v,
          label: `${result.symbol} · ${result.score}`,
          verdict: result.verdict,
          score: result.score,
          at: result.scannedAt,
        }),
      );
      const exp = await explainToken(result);
      setExplanation(exp);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setLoading(false);
    }
  }

  async function copySummary() {
    if (scan == null) return;
    const lines = [
      `CheckFirst — ${scan.name} (${scan.symbol})`,
      `Score ${scan.score}/100 · ${scan.verdict}`,
      `Mint: ${scan.mint}`,
      ...(scan.reasons.length > 0 ? [`Why: ${scan.reasons.slice(0, 3).join(' ')}`] : []),
      'Not financial advice — check first, trust later.',
    ];
    if (await copyText(lines.join('\n'))) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    }
  }

  return (
    <div>
      <div className="card">
        <h2>Check Solana Token</h2>
        <p className="hint">
          Paste a token mint address, or a DexScreener / Pump.fun / Birdeye / Solscan link.
          The score is computed live from on-chain data — no fake scores.
        </p>
        <label htmlFor="mint-input">Mint address / link</label>
        <input
          id="mint-input"
          type="text"
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            if (emptyHint) setEmptyHint(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void run(input);
          }}
          placeholder="Example: DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
        />
        <button className="btn" disabled={loading} onClick={() => void run(input)}>
          {loading ? 'Checking…' : 'Check Token'}
        </button>
        <div className="btn-row">
          <button className="btn secondary" disabled={loading} onClick={() => void run(BONK)}>
            Try: BONK
          </button>
          <button className="btn secondary" disabled={loading} onClick={() => void run(PYUSD)}>
            Try: PYUSD
          </button>
        </div>
        {emptyHint && <p className="warn-hint">Paste a mint address or a token link first.</p>}
        {error != null && <div className="error">{error}</div>}
        {loading && (
          <p className="loading" role="status">
            Fetching on-chain data… (mint, holders, liquidity, market)
          </p>
        )}

        {recents.length > 0 && (
          <div className="recents">
            <div className="recents-head">
              <span>Recent checks</span>
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  clearRecent('token');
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
                  <span className={`dot ${verdictClass(r.verdict as Verdict)}`} aria-hidden="true" />
                  <span className="chip-label">{r.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {scan != null && (
        <div className={`card result ${verdictClass(scan.verdict)}`} aria-live="polite">
          <div className="score-wrap">
            <ScoreRing score={scan.score} verdict={scan.verdict} />
            <div className="score-meta">
              <div className="name">
                {scan.name} ({scan.symbol})
              </div>
              <div className="sub">
                Price {fmtUsd(scan.priceUsd)} · MCap {fmtUsd(scan.marketCapUsd)}
              </div>
              <span className={`badge ${verdictClass(scan.verdict)}`}>{scan.verdict}</span>
              {scan.capped && (
                <span className="badge neutral">Capped at 79 — holders unverified</span>
              )}
            </div>
          </div>

          <h3>Score breakdown</h3>
          <PartBar label="Mint authority" pts={scan.parts.mint} max={20} />
          <PartBar label="Freeze authority" pts={scan.parts.freeze} max={20} />
          <PartBar label="Holder concentration" pts={scan.parts.holders} max={30} />
          <PartBar label="Liquidity & market" pts={scan.parts.liquidity} max={30} />

          <div className="stat-grid">
            <div className="stat">
              <div className="k">Top-10 holders</div>
              <div className="v">
                {scan.holdersUnavailable ? 'UNAVAILABLE' : fmtPct(scan.top10SharePct)}
              </div>
            </div>
            <div className="stat">
              <div className="k">Pool liquidity</div>
              <div className="v">{fmtUsd(scan.liquidityUsd)}</div>
            </div>
            <div className="stat">
              <div className="k">24h volume</div>
              <div className="v">{fmtUsd(scan.volume24hUsd)}</div>
            </div>
            <div className="stat">
              <div className="k">Pair age</div>
              <div className="v">
                {scan.pairAgeDays == null ? '—' : `${Math.floor(scan.pairAgeDays)} days`}
              </div>
            </div>
            <div className="stat">
              <div className="k">Sellable (Jupiter)</div>
              <div className="v">
                {scan.sellable == null ? 'Unknown' : scan.sellable ? 'Yes' : 'No (test failed)'}
              </div>
            </div>
            <div className="stat">
              <div className="k">Token-2022</div>
              <div className="v">
                {scan.token2022 == null
                  ? 'Unknown'
                  : scan.token2022.is2022
                    ? `Yes — ${scan.token2022.found.join(', ') || 'no risky extensions'} (−${scan.token2022.penalty})`
                    : 'No (standard SPL)'}
              </div>
            </div>
          </div>

          {scan.topHolders.length > 0 && (
            <>
              <h3>Top 5 holders</h3>
              {scan.topHolders.map((h) => (
                <div className="holder-row" key={h.address}>
                  <span className="mono">
                    {h.address.slice(0, 4)}…{h.address.slice(-4)}
                  </span>
                  <span>{fmtPct(h.sharePct)}</span>
                </div>
              ))}
              <p className="hint" style={{ marginTop: 8 }}>
                Pool vaults, burned tokens, and verified exchange wallets are excluded
                from the top-10 count.
              </p>
              {scan.dexId != null && !scan.excluded.poolChecked && (
                <p className="warn-hint">
                  Pool vault not derived for {dexLabel(scan.dexId)} yet — the top-10 count
                  can still include the pool&apos;s own vault, so concentration may look
                  higher than it is.
                </p>
              )}
            </>
          )}

          {scan.rugcheck != null && scan.rugcheck.riskNames.length > 0 && (
            <>
              <h3>RugCheck</h3>
              <p className="hint" style={{ marginBottom: 4 }}>
                {scan.rugcheck.riskNames.slice(0, 5).join(' · ')}
                {scan.rugcheck.lockerPct != null ? ` · LP locked ${scan.rugcheck.lockerPct.toFixed(0)}%` : ''}
              </p>
            </>
          )}

          <h3>Why this score</h3>
          <ul className="reasons">
            {scan.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>

          {explanation != null && (
            <>
              <h3>
                Explanation{' '}
                <span className={`badge ${explanation.source === 'ai' ? 'ai' : 'template'}`}>
                  {explanation.source === 'ai' ? 'AI' : 'Template'}
                </span>
              </h3>
              <p className="explain">{explanation.text}</p>
            </>
          )}

          <p className="hint" style={{ marginTop: 14 }}>
            Mint: <span className="mono">{scan.mint}</span>
            {scan.dexId != null && <> · {dexLabel(scan.dexId)} pair</>}
            {' · Checked '}
            {new Date(scan.scannedAt).toLocaleTimeString('en-US', {
              hour: '2-digit',
              minute: '2-digit',
            })}
            {scan.dexUrl != null && (
              <>
                {' · '}
                <a href={scan.dexUrl} target="_blank" rel="noreferrer">
                  View on DexScreener
                </a>
              </>
            )}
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
