import { nextSteps } from '../lib/nextsteps';
import type { DeepCheck } from '../lib/deep';
import type { TokenScan } from '../lib/scan';

/** The result, turned into what a reader should actually check next. */
export default function NextSteps({
  scan,
  deep,
  busy,
}: {
  scan: TokenScan;
  deep: DeepCheck | null;
  busy: boolean;
}) {
  const steps = nextSteps(scan, deep, busy);
  return (
    <>
      <h3>What to check next</h3>
      <ol className="next-steps">
        {steps.map((step) => (
          <li className={`next-step ${step.level}`} key={step.action}>
            <span className="step-action">{step.action}</span>
            <span className="step-because">{step.because}</span>
          </li>
        ))}
      </ol>
      <p className="hint" style={{ marginBottom: 0 }}>
        Checks to make, not advice to take.
        {busy ? ' The deeper checks are still running, so this list may grow.' : ''}
      </p>
    </>
  );
}
