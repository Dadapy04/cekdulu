import { useState } from 'react';
import { checkLink, type LinkCheck } from '../lib/linkcheck';
import { explainLink, type AIExplanation } from '../lib/ai';

function verdictClass(v: LinkCheck['verdict']): string {
  return v === 'Aman' ? 'aman' : v === 'Waspada' ? 'waspada' : 'berisiko';
}

export default function LinkTab({
  onResult,
  onMakeContent,
}: {
  onResult: (check: LinkCheck) => void;
  onMakeContent: () => void;
}) {
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [check, setCheck] = useState<LinkCheck | null>(null);
  const [explanation, setExplanation] = useState<AIExplanation | null>(null);

  async function run() {
    const v = input.trim();
    if (v === '') return;
    setError(null);
    setCheck(null);
    setExplanation(null);
    try {
      const result = checkLink(v);
      setCheck(result);
      onResult(result);
      const exp = await explainLink(result);
      setExplanation(exp);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Pemeriksaan gagal. Coba lagi.');
    }
  }

  return (
    <div>
      <div className="card">
        <h2>Cek Link</h2>
        <p className="hint">
          Tempel link apa pun sebelum diklik. Pemeriksaan ini melihat pola alamatnya —
          domain tiruan, shortener, IP, kata-kata brand palsu. Ini heuristik, bukan verdict
          vendor keamanan.
        </p>
        <label htmlFor="link-input">Link</label>
        <textarea
          id="link-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Contoh: https://airdrop-solana-free.xyz/claim"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
        />
        <button className="btn" onClick={() => void run()}>
          Cek Link
        </button>
        {error != null && <div className="error">{error}</div>}
        <p className="hint" style={{ marginTop: 10 }}>
          Tips: kalau link datang dari chat/DM, tempel juga teks yang ditampilkan bersama
          linknya — misal <span className="mono">[solana.com](https://penipu.xyz)</span> — supaya
          ketahuan kalau teks dan tujuan aslinya beda.
        </p>
      </div>

      {check != null && (
        <div className="card">
          <div className="score-meta">
            <div className="name" style={{ wordBreak: 'break-all' }}>
              {check.host}
            </div>
            <div className="sub">Skor risiko heuristik: {check.riskScore}/100</div>
            <span className={`badge ${verdictClass(check.verdict)}`}>{check.verdict}</span>
          </div>

          <div style={{ marginTop: 12 }}>
            <div className="bar-track">
              <div
                className={`bar-fill ${check.verdict === 'Aman' ? 'good' : check.verdict === 'Waspada' ? 'warn' : 'bad'}`}
                style={{ width: `${check.riskScore}%` }}
              />
            </div>
          </div>

          {check.flags.length === 0 ? (
            <p className="hint" style={{ marginTop: 12 }}>
              Tidak ada ciri mencurigakan yang ditemukan pada alamat ini. Tetap hati-hati: halaman
              di balik link tidak ikut diperiksa.
            </p>
          ) : (
            <>
              <h3>Temuan ({check.flags.length})</h3>
              <ul className="flags">
                {check.flags.map((f) => (
                  <li key={f.label}>
                    <span className={`flag-label ${f.level}`}>
                      {f.level === 'high' ? 'Bahaya' : f.level === 'medium' ? 'Waspada' : 'Catatan'} — {f.label}
                    </span>
                    {f.detail}
                  </li>
                ))}
              </ul>
            </>
          )}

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

          <button className="btn" onClick={onMakeContent}>
            Jadiin Konten →
          </button>
        </div>
      )}
    </div>
  );
}
