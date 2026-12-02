import { fmtPct } from '../lib/format';
import { signalLabel, type BundleReport } from '../lib/bundle';
import type { DeepCheck } from '../lib/deep';

function short(address: string): string {
  return address.length > 10 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address;
}

function BundleBody({ bundle }: { bundle: BundleReport }) {
  const biggest = bundle.biggest;
  return (
    <>
      <p className="hint" style={{ marginBottom: 6 }}>
        The same top-10 holders the score uses, grouped where the wallets behind them look
        like one buyer. Information only — grouping never changes the score.
      </p>
      {biggest != null && (
        <div className="holder-row">
          <span>Largest group</span>
          <span>
            {biggest.size > 1 ? `${biggest.size} wallets` : '1 wallet'} ·{' '}
            {fmtPct(biggest.sharePct)}
          </span>
        </div>
      )}
      {bundle.flag && biggest != null && (
        <span className={`badge ${biggest.sharePct >= 70 ? 'risk' : 'caution'}`}>
          One group controls {fmtPct(biggest.sharePct)} — {bundle.band}
        </span>
      )}
      <div style={{ marginTop: 8 }}>
        {bundle.groups.map((group) => (
          <div key={group.key}>
            <div className="holder-row">
              <span className="mono">
                {group.size === 1
                  ? short(group.owners[0] ?? group.holders[0])
                  : `${group.size} wallets`}
              </span>
              <span>{fmtPct(group.sharePct)}</span>
            </div>
            {group.signals.length > 0 && (
              <div className="chips" style={{ marginTop: 0, marginBottom: 6 }}>
                {group.signals.map((signal) => (
                  <span className="chip" key={signal}>
                    {signalLabel(signal)}
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
      {bundle.devWallet != null && (
        <p className="warn-hint">
          The mint authority still holds {fmtPct(bundle.devWallet.sharePct)} of supply in{' '}
          {short(bundle.devWallet.wallet)} — the dev wallet.
        </p>
      )}
      {bundle.notes.map((note) => (
        <p className="fetch-note" key={note}>
          {note}
        </p>
      ))}
    </>
  );
}

/** The deeper checks, on screen. Nothing here is part of the score. */
export default function DeepChecks({ deep, busy }: { deep: DeepCheck | null; busy: boolean }) {
  if (busy) {
    return (
      <p className="loading" role="status">
        Running the deeper checks… (holder groups)
      </p>
    );
  }
  if (deep == null) return null;
  return (
    <>
      <h3>Holder groups</h3>
      {deep.bundle == null ? (
        <p className="fetch-note">
          Holder data could not be read in this check, so the holders could not be grouped.
        </p>
      ) : (
        <BundleBody bundle={deep.bundle} />
      )}
    </>
  );
}
