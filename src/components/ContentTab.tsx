import { useState } from 'react';
import { buildShortsScript, type ScriptInput, type ShortsScript } from '../lib/scriptgen';
import type { LastCheck } from '../App';

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      return true;
    } catch {
      return false;
    }
  }
}

function summaryOf(check: LastCheck): { input: ScriptInput; label: string } {
  if (check.kind === 'token') {
    const s = check.scan;
    return {
      label: `${s.name} (${s.symbol}) — skor ${s.score}/100, ${s.verdict}`,
      input: {
        kind: 'token',
        title: `${s.name} (${s.symbol})`,
        verdict: s.verdict,
        score: s.score,
        reasons: s.reasons,
      },
    };
  }
  const c = check.check;
  return {
    label: `${c.host} — ${c.verdict} (risiko ${c.riskScore}/100)`,
    input: {
      kind: 'link',
      title: c.host,
      verdict: c.verdict,
      score: c.riskScore,
      reasons: c.flags.map((f) => f.detail),
    },
  };
}

export default function ContentTab({ lastCheck }: { lastCheck: LastCheck | null }) {
  const [generated, setGenerated] = useState<ShortsScript | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [manualTopic, setManualTopic] = useState('');
  const [manualKind, setManualKind] = useState<'token' | 'link'>('token');
  const [manualVerdict, setManualVerdict] = useState('Waspada');

  const fromCheck = lastCheck != null ? summaryOf(lastCheck) : null;

  function generate(input: ScriptInput) {
    setGenerated(buildShortsScript(input));
    setCopied(null);
  }

  async function copy(kind: 'script' | 'tags' | 'all') {
    if (generated == null) return;
    const text =
      kind === 'script'
        ? generated.script
        : kind === 'tags'
          ? generated.hashtags.join(' ')
          : `${generated.script}\n\n${generated.hashtags.join(' ')}`;
    const ok = await copyText(text);
    setCopied(ok ? kind : null);
  }

  const inBand = generated != null && generated.wordCount >= 80 && generated.wordCount <= 95;

  return (
    <div>
      <div className="card">
        <h2>Jadiin Konten</h2>
        <p className="hint">
          Satu ketuk: hasil cek di atas diubah jadi naskah Shorts — hook di kalimat pertama,
          80–95 kata, ending loop balik ke hook — plus hashtag yang nyambung konteks.
        </p>

        {fromCheck != null ? (
          <>
            <p style={{ margin: '0 0 4px' }}>
              <strong>Bahan:</strong> {fromCheck.label}
            </p>
            <button className="btn" onClick={() => generate(fromCheck.input)}>
              Buat Naskah dari Hasil Cek
            </button>
          </>
        ) : (
          <>
            <p className="hint">Belum ada hasil cek — isi manual di bawah, atau cek token/link dulu.</p>
            <label htmlFor="manual-topic">Topik</label>
            <input
              id="manual-topic"
              type="text"
              value={manualTopic}
              onChange={(e) => setManualTopic(e.target.value)}
              placeholder="Contoh: BONK, atau link penipuan airdrop"
            />
            <div className="btn-row">
              <div style={{ flex: 1 }}>
                <label htmlFor="manual-kind">Jenis</label>
                <select
                  id="manual-kind"
                  value={manualKind}
                  onChange={(e) => setManualKind(e.target.value as 'token' | 'link')}
                >
                  <option value="token">Token</option>
                  <option value="link">Link</option>
                </select>
              </div>
              <div style={{ flex: 1 }}>
                <label htmlFor="manual-verdict">Verdict</label>
                <select
                  id="manual-verdict"
                  value={manualVerdict}
                  onChange={(e) => setManualVerdict(e.target.value)}
                >
                  <option value="Aman">Aman</option>
                  <option value="Waspada">Waspada</option>
                  <option value="Berisiko Tinggi">Berisiko Tinggi</option>
                </select>
              </div>
            </div>
            <button
              className="btn"
              disabled={manualTopic.trim() === ''}
              onClick={() =>
                generate({
                  kind: manualKind,
                  title: manualTopic.trim(),
                  verdict: manualVerdict,
                  reasons: [],
                })
              }
            >
              Buat Naskah
            </button>
          </>
        )}
      </div>

      {generated != null && (
        <div className="card">
          <h2>
            Naskah Shorts{' '}
            <span className={`badge ${inBand ? 'aman' : 'waspada'}`}>
              {generated.wordCount} kata{inBand ? ' — pas (80–95)' : ' — di luar 80–95'}
            </span>
          </h2>
          <div className="script-box">{generated.script}</div>
          <h3>Hashtag</h3>
          <div className="chips">
            {generated.hashtags.map((t) => (
              <span className="chip" key={t}>
                {t}
              </span>
            ))}
          </div>
          <div className="btn-row">
            <button className="btn secondary" onClick={() => void copy('script')}>
              Salin Naskah
            </button>
            <button className="btn secondary" onClick={() => void copy('tags')}>
              Salin Hashtag
            </button>
          </div>
          <button className="btn" onClick={() => void copy('all')}>
            Salin Semua
          </button>
          {copied != null && <p className="copied">Disalin.</p>}
        </div>
      )}
    </div>
  );
}
