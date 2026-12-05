import { fmtPct } from '../lib/format';
import { signalLabel, type BundleReport } from '../lib/bundle';
import { statusLabel, type CreatorReport, type TokenStatus } from '../lib/creator';
import { lockLabel, type LockReport } from '../lib/lockproof';
import type { DeepCheck } from '../lib/deep';
import { useLang } from '../lib/language';

function short(address: string): string {
  return address.length > 10 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address;
}

function BundleBody({ bundle }: { bundle: BundleReport }) {
  const { s } = useLang();
  const biggest = bundle.biggest;
  return (
    <>
      <p className="hint" style={{ marginBottom: 6 }}>
        The same top-10 holders the score uses, grouped where the wallets behind them look
        like one buyer. Information only — grouping never changes the score.
      </p>
      {biggest != null && (
        <div className="holder-row">
          <span>{s.deepLargestGroup}</span>
          <span>
            {biggest.size > 1 ? s.deepWallets(biggest.size) : s.deepOneWallet} ·{' '}
            {fmtPct(biggest.sharePct)}
          </span>
        </div>
      )}
      {/* The flag needs a group of wallets, but one wallet holding most of
          the supply is the same concentration: the badge shows from 70%
          whatever the group size. */}
      {biggest != null && (bundle.flag || biggest.sharePct >= 70) && (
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
                  : s.deepWallets(group.size)}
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
            {group.size > 1 && (
              <p className="mono" style={{ margin: '0 0 8px', lineHeight: 1.6 }}>
                {(group.owners.length > 0 ? group.owners : group.holders).map(short).join(' · ')}
              </p>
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

function creatorTone(status: TokenStatus): string {
  if (status === 'alive') return 'safe';
  if (status === 'rugged') return 'risk';
  // A dead creator is not "unknown": the grey neutral badge is reserved
  // for no data at all.
  if (status === 'dead') return 'caution';
  return 'neutral';
}

function CreatorBody({ creator }: { creator: CreatorReport }) {
  const { s } = useLang();
  if (creator.creator == null) {
    return <p className="fetch-note">{creator.note ?? 'The creator could not be identified.'}</p>;
  }
  return (
    <>
      <div className="holder-row">
        <span className="mono">{short(creator.creator)}</span>
        <span>{creator.source === 'mint-authority' ? s.deepMintAuthority : s.deepFirstMinter}</span>
      </div>
      {creator.tokens.length === 0 ? (
        <p className="fetch-note">
          {creator.note ??
            `No other token mint was created in the ${creator.txScanned} most recent transactions read for this wallet.`}
        </p>
      ) : (
        creator.tokens.map((token) => (
          <div key={token.mint}>
            <div className="holder-row">
              <span className="mono">{short(token.mint)}</span>
              <span className={`badge ${creatorTone(token.status)}`}>
                {statusLabel(token.status)}
              </span>
            </div>
            <p className="hint" style={{ margin: '0 0 6px' }}>
              {token.evidence}
            </p>
          </div>
        ))
      )}
      {creator.tokens.length > 0 && creator.note != null && (
        <p className="fetch-note">{creator.note}</p>
      )}
    </>
  );
}

function lockTone(status: LockReport['status']): string {
  if (status === 'burned' || status === 'locked') return 'safe';
  if (status === 'partial') return 'caution';
  if (status === 'unlocked') return 'risk';
  return 'neutral';
}

function LockSection({ lock }: { lock: LockReport }) {
  const { s } = useLang();
  return (
    <>
      <h3>
        {s.deepLiquidityLock}{' '}
        <span className={`badge ${lockTone(lock.status)}`}>{lockLabel(lock.status)}</span>
      </h3>
      <p className="hint" style={{ marginBottom: 6 }}>
        {lock.summary}
      </p>
      <div className="holder-row">
        <span>{s.deepLpBurned}</span>
        <span>{fmtPct(lock.burnedPct)}</span>
      </div>
      <div className="holder-row">
        <span>{s.deepLpLocked}</span>
        <span>{fmtPct(lock.lockedPct)}</span>
      </div>
      {lock.largestHolderPct != null && (
        <div className="holder-row">
          <span>{s.deepLargestLpHolder}</span>
          <span>{fmtPct(lock.largestHolderPct)}</span>
        </div>
      )}
      {lock.note != null && <p className="fetch-note">{lock.note}</p>}
    </>
  );
}

/** The deeper checks, on screen. Nothing here is part of the score. */
export default function DeepChecks({
  deep,
  busy,
  onRetry,
}: {
  deep: DeepCheck | null;
  busy: boolean;
  /** Run the deeper pass again, when something in it could not be read. */
  onRetry?: () => void;
}) {
  const { s } = useLang();
  if (busy) {
    return (
      <p className="loading" role="status">
        {s.deepLoading}
      </p>
    );
  }
  if (deep == null) return null;
  // A part that did not answer is retryable: the chain may answer the next
  // time, and an "unknown" the reader can ask again is worth more than one
  // they can only stare at.
  const incomplete =
    deep.bundle == null || deep.creator == null || deep.lock == null || deep.notes.length > 0;
  return (
    <>
      <h3>{s.deepHolderGroups}</h3>
      {deep.bundle == null ? (
        <p className="fetch-note">
          Holder data could not be read in this check, so the holders could not be grouped.
        </p>
      ) : (
        <BundleBody bundle={deep.bundle} />
      )}

      <h3>{s.deepCreator}</h3>
      {deep.creator == null ? (
        <p className="fetch-note">The creator&apos;s history could not be read in this check.</p>
      ) : (
        <CreatorBody creator={deep.creator} />
      )}

      {deep.lock == null ? (
        <>
          <h3>{s.deepLiquidityLock}</h3>
          <p className="fetch-note">The lock could not be checked in this check.</p>
        </>
      ) : (
        <LockSection lock={deep.lock} />
      )}

      {deep.notes.map((note) => (
        <p className="fetch-note" key={note}>
          {note}
        </p>
      ))}
      {onRetry != null && incomplete && (
        <button className="btn secondary" onClick={onRetry}>
          {s.deepRetry}
        </button>
      )}
    </>
  );
}
