// Explore — a browseable feed so a beginner can discover tokens without
// knowing an address first. Two feeds from DexScreener, both labelled for
// what they really are (the boosted feed is a paid spotlight, not a trend),
// plus a leaderboard strip built only from the user's own real checks.
//
// A row shows market numbers only when DexScreener answered them; a missing
// number shows "—", never an invented value. Tapping Check runs the real
// token check on the Check Token tab — the feed never scores anything.

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  EXPLORE_BOOSTS_URL,
  EXPLORE_LIMIT,
  EXPLORE_PROFILES_URL,
  EXPLORE_TOKENS_URL,
  exploreRowsFromPairs,
  orderFeedRows,
  parseFeedAddresses,
  solanaAddresses,
  sortExploreNewest,
} from '../lib/explore';
import { rowAgeLabel, type SearchRow } from '../lib/namesearch';
import { fmtUsd } from '../lib/format';
import { loadRecent, topAndBottom, type RecentItem } from '../lib/recent';
import { useLang } from '../lib/language';

type FeedStatus = 'loading' | 'ready' | 'error';

interface FeedState {
  status: FeedStatus;
  rows: SearchRow[];
}

const EMPTY_FEED: FeedState = { status: 'loading', rows: [] };

async function loadFeed(
  feedUrl: string,
  boosted: boolean,
  signal: AbortSignal,
): Promise<SearchRow[]> {
  const feedRes = await fetch(feedUrl, { signal });
  if (!feedRes.ok) throw new Error(`feed ${feedRes.status}`);
  const feedJson: unknown = await feedRes.json();
  const addresses = solanaAddresses(parseFeedAddresses(feedJson), EXPLORE_LIMIT);
  if (addresses.length === 0) return [];
  const pairsRes = await fetch(`${EXPLORE_TOKENS_URL}${addresses.join(',')}`, { signal });
  if (!pairsRes.ok) throw new Error(`pairs ${pairsRes.status}`);
  const pairsJson: unknown = await pairsRes.json();
  // Hand the feed's addresses over too: a token with no pairs keeps a
  // placeholder row instead of vanishing from the feed.
  const rows = exploreRowsFromPairs(pairsJson, addresses);
  return boosted ? orderFeedRows(rows, addresses) : sortExploreNewest(rows);
}

