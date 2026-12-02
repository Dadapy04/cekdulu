import { fmtPct } from '../lib/format';
import { signalLabel, type BundleReport } from '../lib/bundle';
import { statusLabel, type CreatorReport, type TokenStatus } from '../lib/creator';
import { lockLabel, type LockReport } from '../lib/lockproof';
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
  return 'neutral';
}

function CreatorBody({ creator }: { creator: CreatorReport }) {
  if (creator.creator == null) {
    return <p className="fetch-note">{creator.note ?? 'The creator could not be identified.'}</p>;
  }
  return (
    <>
      <div className="holder-row">
        <span className="mono">{short(creator.creator)}</span>
        <span>{creator.source === 'mint-authority' ? 'mint authority' : 'first minter'}</span>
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
  return (
    <>
      <h3>
        Liquidity lock{' '}
        <span className={`badge ${lockTone(lock.status)}`}>{lockLabel(lock.status)}</span>
      </h3>
      <p className="hint" style={{ marginBottom: 6 }}>
        {lock.summary}
      </p>
      <div className="holder-row">
        <span>LP burned</span>
        <span>{fmtPct(lock.burnedPct)}</span>
      </div>
      <div className="holder-row">
        <span>LP locked (locker)</span>
        <span>{fmtPct(lock.lockedPct)}</span>
      </div>
      {lock.largestHolderPct != null && (
        <div className="holder-row">
          <span>Largest LP holder</span>
          <span>{fmtPct(lock.largestHolderPct)}</span>
        </div>
      )}
      {lock.unlockAt != null && (
        <div className="holder-row">
          <span>Unlocks</span>
          <span>{lock.unlockAt}</span>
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
  if (busy) {
    return (
      <p className="loading" role="status">
        Running the deeper checks… (holder groups, creator, LP lock)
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
      <h3>Holder groups</h3>
      {deep.bundle == null ? (
        <p className="fetch-note">
          Holder data could not be read in this check, so the holders could not be grouped.
        </p>
      ) : (
        <BundleBody bundle={deep.bundle} />
      )}

      <h3>Creator</h3>
      {deep.creator == null ? (
        <p className="fetch-note">The creator&apos;s history could not be read in this check.</p>
      ) : (
        <CreatorBody creator={deep.creator} />
      )}

      {deep.lock == null ? (
        <>
          <h3>Liquidity lock</h3>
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
          Retry the deeper checks
        </button>
      )}
    </>
  );
}
