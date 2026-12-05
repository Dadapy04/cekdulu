import {
  fmtTokens,
  fmtUsdFine,
  roundTripLabel,
  sellStatusLabel,
  type SellReport,
} from '../lib/sellquote';
import { FALLBACK_SELL_TOKENS } from '../lib/proxy';
import { useLang } from '../lib/language';

/** The honeypot proof, on screen: a buy quote, the matching sell quote, and
 *  what the round trip really costs. Nothing here is a trade — both numbers
 *  come from read-only quotes. */
export default function SellTest({ sell, symbol }: { sell: SellReport; symbol: string }) {
  const { s } = useLang();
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
        {s.sellTestTitle} <span className={`badge ${tone}`}>{sellStatusLabel(sell.status)}</span>
      </h3>
      <p className="hint" style={{ marginBottom: 6 }}>
        {sell.buyTokens == null ? s.sellTestHintSellOnly : s.sellTestHintBuySell}
      </p>
      {sell.buyTokens != null ? (
        <div className="holder-row">
          <span>{s.sellTestBuy(fmtUsdFine(sell.testUsd))}</span>
          <span>
            {fmtTokens(sell.buyTokens)} {symbol}
          </span>
        </div>
      ) : (
        <div className="holder-row">
          <span>{s.sellTestBuy(fmtUsdFine(sell.testUsd))}</span>
          <span className="value-warn">{s.sellTestNoQuote}</span>
        </div>
      )}
      {sell.buyTokens != null && sell.sellUsd != null && (
        <div className="holder-row">
          <span>
            {s.sellTestSell(fmtTokens(sell.buyTokens), symbol)}
          </span>
          <span>{fmtUsdFine(sell.sellUsd)}</span>
        </div>
      )}
      {/* No buy quote, but the sell side was still tested on a fixed
          amount: hiding its figure would claim the sell was never tried. */}
      {sell.buyTokens == null && sell.sellUsd != null && (
        <div className="holder-row">
          <span>
            {s.sellTestSell(String(FALLBACK_SELL_TOKENS), symbol)}
          </span>
          <span>{fmtUsdFine(sell.sellUsd)}</span>
        </div>
      )}
      {loss != null && (
        <div className="holder-row">
          <span>{s.sellTestRoundTrip}</span>
          <span className={loss >= 25 ? 'value-risk' : loss >= 5 ? 'value-warn' : 'value-ok'}>
            {roundTripLabel(loss)}
          </span>
        </div>
      )}
      {sell.sellImpactPct != null && (
        <div className="holder-row">
          <span>{s.sellTestImpact}</span>
          <span>{sell.sellImpactPct.toFixed(2)}%</span>
        </div>
      )}
      {sell.warning != null && <p className="warn-hint">{sell.warning}</p>}
      {sell.note != null && <p className="fetch-note">{sell.note}</p>}
    </>
  );
}