function FeedSection({
  title,
  note,
  feed,
  onCheck,
}: {
  title: string;
  note: string;
  feed: FeedState;
  onCheck: (address: string) => void;
}) {
  const { s } = useLang();
  return (
    <div className="card">
      <h2>{title}</h2>
      <p className="hint">{note}</p>
      {feed.status === 'loading' && (
        <p className="loading" role="status">
          {s.exploreLoading}
        </p>
      )}
      {feed.status === 'error' && <div className="error">{s.exploreFailed}</div>}
      {feed.status === 'ready' && feed.rows.length === 0 && (
        <p className="hint">{s.exploreEmpty}</p>
      )}
      {feed.status === 'ready' && feed.rows.length > 0 && (
        <ul className="explore-list">
          {feed.rows.map((row) => (
            <li key={row.address} className="explore-row">
              <div className="explore-main">
                <span className="explore-name">
                  {row.symbol} · <span className="explore-sub">{row.name}</span>
                </span>
                <span className="explore-figures">
                  <span className="explore-figure">
                    <span className="explore-figure-label">{s.explorePrice}</span>
                    <span className="explore-figure-value">{fmtUsd(row.priceUsd)}</span>
                  </span>
                  <span className="explore-figure">
                    <span className="explore-figure-label">{s.exploreMarketCap}</span>
                    <span className="explore-figure-value">{fmtUsd(row.marketCapUsd)}</span>
                  </span>
                  <span className="explore-figure">
                    <span className="explore-figure-label">{s.exploreVolume}</span>
                    <span className="explore-figure-value">{fmtUsd(row.volume24hUsd)}</span>
                  </span>
                  <span className="explore-figure">
                    <span className="explore-figure-label">{s.exploreLiquidity}</span>
                    <span className="explore-figure-value">{fmtUsd(row.liquidityUsd)}</span>
                  </span>
                  <span className="explore-figure">
                    <span className="explore-figure-label">{s.exploreAge}</span>
                    <span className="explore-figure-value">
                      {rowAgeLabel(row.oldestPairAt) ?? '—'}
                    </span>
                  </span>
                </span>
                <span className="explore-sub mono">{row.address}</span>
              </div>
              <div className="btn-row explore-actions">
                <button
                  type="button"
                  className="btn secondary"
                  onClick={() => onCheck(row.address)}
                >
                  {s.exploreCheck}
                </button>
                {row.pairAddress !== '' && (
                  <a
                    className="link-btn"
                    href={`https://dexscreener.com/solana/${row.pairAddress}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    DexScreener ↗
                  </a>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function LeaderboardStrip({
  active,
  onCheck,
}: {
  active: boolean;
  onCheck: (input: string) => void;
}) {
  const { s } = useLang();
  const [items, setItems] = useState<RecentItem[]>(() => loadRecent('token'));
  // Recents can change while this tab is open (a check on the token tab
  // writes one), so re-read them whenever the tab is shown again.
  useEffect(() => {
    if (active) setItems(loadRecent('token'));
  }, [active]);
  const { safest, riskiest } = topAndBottom(items);
  if (items.length === 0) {
    return (
      <div className="card">
        <h2>{s.exploreLeaderTitle}</h2>
        <p className="hint">{s.exploreLeaderEmpty}</p>
      </div>
    );
  }
  const renderSide = (title: string, side: RecentItem[]) => (
    <div>
      <h3>{title}</h3>
      <div className="chips">
        {side.map((r) => (
          <button
            key={r.input}
            type="button"
            className="chip chip-btn"
            onClick={() => onCheck(r.input)}
            title={r.input}
          >
            <span className="chip-label">
              {r.label} · {s.exploreScore(r.score)}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
  return (
    <div className="card">
      <h2>{s.exploreLeaderTitle}</h2>
      <p className="hint">{s.exploreLeaderNote}</p>
      {renderSide(s.exploreSafest, safest)}
      {renderSide(s.exploreRiskiest, riskiest)}
    </div>
  );
}

export default function ExploreTab({
  active,
  onCheck,
}: {
  active: boolean;
  onCheck: (address: string) => void;
}) {
  const { s } = useLang();
  const [boosted, setBoosted] = useState<FeedState>(EMPTY_FEED);
  const [newest, setNewest] = useState<FeedState>(EMPTY_FEED);
  const [refreshSeq, setRefreshSeq] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  // A refresh starts a new load while the old one may already have its
  // answer in hand — aborting only stops in-flight fetches, so a stale
  // load's late answer would overwrite the fresh feed. The generation
  // counts loads; only the newest one may settle state.
  const genRef = useRef(0);

  const load = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const gen = ++genRef.current;
    setBoosted(EMPTY_FEED);
    setNewest(EMPTY_FEED);
    const settle = (set: (f: FeedState) => void) => ({
      ok: (rows: SearchRow[]) => {
        if (gen === genRef.current) set({ status: 'ready', rows });
      },
      fail: (err: unknown) => {
        if (gen !== genRef.current) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        set({ status: 'error', rows: [] });
      },
    });
    const b = settle(setBoosted);
    const n = settle(setNewest);
    void loadFeed(EXPLORE_BOOSTS_URL, true, controller.signal).then(b.ok, b.fail);
    void loadFeed(EXPLORE_PROFILES_URL, false, controller.signal).then(n.ok, n.fail);
  }, []);

  useEffect(() => {
    void load();
    return () => abortRef.current?.abort();
    // Refresh re-runs the load; the feeds are fetched on mount and on demand.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshSeq]);

  return (
    <div>
      <div className="card">
        <h2>{s.exploreTitle}</h2>
        <p className="hint">{s.exploreIntro}</p>
        <button
          type="button"
          className="btn secondary"
          onClick={() => setRefreshSeq((seq) => seq + 1)}
        >
          {s.exploreRefresh}
        </button>
      </div>

      <LeaderboardStrip active={active} onCheck={onCheck} />

      <FeedSection
        title={s.exploreBoostedTitle}
        note={s.exploreBoostedNote}
        feed={boosted}
        onCheck={onCheck}
      />
      <FeedSection
        title={s.exploreNewestTitle}
        note={s.exploreNewestNote}
        feed={newest}
        onCheck={onCheck}
      />
    </div>
  );
}
