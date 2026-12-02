import { fmtTokens, fmtUsdFine, sellStatusLabel, type SellReport } from '../lib/sellquote';

/** The honeypot proof, on screen: a buy quote, the matching sell quote, and
 *  what the round trip really costs. Nothing here is a trade — both numbers
 *  come from read-only quotes. */
export default function SellTest({ sell, symbol }: { sell: SellReport; symbol: string }) {
  const tone =
    sell.status === 'blocked'
      ? 'risk'
      : sell.warning != null
        ? 'caution'
        : sell.status === 'ok'
          ? 'safe'
          : 'neutral';
  const loss = sell.roundTripLossPct;
  return (
    <>
      <h3>
        Sell test <span className={`badge ${tone}`}>{sellStatusLabel(sell.status)}</span>
      </h3>
      <p className="hint" style={{ marginBottom: 6 }}>
        {sell.buyTokens == null
          ? 'Read-only quotes only: no buy quote came back, so just the sell side was tested. Nothing is signed, nothing is traded.'
          : 'Two read-only quotes: a small buy, then selling exactly what that buy would return. Nothing is signed, nothing is traded.'}
      </p>
      {sell.buyTokens != null ? (
        <div className="holder-row">
          <span>Buy {fmtUsdFine(sell.testUsd)}</span>
          <span>
            {fmtTokens(sell.buyTokens)} {symbol}
          </span>
        </div>
      ) : (
        <div className="holder-row">
          <span>Buy {fmtUsdFine(sell.testUsd)}</span>
          <span className="value-warn">no quote</span>
        </div>
      )}
      {sell.buyTokens != null && sell.sellUsd != null && (
        <div className="holder-row">
          <span>
            Sell {fmtTokens(sell.buyTokens)} {symbol}
          </span>
          <span>{fmtUsdFine(sell.sellUsd)}</span>
        </div>
      )}
      {loss != null && (
        <div className="holder-row">
          <span>Round trip cost</span>
          <span className={loss >= 25 ? 'value-risk' : loss >= 5 ? 'value-warn' : 'value-ok'}>
            {loss <= 0 ? '+' : '−'}
            {Math.abs(loss).toFixed(2)}%
          </span>
        </div>
      )}
      {sell.sellImpactPct != null && (
        <div className="holder-row">
          <span>Sell price impact</span>
          <span>{sell.sellImpactPct.toFixed(2)}%</span>
        </div>
      )}
      {sell.warning != null && <p className="warn-hint">{sell.warning}</p>}
      {sell.note != null && <p className="fetch-note">{sell.note}</p>}
    </>
  );
}
