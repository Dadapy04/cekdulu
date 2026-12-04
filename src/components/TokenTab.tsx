import { useEffect, useRef, useState } from 'react';
import { scanToken, type TokenScan, type Verdict } from '../lib/scan';
import { explainToken, templateExplainToken, type AIExplanation } from '../lib/ai';
import { fmtPct, fmtUsd } from '../lib/format';
import { classifyFailure, isAbort } from '../lib/net';
import { probeInput, type Probe } from '../lib/probe';
import { copyText } from '../lib/clipboard';
import { buildShareUrl } from '../lib/share';
import { chartEmbedUrl } from '../lib/chart';
import { compareRows, toFacts } from '../lib/compare';
import { tokenCardModel } from '../lib/sharecard';
import { downloadShareCard } from '../lib/sharecardimage';
import { clearRecent, loadRecent, pushRecent, type RecentItem } from '../lib/recent';
import { extractMints } from '../lib/mintinput';
import { DEMO_TOKEN, suggestTokens, type Suggestion } from '../lib/demodata';
import { classifyInput, pickMatch, rankMatches, rowAgeLabel, type RankedMatch } from '../lib/namesearch';
import {
  EVM_SCOPE_NOTE,
  checkEvm,
  resolveEvmChain,
  searchByName,
  type EvmResult,
} from '../lib/evmscan';
import {
  addToWatch,
  loadWatch,
  removeFromWatch,
  scoreDrop,
  type WatchedItem,
} from '../lib/watchlist';
import SellTest from './SellTest';
import DeepChecks from './DeepChecks';
import WalletCheck from './WalletCheck';
import NextSteps from './NextSteps';
import { nextSteps } from '../lib/nextsteps';
import { deepenToken, type DeepCheck } from '../lib/deep';
import { roundTripLabel, sellStatusLabel } from '../lib/sellquote';
import ScoreRing from './ScoreRing';
import HolderBar from './HolderBar';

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

/** A yes/no fact that this check could not read is "Unknown", never "No". */
function yesNo(v: boolean | null): string {
  return v == null ? 'Unknown' : v ? 'Yes' : 'No';
}

function honeypotLabel(v: boolean | null): string {
  return v == null ? 'Unknown' : v ? 'Yes — cannot sell' : 'No';
}

/** Turn transport-level failures into an explanation a user can act on.
 *  Validation messages from scan.ts are already plain English and pass
 *  through untouched. */
function friendlyError(err: unknown): string {
  // What kind of failure it really is, before the wording: a busy RPC and a
  // wrong address need completely different advice.
  switch (classifyFailure(err)) {
    case 'rate-limit':
      return 'The RPC is busy right now (rate limit). Wait a few seconds, then press Retry — nothing is wrong with your input.';
    case 'timeout':
      return 'The RPC took too long to answer. Your connection may be slow — press Retry.';
    case 'network':
      return 'Could not reach the RPC at all. Check your connection or a blocker, then press Retry.';
    case 'server':
      return 'The RPC returned a server error. Press Retry in a moment.';
    default:
      break;
  }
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
  if (/HTTP 4\d\d/.test(msg)) {
    return 'The data source rejected the request. Wait a moment and try again.';
  }
  if (/failed to fetch|networkerror|network error/i.test(msg)) {
    return 'Could not reach the data source. Check your connection and try again.';
  }
  return msg !== '' ? msg : 'Check failed. Please try again.';
}

