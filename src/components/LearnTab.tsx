import { LESSONS, type Lesson } from '../lib/lessons';
import type { TabId } from '../lib/tabs';

function LessonCard({
  lesson,
  index,
  onOpenTab,
}: {
  lesson: Lesson;
  index: number;
  onOpenTab: (tab: TabId, mode?: 'token' | 'wallet') => void;
}) {
  return (
    <div className="card lesson">
      <h2>
        <span className="lesson-number" aria-hidden="true">
          {index + 1}
        </span>
        {lesson.title}
      </h2>

      <h3>How the trap works</h3>
      <ol className="lesson-steps">
        {lesson.steps.map((step, i) => (
          <li key={step}>
            <span className="lesson-step-number" aria-hidden="true">
              {i + 1}
            </span>
            <span>{step}</span>
          </li>
        ))}
      </ol>

      <h3>An example</h3>
      <p className="lesson-example">{lesson.example}</p>

      {lesson.rule != null && (
        <p className="lesson-rule">
          <strong>One line to remember:</strong> {lesson.rule}
        </p>
      )}

      <h3>Something most people don&apos;t know</h3>
      <p className="lesson-unknown">{lesson.unknown}</p>

      <h3>Check first</h3>
      <div className="btn-row">
        {lesson.actions.map((action) => (
          <button
            key={action.label}
            type="button"
            className="btn secondary"
            onClick={() => onOpenTab(action.tab, action.mode)}
          >
            {action.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function LearnTab({
  onOpenTab,
}: {
  onOpenTab: (tab: TabId, mode?: 'token' | 'wallet') => void;
}) {
  return (
    <div>
      <div className="card">
        <h2>Learn the four traps</h2>
        <p className="hint">
          Four ways people lose crypto, in plain words. Each one is a real pattern —
          once you have seen it, the next message that uses it is much easier to
          spot. Read one card, then use the check it links to on something you
          actually received.
        </p>
        <p className="hint" style={{ marginBottom: 0 }}>
          This is a lesson, not advice to buy or sell anything, and it is not
          financial advice.
        </p>
      </div>

      {LESSONS.map((lesson, index) => (
        <LessonCard
          key={lesson.id}
          lesson={lesson}
          index={index}
          onOpenTab={onOpenTab}
        />
      ))}
    </div>
  );
}
