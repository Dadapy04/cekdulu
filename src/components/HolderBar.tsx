import { fmtPct } from '../lib/format';
import { splitHolderShares } from '../lib/holdersplit';
import { useLang } from '../lib/language';

/** Where the supply really sits — one wallet, the next four, the next five,
 *  then everyone else — drawn from the same numbers the score uses. */
export default function HolderBar({
  top1,
  top5,
  top10,
}: {
  top1: number | null;
  top5: number | null;
  top10: number | null;
}) {
  const { s } = useLang();
  if (top10 == null) return null;
  const split = splitHolderShares(top1, top5, top10);
  const rows = [
    { key: 'top1', cls: 'seg-top1', label: s.holderTop1, pct: split.top1 },
    { key: 'next4', cls: 'seg-next4', label: s.holderTop25, pct: split.next4 },
    { key: 'next5', cls: 'seg-next5', label: s.holderTop610, pct: split.next5 },
    { key: 'rest', cls: 'seg-rest', label: s.holderEveryone, pct: split.rest },
  ];
  return (
    <div className="holder-bar-wrap">
      <div
        className="holder-bar"
        role="img"
        aria-label={s.holderAria(
          rows.map((r) => `${r.label} ${fmtPct(r.pct)}`).join(', '),
        )}
      >
        {rows.map((r) => (
          <span key={r.key} className={`seg ${r.cls}`} style={{ width: `${r.pct}%` }} />
        ))}
      </div>
      <div className="holder-legend">
        {rows.map((r) => (
          <span key={r.key}>
            <i className={`legend-dot ${r.cls}`} aria-hidden="true" />
            {r.label} · {fmtPct(r.pct)}
          </span>
        ))}
      </div>
    </div>
  );
}
