import { nextSteps } from '../lib/nextsteps';
import type { DeepCheck } from '../lib/deep';
import type { TokenScan } from '../lib/scan';
import { useLang } from '../lib/language';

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
  const { s } = useLang();
  const steps = nextSteps(scan, deep, busy);
  return (
    <>
      <h3>{s.nextStepsTitle}</h3>
      <ol className="next-steps">
        {steps.map((step) => (
          <li className={`next-step ${step.level}`} key={step.action}>
            <span className="step-action">{step.action}</span>
            <span className="step-because">{step.because}</span>
          </li>
        ))}
      </ol>
      <p className="hint" style={{ marginBottom: 0 }}>
        {s.nextStepsHint}
        {busy ? s.nextStepsHintBusy : ''}
      </p>
    </>
  );
}
