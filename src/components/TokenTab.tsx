import { useState } from 'react';
import { scanToken, type TokenScan, type Verdict } from '../lib/scan';
import { explainToken, type AIExplanation } from '../lib/ai';
import { fmtPct, fmtUsd } from '../lib/format';

const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const PYUSD = '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo';

function verdictClass(v: Verdict): string {
  return v === 'Aman' ? 'aman' : v === 'Waspada' ? 'waspada' : 'berisiko';
}

function ScoreRing({ score, verdict }: { score: number; verdict: Verdict }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const off = c - (score / 100) * c;
  const color = verdict === 'Aman' ? '#22c55e' : verdict === 'Waspada' ? '#f59e0b' : '#ef4444';
  return (
    <svg className="score-ring" width="124" height="124" viewBox="0 0 124 124" role="img" aria-label={`Skor ${score} dari 100`}>
      <circle cx="62" cy="62" r={r} fill="none" stroke="#1a2334" strokeWidth="10" />
      <circle
        cx="62"
        cy="62"
        r={r}
        fill="none"
        stroke={color}
        strokeWidth="10"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={off}
        transform="rotate(-90 62 62)"
      />
      <text x="62" y="60" textAnchor="middle" fill="#e8edf5" fontSize="30" fontWeight="800">
        {score}
      </text>
      <text x="62" y="80" textAnchor="middle" fill="#94a3b8" fontSize="12">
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
  const [scan, setScan] = useState<TokenScan | null>(null);
  const [explanation, setExplanation] = useState<AIExplanation | null>(null);

  async function run(value: string) {
    const v = value.trim();
    if (v === '') return;
    setLoading(true);
    setError(null);
    setScan(null);
    setExplanation(null);
    try {
      const result = await scanToken(v);
      setScan(result);
      onResult(result);
      const exp = await explainToken(result);
      setExplanation(exp);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Pemeriksaan gagal. Coba lagi.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <div className="card">
        <h2>Cek Token Solana</h2>
        <p className="hint">
          Tempel alamat mint token, atau link DexScreener / Pump.fun / Birdeye / Solscan.
          Skor dihitung live dari data on-chain — tidak ada skor palsu.
        </p>
        <label htmlFor="mint-input">Alamat mint / link</label>
        <input
          id="mint-input"
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void run(input);
          }}
          placeholder="Contoh: DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
        />
        <button className="btn" disabled={loading} onClick={() => void run(input)}>
          {loading ? 'Mengecek…' : 'Cek Token'}
        </button>
        <div className="btn-row">
          <button className="btn secondary" disabled={loading} onClick={() => void run(BONK)}>
            Contoh: BONK
          </button>
          <button className="btn secondary" disabled={loading} onClick={() => void run(PYUSD)}>
            Contoh: PYUSD
          </button>
        </div>
        {error != null && <div className="error">{error}</div>}
        {loading && <p className="loading">Mengambil data on-chain… (mint, holder, likuiditas, pasar)</p>}
      </div>

      {scan != null && (
        <div className="card">
          <div className="score-wrap">
            <ScoreRing score={scan.score} verdict={scan.verdict} />
            <div className="score-meta">
              <div className="name">
                {scan.name} ({scan.symbol})
              </div>
              <div className="sub">
                Harga {fmtUsd(scan.priceUsd)} · MCap {fmtUsd(scan.marketCapUsd)}
              </div>
              <span className={`badge ${verdictClass(scan.verdict)}`}>{scan.verdict}</span>
              {scan.capped && (
                <span className="badge neutral" style={{ marginLeft: 6 }}>
                  DIBATASI 79 — holder belum terverifikasi
                </span>
              )}
            </div>
          </div>

          <h3>Rincian skor</h3>
          <PartBar label="Mint authority" pts={scan.parts.mint} max={20} />
          <PartBar label="Freeze authority" pts={scan.parts.freeze} max={20} />
          <PartBar label="Konsentrasi holder" pts={scan.parts.holders} max={30} />
          <PartBar label="Likuiditas & pasar" pts={scan.parts.liquidity} max={30} />

          <div className="stat-grid">
            <div className="stat">
              <div className="k">Top-10 holder</div>
              <div className="v">
                {scan.holdersUnavailable ? 'TIDAK TERSEDIA' : fmtPct(scan.top10SharePct)}
              </div>
            </div>
            <div className="stat">
              <div className="k">Likuiditas pool</div>
              <div className="v">{fmtUsd(scan.liquidityUsd)}</div>
            </div>
            <div className="stat">
              <div className="k">Volume 24 jam</div>
              <div className="v">{fmtUsd(scan.volume24hUsd)}</div>
            </div>
            <div className="stat">
              <div className="k">Umur pair</div>
              <div className="v">
                {scan.pairAgeDays == null ? '—' : `${Math.floor(scan.pairAgeDays)} hari`}
              </div>
            </div>
            <div className="stat">
              <div className="k">Bisa dijual (Jupiter)</div>
              <div className="v">
                {scan.sellable == null ? 'Tidak diketahui' : scan.sellable ? 'Ya' : 'Tidak (test gagal)'}
              </div>
            </div>
            <div className="stat">
              <div className="k">Token-2022</div>
              <div className="v">
                {scan.token2022 == null
                  ? 'Tidak diketahui'
                  : scan.token2022.is2022
                    ? `Ya — ${scan.token2022.found.join(', ') || 'tanpa ekstensi berisiko'} (−${scan.token2022.penalty})`
                    : 'Bukan (SPL biasa)'}
              </div>
            </div>
          </div>

          {scan.topHolders.length > 0 && (
            <>
              <h3>5 holder terbesar</h3>
              {scan.topHolders.map((h) => (
                <div className="holder-row" key={h.address}>
                  <span className="mono">
                    {h.address.slice(0, 4)}…{h.address.slice(-4)}
                  </span>
                  <span>{fmtPct(h.sharePct)}</span>
                </div>
              ))}
              <p className="hint" style={{ marginTop: 8 }}>
                Vault pool, token yang dibakar, dan dompet exchange terverifikasi sudah dikeluarkan
                dari hitungan top-10.
              </p>
            </>
          )}

          {scan.rugcheck != null && scan.rugcheck.riskNames.length > 0 && (
            <>
              <h3>RugCheck</h3>
              <p className="hint" style={{ marginBottom: 4 }}>
                {scan.rugcheck.riskNames.slice(0, 5).join(' · ')}
                {scan.rugcheck.lockerPct != null ? ` · LP terkunci ${scan.rugcheck.lockerPct.toFixed(0)}%` : ''}
              </p>
            </>
          )}

          <h3>Kenapa skornya begini</h3>
          <ul className="reasons">
            {scan.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>

          {explanation != null && (
            <>
              <h3>
                Penjelasan{' '}
                <span className={`badge ${explanation.source === 'ai' ? 'ai' : 'template'}`}>
                  {explanation.source === 'ai' ? 'AI' : 'Template'}
                </span>
              </h3>
              <p className="explain">{explanation.text}</p>
            </>
          )}

          <p className="hint" style={{ marginTop: 12 }}>
            Mint: <span className="mono">{scan.mint}</span>
            {scan.dexUrl != null && (
              <>
                {' · '}
                <a href={scan.dexUrl} target="_blank" rel="noreferrer">
                  Lihat di DexScreener
                </a>
              </>
            )}
          </p>

          <button className="btn" onClick={onMakeContent}>
            Jadiin Konten →
          </button>
        </div>
      )}
    </div>
  );
}