function PartBar({ label, pts, max }: { label: string; pts: number; max: number }) {
  const ratio = max > 0 ? Math.min(1, pts / max) : 0;
  const cls = ratio >= 1 ? 'good' : ratio >= 0.4 ? 'warn' : 'bad';
  return (
    <div
      className="bar-row"
      role="img"
      aria-label={`${label}: ${pts} of ${max} points`}
      title={`${label}: ${pts}/${max}`}
    >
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
  autoRun,
  modeRequest,
  onResult,
  onMakeContent,
}: {
  /** Input from a shared link; when set, it is checked once on load. */
  autoRun?: string;
  /** A Learn link that asks for one half of this tab: "See what your wallet
   *  approved" must land on the wallet check, not on whichever half was open. */
  modeRequest?: { mode: 'token' | 'wallet'; seq: number } | null;
  onResult: (scan: TokenScan) => void;
  onMakeContent: () => void;
}) {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [emptyHint, setEmptyHint] = useState(false);
  const [scan, setScan] = useState<TokenScan | null>(null);
  const [explanation, setExplanation] = useState<AIExplanation | null>(null);
  const [explaining, setExplaining] = useState(false);
  // An example result, labelled "Demo data": never written to recent checks,
  // and a real check replaces it.
  const [demo, setDemo] = useState(false);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  // The deeper checks run after the score is on screen, so a slow bundle read
  // never delays the number everyone came for.
  const [deep, setDeep] = useState<DeepCheck | null>(null);
  const [deepBusy, setDeepBusy] = useState(false);
  // One tab, two ways to use it: a single token, or the whole wallet behind it.
  const [mode, setMode] = useState<'token' | 'wallet'>('token');
  // The chart iframe is only mounted once the section is opened: it is a
  // third-party embed, so a scan never loads it behind the user's back.
  const [chartOpen, setChartOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  // A debounced, network-free read of what is in the box right now.
  const [hint, setHint] = useState<Probe | null>(null);
  const [watchNote, setWatchNote] = useState<string | null>(null);
  const [recents, setRecents] = useState<RecentItem[]>(() => loadRecent('token'));
  const [watched, setWatched] = useState<WatchedItem[]>(() => loadWatch());
  // Compare two tokens: the second input is optional and the single-check
  // flow stays exactly the same while it is empty.
  const [compareInput, setCompareInput] = useState('');
  const [compareHint, setCompareHint] = useState(false);
  const [compareBusy, setCompareBusy] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [pair, setPair] = useState<{ a: TokenScan; b: TokenScan } | null>(null);
  // An EVM token gets the quick check instead of the Solana one, and a name
  // search that matches several tokens gets a picker instead of a guess.
  const [evm, setEvm] = useState<EvmResult | null>(null);
  const [evmBusy, setEvmBusy] = useState(false);
  const [searchBusy, setSearchBusy] = useState(false);
  const [picker, setPicker] = useState<{ query: string; options: RankedMatch[] } | null>(
    null,
  );
  const pickerRef = useRef<HTMLDivElement | null>(null);

  // A requested half of this tab is opened whenever a Learn link asks for it.
  // The seq makes a second request for the same half work.
  useEffect(() => {
    if (modeRequest == null) return;
    setMode(modeRequest.mode);
  }, [modeRequest]);

  // The picker renders below the form, so on a phone it can land off-screen:
  // the tap that opened it would look like it did nothing.
  useEffect(() => {
    if (picker == null) return;
    const el = pickerRef.current;
    if (el == null) return;
    if (el.getBoundingClientRect().top > window.innerHeight - 160) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [picker]);
  const [searchNote, setSearchNote] = useState<string | null>(null);
  // Only the newest run may write to the UI: pressing Enter mid-scan used
  // to let an older AI explanation land on top of a newer result.
  const runId = useRef(0);
  // Every run owns a controller, so a new check cancels the old one's reads.
  const abortRef = useRef<AbortController | null>(null);
  const autoStarted = useRef(false);
  const compareId = useRef(0);

  // Opening a shared link checks that token once. The ref keeps React's
  // development double-mount from firing two scans.
  useEffect(() => {
    if (autoStarted.current || autoRun == null) return;
    autoStarted.current = true;
    void run(autoRun);
  }, []);

  // Read the input locally after a short pause — no request, so a beginner
  // learns what is wrong while typing instead of after a failed check.
  useEffect(() => {
    const text = input.trim();
    if (text === '') {
      setHint(null);
      return;
    }
    const timer = window.setTimeout(() => {
      setSuggestions(extractMints(text).length > 0 ? [] : suggestTokens(text, 3));
      if (extractMints(text).length > 0) {
        setHint(probeInput(text, 'token'));
        return;
      }
      const parsed = classifyInput(text);
      if (parsed.kind === 'evm') {
        setHint({
          kind: 'address',
          address: parsed.value,
          hint: 'EVM address — a quick honeypot and liquidity check on Ethereum, BSC, Base or Arbitrum.',
        });
        return;
      }
      if (parsed.kind === 'search' && parsed.query.length >= 2) {
        setHint({
          kind: 'no-address',
          address: null,
          hint: `Name search: Check looks for “${parsed.query}” on DexScreener, across chains.`,
        });
        return;
      }
      setHint(probeInput(text, 'token'));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [input]);

  async function run(value: string, options: { fresh?: boolean } = {}) {
    const v = value.trim();
    if (v === '') {
      setEmptyHint(true);
      return;
    }
    // A name or an EVM address is a different kind of check, routed before
    // the Solana path so that path stays exactly what it was. A link always
    // stays with the Solana path: it carries a mint (or a pair) inside it.
    if (extractMints(v).length === 0) {
      const parsed = classifyInput(v);
      if (parsed.kind === 'evm') {
        void runEvm(parsed.value, null);
        return;
      }
      if (parsed.kind === 'search') {
        void runSearch(parsed.query);
        return;
      }
    }
    const id = ++runId.current;
    // Cancel whatever the previous check still has in flight.
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setEmptyHint(false);
    setInput(v);
    setLoading(true);
    setExplaining(false);
    // A real check replaces the example, and clears its suggestions.
    setDemo(false);
    setSuggestions([]);
    setError(null);
    setScan(null);
    setExplanation(null);
    setCopied(false);
    setLinkCopied(false);
    setImageFailed(false);
    setWatchNote(null);
    setChartOpen(false);
    setDeep(null);
    setDeepBusy(false);
    // A Solana check replaces whatever an earlier name search or EVM check
    // put on screen.
    setEvm(null);
    setEvmBusy(false);
    setSearchBusy(false);
    setPicker(null);
    setSearchNote(null);
    // A fresh single check is not a comparison any more.
    compareId.current += 1;
    setPair(null);
    try {
      const result = await scanToken(v, {
        fresh: options.fresh === true,
        signal: controller.signal,
      });
      if (runId.current !== id) return;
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
      // Unlock the form as soon as the score is in: the explanation can
      // take another 15 s (the AI proxy), and the buttons must not stay
      // disabled while the result is already on screen.
      setLoading(false);
      setExplaining(true);
      void runDeep(result);
      const exp = await explainToken(result);
      if (runId.current !== id) return;
      setExplanation(exp);
    } catch (err) {
      // A cancelled run belongs to whoever replaced it: say nothing.
      if (isAbort(err) || runId.current !== id) return;
      setError(friendlyError(err));
    } finally {
      if (runId.current === id) {
        setLoading(false);
        setExplaining(false);
      }
    }
  }

  /** Show the example result. It is labelled "Demo data", is never saved as a
   *  recent check, and a real check replaces it. */
  function showDemo() {
    ++runId.current;
    abortRef.current?.abort();
    abortRef.current = null;
    setEmptyHint(false);
    setDemo(true);
    setLoading(false);
    setExplaining(false);
    setError(null);
    setScan(DEMO_TOKEN);
    setExplanation({ text: templateExplainToken(DEMO_TOKEN), source: 'template' });
    setDeep(null);
    setDeepBusy(false);
    setEvm(null);
    setEvmBusy(false);
    setPicker(null);
    setSearchNote(null);
    setPair(null);
    setSuggestions([]);
  }

  /** The slower half of a check: holder groups, and whatever else the deeper
   *  pass can prove. A newer run cancels this one. */
  async function runDeep(result: TokenScan) {
    const id = runId.current;
    setDeep(null);
    setDeepBusy(true);
    try {
      const found = await deepenToken(result);
      if (runId.current !== id) return;
      setDeep(found);
    } catch {
      if (runId.current === id) setDeep(null);
    } finally {
      if (runId.current === id) setDeepBusy(false);
    }
  }

  async function copySummary() {
    if (scan == null) return;
    const steps = nextSteps(scan, deep, deepBusy);
    const loss = scan.sell.roundTripLossPct;
    const lines = [
      `CheckFirst — ${scan.name} (${scan.symbol})`,
      `Score ${scan.score}/100 · ${scan.verdict}`,
      `Sell test: ${sellStatusLabel(scan.sell.status)}${
        loss != null
          ? ` (a $${scan.sell.testUsd.toFixed(2)} round trip: ${roundTripLabel(loss)})`
          : ''
      }`,
      ...(scan.top10SharePct != null
        ? [`Top-10 holders ${scan.top10SharePct.toFixed(1)}% of supply`]
        : []),
      ...(steps.length > 0 ? [`Check next: ${steps[0].action} — ${steps[0].because}`] : []),
      ...(scan.reasons.length > 0 ? [`Why: ${scan.reasons.slice(0, 2).join(' ')}`] : []),
      `Mint: ${scan.mint}`,
      'Not financial advice — check first, trust later.',
    ];
    if (await copyText(lines.join('\n'))) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    }
  }

  async function copyShareLink() {
    if (scan == null) return;
    const base = `${window.location.origin}${window.location.pathname}`;
    if (await copyText(buildShareUrl(base, 'token', scan.mint))) {
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 2200);
    }
  }

  /** Check two tokens and show them side by side. The single-check flow is
   *  untouched while the second input is empty. */
  async function compare() {
    const first = input.trim();
    const second = compareInput.trim();
    if (first === '' || second === '') {
      setCompareHint(true);
      return;
    }
    const id = ++compareId.current;
    // A comparison replaces the single-check card, so a check still in flight
    // must not land on top of it, and no EVM or picker card may sit above it.
    abortRef.current?.abort();
    abortRef.current = null;
    runId.current += 1;
    setScan(null);
    setEvm(null);
    setEvmBusy(false);
    setSearchBusy(false);
    setPicker(null);
    setSearchNote(null);
    setLoading(false);
    setCompareHint(false);
    setCompareBusy(true);
    setCompareError(null);
    setPair(null);
    try {
      const [a, b] = await Promise.all([scanToken(first), scanToken(second)]);
      if (compareId.current !== id) return;
      setPair({ a, b });
    } catch (err) {
      if (compareId.current !== id) return;
      setCompareError(friendlyError(err));
    } finally {
      if (compareId.current === id) setCompareBusy(false);
    }
  }

  /** Check an EVM token. This is the quick check — honeypot, tax and market
   *  only — and the card says exactly that. */
  async function runEvm(address: string, chain: string | null) {
    const id = ++runId.current;
    abortRef.current?.abort();
    abortRef.current = null;
    setEmptyHint(false);
    setInput(address);
    setLoading(true);
    setEvmBusy(true);
    setSearchBusy(false);
    setError(null);
    setScan(null);
    setEvm(null);
    setPicker(null);
    setSearchNote(null);
    setExplanation(null);
    setDeep(null);
    setDeepBusy(false);
    setWatchNote(null);
    try {
      const resolved = chain ?? (await resolveEvmChain(address));
      if (runId.current !== id) return;
      if (resolved == null) {
        setError(
          'DexScreener has no market for this address on any chain yet, so there is nothing to check. A brand-new token may not be trading, or the address may belong to a different chain than the pool you mean.',
        );
        return;
      }
      const result = await checkEvm(address, resolved);
      if (runId.current !== id) return;
      setEvm(result);
    } catch (err) {
      if (runId.current !== id) return;
      setError(friendlyError(err));
    } finally {
      if (runId.current === id) {
        setLoading(false);
        setEvmBusy(false);
      }
    }
  }

  /** Find a token by name or ticker, then check the one clear match — or let
   *  the user pick when several tokens share the name. */
  async function runSearch(query: string) {
    const id = ++runId.current;
    abortRef.current?.abort();
    abortRef.current = null;
    setEmptyHint(false);
    setInput(query);
    setLoading(true);
    setEvmBusy(false);
    setSearchBusy(true);
    setError(null);
    setScan(null);
    setEvm(null);
    setPicker(null);
    setSearchNote(null);
    setExplanation(null);
    setDeep(null);
    setDeepBusy(false);
    try {
      const found = rankMatches(await searchByName(query), query);
      if (runId.current !== id) return;
      const pick = pickMatch(found);
      if (pick.kind === 'none') {
        setSearchNote(
          `No token found named “${query}” on any chain — try the contract address instead.`,
        );
        return;
      }
      if (pick.kind === 'single') {
        // One clear winner: check it directly, on whichever chain it is.
        if (pick.match.chain === 'solana') void run(pick.match.address);
        else void runEvm(pick.match.address, pick.match.chain);
        return;
      }
      setPicker({ query, options: pick.options });
    } catch (err) {
      if (runId.current !== id) return;
      setError(friendlyError(err));
    } finally {
      if (runId.current === id) {
        setLoading(false);
        setSearchBusy(false);
      }
    }
  }

  /** Save or forget the scanned token. The entry keeps the score seen now,
   *  so the next check can honestly say whether it fell. */
  function toggleWatch() {
    if (scan == null) return;
    const exists = watched.some((w) => w.mint === scan.mint);
    if (exists) {
      setWatchNote(null);
      setWatched(removeFromWatch(scan.mint));
      return;
    }
    // The list holds ten entries: adding an eleventh drops the oldest one, and
    // that is said out loud instead of happening quietly.
    setWatchNote(
      watched.length >= 10
        ? 'The watchlist holds ten tokens, so the oldest one was dropped.'
        : null,
    );
    setWatched(
      addToWatch({
        mint: scan.mint,
        symbol: scan.symbol,
        name: scan.name,
        verdict: scan.verdict,
        score: scan.score,
        at: new Date().toISOString(),
      }),
    );
  }

  /** Replace the saved score with the one just seen, so the next check compares
   *  against today's figure instead of an older one. */
  function updateSavedScore() {
    if (scan == null) return;
    setWatchNote(null);
    setWatched(
      addToWatch({
        mint: scan.mint,
        symbol: scan.symbol,
        name: scan.name,
        verdict: scan.verdict,
        score: scan.score,
        at: new Date().toISOString(),
      }),
    );
  }

  // The top-5 share is the sum of the same five holders the table lists,
  // so the distribution bar and the "Top 5 holders" list always agree.
  const top5SharePct =
    scan != null && scan.topHolders.length > 0
      ? Math.min(
          100,
          scan.topHolders.reduce((sum, holder) => sum + holder.sharePct, 0),
        )
      : null;

  // What the top-10 count left out, so the figure can be audited instead of
  // taken on trust. A false flag means nothing was found — never that it was ok.
  const leftOut =
    scan == null
      ? 0
      : (scan.excluded.pool ? 1 : 0) +
        (scan.excluded.burn ? 1 : 0) +
        (scan.excluded.exchange ? 1 : 0);

  const chartUrl = scan != null && scan.dexId != null ? chartEmbedUrl(scan.mint) : null;
  // When this token is watched, compare the score seen now with the saved one.
  const savedScore =
    scan != null ? (watched.find((w) => w.mint === scan.mint)?.score ?? null) : null;
  const drop = scan != null && savedScore != null ? scoreDrop(savedScore, scan.score) : 0;

  const evmChainLabel =
    evm == null ? '' : evm.kind === 'check' ? evm.check.chainLabel : evm.basics.chainLabel;

  return (
    <div>
      <div className="mode-switch" role="group" aria-label="What to check">
        <button
          type="button"
          className={mode === 'token' ? 'active' : ''}
          aria-pressed={mode === 'token'}
          onClick={() => setMode('token')}
        >
          Check a token
        </button>
        <button
          type="button"
          className={mode === 'wallet' ? 'active' : ''}
          aria-pressed={mode === 'wallet'}
          onClick={() => setMode('wallet')}
        >
          Check a wallet
        </button>
      </div>

      {/* The wallet check stays mounted while hidden: opening one of its
          holdings must never throw the wallet report away. */}
      <div hidden={mode !== 'wallet'}>
        <WalletCheck
          onOpenToken={(mint) => {
            setMode('token');
            void run(mint);
          }}
        />
      </div>

      <div className="card" hidden={mode === 'wallet'}>
        <h2>Check a Token</h2>
        <p className="hint">
          Paste a token name, a ticker, a Solana mint, or an EVM contract (0x…) — try
          BONK. A name is looked up on DexScreener; an EVM token gets a quick
          honeypot, tax and liquidity check. No fake scores.
        </p>
        <label htmlFor="mint-input">Token name, symbol, or contract address</label>
        <input
          id="mint-input"
          type="text"
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            if (emptyHint) setEmptyHint(false);
          }}
          onKeyDown={(e) => {
            // Enter checks the token. An IME Enter (composing) submits
            // nothing, and a keypress during a running check is ignored.
            if (e.key !== 'Enter' || e.nativeEvent.isComposing || loading) return;
            void run(input);
          }}
          placeholder="Token name, symbol, or address — try BONK"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
        />
        {input !== '' && (
          <button
            type="button"
            className="link-btn clear-box"
            onClick={() => {
              setInput('');
              setHint(null);
              setPicker(null);
              setSearchNote(null);
              setEvm(null);
              setScan(null);
              setError(null);
              setEmptyHint(false);
            }}
          >
            Clear the box
          </button>
        )}
        {suggestions.length > 0 && (
          <div className="chips" style={{ marginTop: 8 }}>
            {suggestions.map((s) => (
              <button
                key={s.symbol}
                type="button"
                className="chip chip-btn"
                disabled={loading}
                onClick={() => {
                  setInput(s.address);
                  void run(s.address);
                }}
                title={`${s.name} on ${s.chain}`}
              >
                <span className="chip-label">
                  {s.symbol} · {s.chain}
                </span>
              </button>
            ))}
          </div>
        )}
        <button
          className="btn"
          disabled={loading}
          aria-busy={loading}
          onClick={() => void run(input)}
        >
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
        <button className="btn secondary" disabled={loading} onClick={showDemo}>
          Demo: an example result
        </button>
        <label htmlFor="compare-input">Compare with (optional)</label>
        <input
          id="compare-input"
          type="text"
          value={compareInput}
          onChange={(e) => {
            setCompareInput(e.target.value);
            if (compareHint) setCompareHint(false);
          }}
          placeholder="A second mint address"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
        />
        <button
          className="btn secondary"
          disabled={compareBusy || loading}
          aria-busy={compareBusy}
          onClick={() => void compare()}
        >
          {compareBusy ? 'Comparing…' : 'Compare two tokens'}
        </button>
        {compareHint && (
          <p className="warn-hint">Fill in both mint addresses to compare them.</p>
        )}
        {compareError != null && <div className="error">{compareError}</div>}
        {emptyHint && <p className="warn-hint">Paste a mint address or a token link first.</p>}
        {hint != null && hint.kind !== 'empty' && (
          <p className="hint" style={{ marginTop: 8, marginBottom: 0 }}>
            {hint.hint}
          </p>
        )}
        {error != null && (
          <div className="error">
            {error}
            <div className="btn-row" style={{ marginTop: 10 }}>
              <button
                className="btn secondary"
                disabled={loading}
                onClick={() => void run(input, { fresh: true })}
              >
                Retry
              </button>
            </div>
          </div>
        )}
        {loading && (
          <p className="loading" role="status">
            {evmBusy
              ? 'Running the EVM quick check… (honeypot, buy/sell tax, liquidity)'
              : searchBusy
                ? 'Searching DexScreener for that token name…'
                : 'Fetching on-chain data… (mint, holders, liquidity, market)'}
          </p>
        )}

        {watched.length > 0 && (
          <div className="recents">
            <div className="recents-head">
              <span>Watched</span>
              <span>
                {watched.length}/10
              </span>
            </div>
            <div className="chips">
              {watched.map((w) => (
                <button
                  key={w.mint}
                  type="button"
                  className="chip chip-btn"
                  disabled={loading}
                  onClick={() => void run(w.mint)}
                  title={`Check ${w.symbol} again — saved score ${w.score}`}
                >
                  <span className={`dot ${verdictClass(w.verdict as Verdict)}`} aria-hidden="true" />
                  <span className="chip-label">
                    {w.symbol} · saved {w.score}
                  </span>
                </button>
              ))}
            </div>
          </div>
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

      {mode === 'token' && picker != null && (
        <div className="card" aria-live="polite" ref={pickerRef}>
          <h2>Which token?</h2>
          <p className="hint">
            “{picker.query}” matches more than one token. Tap the one you mean —
            nothing is checked until you pick.
          </p>
          <p className="hint">
            These are the matches DexScreener returned, ranked by trading volume and
            age: a copycat with a big pool number cannot jump ahead. If the token you
            mean is not here, paste its contract address.
          </p>
          {picker.options.map((option) => (
            <button
              key={`${option.chain}:${option.address}`}
              type="button"
              className="holder-btn picker-row"
              onClick={() => {
                if (option.chain === 'solana') void run(option.address);
                else void runEvm(option.address, option.chain);
              }}
              title={`${option.address} on ${option.chainLabel}`}
            >
              <span>
                {option.symbol}
                <br />
                <span className="hint">{option.name}</span>
                <br />
                <span className="mono picker-addr">
                  {option.address.slice(0, 6)}…{option.address.slice(-4)}
                </span>
              </span>
              <span style={{ textAlign: 'right' }}>
                {option.chainLabel}
                <br />
                <span className="hint">
                  {fmtUsd(option.liquidityUsd)} total liq · {fmtUsd(option.volume24hUsd)} total 24h
                </span>
                <br />
                <span className="hint">{rowAgeLabel(option.oldestPairAt) ?? 'age unknown'}</span>
              </span>
            </button>
          ))}
        </div>
      )}

      {mode === 'token' && searchNote != null && (
        <div className="card">
          <p className="warn-hint">{searchNote}</p>
        </div>
      )}

      {mode === 'token' && evm != null && (
        <div className="card result" aria-live="polite">
          <h2>
            EVM quick check <span className="badge neutral">{evmChainLabel}</span>
          </h2>
          <p className="hint">{EVM_SCOPE_NOTE}</p>
          {evm.kind === 'check' ? (
            <>
              <div className="score-wrap">
                <ScoreRing
                  size={120}
                  score={evm.check.score}
                  verdict={evm.check.verdict}
                  ariaLabel={`Score ${evm.check.score} out of 100`}
                />
                <div className="score-meta">
                  <div className="sub">
                    <span>Price {fmtUsd(evm.check.market.priceUsd)}</span>
                    <span>Liq {fmtUsd(evm.check.market.liquidityUsd)}</span>
                  </div>
                  <span className={`badge ${verdictClass(evm.check.verdict)}`}>
                    {evm.check.verdict}
                  </span>
                </div>
              </div>
              <h3>Quick-check facts</h3>
              <div className="stat-grid">
                <div className="stat">
                  <div className="k">Honeypot</div>
                  <div className="v">{honeypotLabel(evm.check.facts.isHoneypot)}</div>
                </div>
                <div className="stat">
                  <div className="k">Sell tax</div>
                  <div className="v">{fmtPct(evm.check.facts.sellTaxPct)}</div>
                </div>
                <div className="stat">
                  <div className="k">Buy tax</div>
                  <div className="v">{fmtPct(evm.check.facts.buyTaxPct)}</div>
                </div>
                <div className="stat">
                  <div className="k">Transfers pausable</div>
                  <div className="v">{yesNo(evm.check.facts.transferPausable)}</div>
                </div>
                <div className="stat">
                  <div className="k">Open source</div>
                  <div className="v">{yesNo(evm.check.facts.openSource)}</div>
                </div>
                <div className="stat">
                  <div className="k">24h volume</div>
                  <div className="v">{fmtUsd(evm.check.market.volume24hUsd)}</div>
                </div>
              </div>
              <h3>Why this score</h3>
              <ul className="reasons">
                {evm.check.reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
              <p className="hint" style={{ marginTop: 12 }}>
                Contract: <span className="mono">{evm.check.address}</span> · Checked{' '}
                {new Date(evm.check.checkedAt).toLocaleTimeString('en-US', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </p>
            </>
          ) : (
            <>
              <p className="warn-hint">{evm.note}</p>
              <div className="stat-grid">
                <div className="stat">
                  <div className="k">Price</div>
                  <div className="v">{fmtUsd(evm.basics.market?.priceUsd)}</div>
                </div>
                <div className="stat">
                  <div className="k">Pool liquidity</div>
                  <div className="v">{fmtUsd(evm.basics.market?.liquidityUsd)}</div>
                </div>
                <div className="stat">
                  <div className="k">24h volume</div>
                  <div className="v">{fmtUsd(evm.basics.market?.volume24hUsd)}</div>
                </div>
                <div className="stat">
                  <div className="k">Pair age</div>
                  <div className="v">
                    {evm.basics.market?.pairAgeDays == null
                      ? '—'
                      : `${Math.floor(evm.basics.market.pairAgeDays)} days`}
                  </div>
                </div>
              </div>
              <p className="hint" style={{ marginTop: 12 }}>
                Contract: <span className="mono">{evm.basics.address}</span>
              </p>
            </>
          )}
        </div>
      )}

      {mode === 'token' && pair != null && (
        <div className="card compare" aria-live="polite">
          <h2>Compare</h2>
          <div className="compare-head">
            {[pair.a, pair.b].map((token) => (
              <div className="compare-side" key={token.mint}>
                <ScoreRing
                  size={104}
                  score={token.score}
                  verdict={token.verdict}
                  ariaLabel={`${token.symbol} score ${token.score} out of 100`}
                />
                <div className="name">{token.symbol}</div>
                <span className={`badge ${verdictClass(token.verdict)}`}>
                  {token.verdict}
                </span>
              </div>
            ))}
          </div>
          <div className="compare-table">
            {compareRows(toFacts(pair.a), toFacts(pair.b)).map((row) => (
              <div className="compare-row" key={row.label}>
                <span className="k">{row.label}</span>
                <span className={row.winner === 'a' ? 'win' : ''}>{row.a}</span>
                <span className={row.winner === 'b' ? 'win' : ''}>{row.b}</span>
              </div>
            ))}
          </div>
          <p className="hint" style={{ marginTop: 8 }}>
            A highlighted value is the better one where that is unambiguous — a
            higher score, or a lower top-10 share.
          </p>
          <button className="btn secondary" onClick={() => setPair(null)}>
            Close comparison
          </button>
        </div>
      )}

      {mode === 'token' && scan != null && (
        <div className={`card result ${verdictClass(scan.verdict)}`} aria-live="polite">
          <div className="score-wrap">
            <ScoreRing
              score={scan.score}
              verdict={scan.verdict}
              ariaLabel={`Score ${scan.score} out of 100`}
            />
            <div className="score-meta">
              <div className="name">
                {scan.name} ({scan.symbol})
              </div>
              <div className="sub">
                <span>Price {fmtUsd(scan.priceUsd)}</span>
                <span>MCap {fmtUsd(scan.marketCapUsd)}</span>
              </div>
              <span className={`badge ${verdictClass(scan.verdict)}`}>{scan.verdict}</span>
              {scan.capped && (
                <span className="badge neutral">Capped at 79 — holders unverified</span>
              )}
              {demo && (
                <span className="badge neutral">Demo data — not a live check</span>
              )}
              {drop > 0 && (
                <span className="badge risk">
                  Score dropped {savedScore} → {scan.score}
                </span>
              )}
            </div>
          </div>

          <h3>Score breakdown</h3>
          <div className="breakdown">
            <PartBar label="Mint authority" pts={scan.parts.mint} max={20} />
            <PartBar label="Freeze authority" pts={scan.parts.freeze} max={20} />
            <PartBar label="Holder concentration" pts={scan.parts.holders} max={30} />
            <PartBar label="Liquidity & market" pts={scan.parts.liquidity} max={30} />
          </div>

          {scan.top10SharePct != null && (
            <>
              <h3>Holder distribution</h3>
              <HolderBar
                top1={scan.top1SharePct}
                top5={top5SharePct}
                top10={scan.top10SharePct}
              />
            </>
          )}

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
              <div className="k">Sell quote</div>
              <div className="v">{sellStatusLabel(scan.sell.status)}</div>
            </div>
            <div
              className="stat"
              style={
                scan.token2022?.is2022 && scan.token2022.found.length > 0
                  ? { gridColumn: '1 / -1' }
                  : undefined
              }
            >
              <div className="k">Token-2022</div>
              <div className="v">
                {scan.token2022 == null
                  ? 'Unknown'
                  : scan.token2022.is2022
                    ? scan.token2022.found.length > 0
                      ? `Yes — ${scan.token2022.found.join(', ')} (−${scan.token2022.penalty} points)`
                      : 'Yes — no risky extension'
                    : 'No (standard SPL)'}
              </div>
            </div>
          </div>

          <SellTest sell={scan.sell} symbol={scan.symbol} />

          <DeepChecks
            deep={deep}
            busy={deepBusy}
            onRetry={scan != null ? () => void runDeep(scan) : undefined}
          />

          {scan.topHolders.length > 0 && (
            <>
              <h3>Top 5 holders</h3>
              <div className="holder-row holder-head">
                <span>Token account</span>
                <span>Share</span>
              </div>
              {scan.topHolders.map((h) => (
                <div className="holder-row" key={h.address}>
                  <span className="mono">
                    {h.address.slice(0, 4)}…{h.address.slice(-4)}
                  </span>
                  <span>{fmtPct(h.sharePct)}</span>
                </div>
              ))}
              <h3>Left out of the count</h3>
              {leftOut === 0 ? (
                <p className="hint" style={{ marginBottom: 0 }}>
                  No pool vault, burned supply or exchange wallet was among the largest
                  accounts this time.
                </p>
              ) : (
                <div className="chips">
                  {scan.excluded.pool && <span className="chip neutral">Pool vault</span>}
                  {scan.excluded.burn && <span className="chip neutral">Burned supply</span>}
                  {scan.excluded.exchange && (
                    <span className="chip neutral">Exchange wallet</span>
                  )}
                </div>
              )}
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

          <NextSteps scan={scan} deep={deep} busy={deepBusy} />

          {explaining && (
            <p className="loading" role="status">
              Writing the explanation…
            </p>
          )}

          {explanation != null && (
            <>
              <h3>
                Explanation{' '}
                <span className={`badge ${explanation.source === 'ai' ? 'ai' : 'template'}`}>
                  {explanation.source === 'ai' ? 'AI' : 'Template'}
                </span>
              </h3>
              <p className="explain">{explanation.text}</p>
              {explanation.note != null && <p className="fetch-note">{explanation.note}</p>}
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
            <button className="btn secondary" onClick={() => void copyShareLink()}>
              {linkCopied ? 'Link copied' : 'Copy share link'}
            </button>
          </div>
          <button
            className="btn secondary"
            onClick={() => {
              if (scan == null) return;
              setImageFailed(!downloadShareCard(tokenCardModel(scan)));
            }}
          >
            Download share image
          </button>
          {imageFailed && (
            <p className="fetch-note">
              This browser could not draw the image. A screenshot still works.
            </p>
          )}
          <div className="btn-row">
            <button
              className="btn secondary"
              disabled={loading}
              aria-busy={loading}
              onClick={() => void run(scan.mint, { fresh: true })}
            >
              {loading ? 'Checking…' : 'Check it again'}
            </button>
            <button className="btn secondary" onClick={toggleWatch}>
              {savedScore != null ? 'Stop watching' : 'Watch this token'}
            </button>
          </div>
          {drop > 0 && (
            <button className="btn secondary" onClick={updateSavedScore}>
              Save the new score ({scan.score}) as the baseline
            </button>
          )}
          {watchNote != null && <p className="fetch-note">{watchNote}</p>}
          <button className="btn" onClick={onMakeContent}>
            Make Content →
          </button>
        </div>
      )}

      {mode === 'token' && scan != null && chartUrl != null && (
        <details
          className="card chart"
          open={chartOpen}
          onToggle={(e) => setChartOpen(e.currentTarget.open)}
        >
          <summary>Price chart</summary>
          <div className="chart-body">
            {chartOpen ? (
              <iframe
                title={`${scan.symbol} price chart on DexScreener`}
                src={chartUrl}
                loading="lazy"
                referrerPolicy="no-referrer"
              />
            ) : (
              <p className="hint" style={{ marginBottom: 0 }}>
                Open to load the live DexScreener chart for this pair. It is a
                third-party embed from dexscreener.com.
              </p>
            )}
          </div>
        </details>
      )}

      <details className="card how" hidden={mode === 'wallet'}>
        <summary>How the score works</summary>
        <div className="how-body">
          <p className="hint">
            100 points, computed in your browser from live on-chain data. No fake scores:
            if a fetch fails you see an error, never an invented number.
          </p>
          <ul className="reasons">
            <li>
              <strong>Mint authority revoked — 20.</strong> The developer can no longer print
              new tokens.
            </li>
            <li>
              <strong>Freeze authority revoked — 20.</strong> Holder balances cannot be frozen.
            </li>
            <li>
              <strong>Holder concentration — up to 30.</strong> Top-10 wallets under 20% of
              supply scores 30; 70% or more scores 0. Pool vaults, burned tokens and exchange
              wallets are not counted.
            </li>
            <li>
              <strong>Liquidity &amp; market — up to 30.</strong> Pool liquidity (15), pair age
              (8) and 24h volume (7).
            </li>
            <li>
              <strong>Token-2022 penalty — up to −35.</strong> Permanent Delegate, Transfer Fee
              and Transfer Hook extensions.
            </li>
          </ul>
          <p className="hint" style={{ marginBottom: 0 }}>
            Safe is 80 and up, Caution 50–79, High Risk below 50. If holder data cannot be
            read, holders score a neutral 15/30 and the total is capped at 79, so a token is
            never labelled Safe while its distribution is unverified.
          </p>
        </div>
      </details>
    </div>
  );
}
