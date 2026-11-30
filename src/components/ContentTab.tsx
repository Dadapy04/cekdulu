import { useEffect, useState } from 'react';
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
      label: `${s.name} (${s.symbol}) — score ${s.score}/100, ${s.verdict}`,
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
    label: `${c.host} — ${c.verdict} (risk ${c.riskScore}/100)`,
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
  const [manualVerdict, setManualVerdict] = useState('Caution');
  const [manualOpen, setManualOpen] = useState(false);

  const fromCheck = lastCheck != null ? summaryOf(lastCheck) : null;

  // A new check result invalidates a script written from the old one.
  useEffect(() => {
    setGenerated(null);
    setCopied(null);
  }, [lastCheck]);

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
    if (ok) {
      window.setTimeout(() => setCopied((c) => (c === kind ? null : c)), 2500);
    }
  }

  const inBand = generated != null && generated.wordCount >= 80 && generated.wordCount <= 95;
  const useCheck = fromCheck != null && !manualOpen;

  return (
    <div>
      <div className="card">
        <h2>Make Content</h2>
        <p className="hint">
          One tap turns the check above into a Shorts script — hook in the first sentence,
          80–95 words, ending that loops back to the hook — plus hashtags that fit the context.
        </p>

        {useCheck && fromCheck != null ? (
          <>
            <p style={{ margin: '0 0 4px' }}>
              <strong>Source material:</strong> {fromCheck.label}
            </p>
            <button className="btn" onClick={() => generate(fromCheck.input)}>
              Create Script from Check Result
            </button>
            <button className="btn secondary" onClick={() => setManualOpen(true)}>
              Write about something else
            </button>
          </>
        ) : (
          <>
            <p className="hint">
              {fromCheck != null
                ? 'Manual mode — write a script about any topic.'
                : 'No check result yet — fill in manually below, or check a token/link first.'}
            </p>
            <label htmlFor="manual-topic">Topic</label>
            <input
              id="manual-topic"
              type="text"
              value={manualTopic}
              onChange={(e) => setManualTopic(e.target.value)}
              placeholder="Example: BONK, or a fake airdrop scam link"
            />
            <div className="btn-row">
              <div style={{ flex: 1 }}>
                <label htmlFor="manual-kind">Type</label>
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
                  <option value="Safe">Safe</option>
                  <option value="Caution">Caution</option>
                  <option value="High Risk">High Risk</option>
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
              Create Script
            </button>
            {fromCheck != null && (
              <button className="btn secondary" onClick={() => setManualOpen(false)}>
                Use the last check instead
              </button>
            )}
          </>
        )}
      </div>

      {generated != null && (
        <div className="card" aria-live="polite">
          <h2>
            Shorts Script{' '}
            <span className={`badge ${inBand ? 'safe' : 'caution'}`}>
              {generated.wordCount} words{inBand ? ' — in range (80–95)' : ' — outside 80–95'}
            </span>
          </h2>
          <div className="script-box">{generated.script}</div>
          <h3>Hashtags</h3>
          <div className="chips">
            {generated.hashtags.map((t) => (
              <span className="chip" key={t}>
                {t}
              </span>
            ))}
          </div>
          <div className="btn-row">
            <button className="btn secondary" onClick={() => void copy('script')}>
              Copy Script
            </button>
            <button className="btn secondary" onClick={() => void copy('tags')}>
              Copy Hashtags
            </button>
          </div>
          <button className="btn" onClick={() => void copy('all')}>
            Copy All
          </button>
          {copied != null && <p className="copied">Copied.</p>}
        </div>
      )}
    </div>
  );
}
