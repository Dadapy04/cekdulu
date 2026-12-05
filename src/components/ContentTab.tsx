import { useEffect, useRef, useState } from 'react';
import { buildShortsScript, type ScriptInput, type ShortsScript } from '../lib/scriptgen';
import { copyText } from '../lib/clipboard';
import type { LastCheck } from '../App';
import { useLang } from '../lib/language';

function summaryOf(check: LastCheck): { input: ScriptInput; label: string } {
  if (check.kind === 'token') {
    const s = check.scan;
    return {
      label: `${s.name} (${s.symbol}) — score ${s.score}/100, ${s.verdict}`,
      input: {
        kind: 'token',
        title: s.name,
        symbol: s.symbol,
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
  const { s } = useLang();
  const [generated, setGenerated] = useState<ShortsScript | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [manualTopic, setManualTopic] = useState('');
  const [manualKind, setManualKind] = useState<'token' | 'link'>('token');
  const [manualVerdict, setManualVerdict] = useState('Caution');
  const [manualOpen, setManualOpen] = useState(false);
  const scriptRef = useRef<HTMLDivElement | null>(null);

  const fromCheck = lastCheck != null ? summaryOf(lastCheck) : null;

  // A new check result invalidates a script written from the old one, and
  // so does switching between the check and manual mode: a script written
  // for one source must never sit under the other source's heading.
  useEffect(() => {
    setGenerated(null);
    setCopied(null);
  }, [lastCheck, manualOpen]);

  function generate(input: ScriptInput) {
    setGenerated(buildShortsScript(input));
    setCopied(null);
  }

  // The script appears below the form; without this a phone user taps the
  // button and sees nothing change.
  useEffect(() => {
    if (generated != null) {
      scriptRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [generated]);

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
        <h2>{s.contentTitle}</h2>
        <p className="hint">{s.contentHint}</p>

        {useCheck && fromCheck != null ? (
          <>
            <p style={{ margin: '0 0 4px' }}>
              <strong>{s.contentSource}</strong> {fromCheck.label}
            </p>
            <button className="btn" onClick={() => generate(fromCheck.input)}>
              {s.contentCreateFromCheck}
            </button>
            <button className="btn secondary" onClick={() => setManualOpen(true)}>
              {s.contentWriteElse}
            </button>
          </>
        ) : (
          <>
            <p className="hint">
              {fromCheck != null ? s.contentManualHint : s.contentNoCheckHint}
            </p>
            <label htmlFor="manual-topic">{s.contentTopicLabel}</label>
            <input
              id="manual-topic"
              type="text"
              value={manualTopic}
              onChange={(e) => setManualTopic(e.target.value)}
              placeholder={s.contentTopicPlaceholder}
            />
            <div className="btn-row">
              <div style={{ flex: 1 }}>
                <label htmlFor="manual-kind">{s.contentTypeLabel}</label>
                <select
                  id="manual-kind"
                  value={manualKind}
                  onChange={(e) => setManualKind(e.target.value as 'token' | 'link')}
                >
                  <option value="token">{s.contentKindToken}</option>
                  <option value="link">{s.contentKindLink}</option>
                </select>
              </div>
              <div style={{ flex: 1 }}>
                <label htmlFor="manual-verdict">{s.contentVerdictLabel}</label>
                <select
                  id="manual-verdict"
                  value={manualVerdict}
                  onChange={(e) => setManualVerdict(e.target.value)}
                >
                  <option value="Safe">{s.verdictSafe}</option>
                  <option value="Caution">{s.verdictCaution}</option>
                  <option value="High Risk">{s.verdictHighRisk}</option>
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
              {s.contentCreate}
            </button>
            {fromCheck != null && (
              <button className="btn secondary" onClick={() => setManualOpen(false)}>
                {s.contentUseLastCheck}
              </button>
            )}
          </>
        )}
      </div>

      {generated != null && (
        <div className="card" aria-live="polite" ref={scriptRef}>
          <h2>
            {s.contentScriptTitle}{' '}
            <span className={`badge ${inBand ? 'safe' : 'caution'}`}>
              {s.contentWordCount(generated.wordCount, inBand)}
            </span>
          </h2>
          <div className="script-box">{generated.script}</div>
          <h3>{s.contentHashtags}</h3>
          <div className="chips">
            {generated.hashtags.map((t) => (
              <span className="chip" key={t}>
                {t}
              </span>
            ))}
          </div>
          <div className="btn-row">
            <button className="btn secondary" onClick={() => void copy('script')}>
              {s.contentCopyScript}
            </button>
            <button className="btn secondary" onClick={() => void copy('tags')}>
              {s.contentCopyTags}
            </button>
          </div>
          <button className="btn" onClick={() => void copy('all')}>
            {s.contentCopyAll}
          </button>
          {copied != null && <p className="copied">{s.contentCopied}</p>}
        </div>
      )}
    </div>
  );
}
