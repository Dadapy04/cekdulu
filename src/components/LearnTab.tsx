import { LESSONS, type Lesson } from '../lib/lessons';
import type { TabId } from '../lib/tabs';
import type { Dict } from '../lib/i18n';
import { useLang } from '../lib/language';
import LearnQuiz from './LearnQuiz';

/** The lesson text in the current language. English reads straight from
 *  LESSONS; every other language reads from the dict, keyed by lesson id.
 *  Steps, example, unknown fact and rule all travel together, so a lesson
 *  can never be half-translated. */
function localizedLesson(s: Dict, lesson: Lesson): Lesson {
  const cap = lesson.id.charAt(0).toUpperCase() + lesson.id.slice(1);
  const key = (suffix: string) => `lesson${cap}${suffix}` as keyof Dict;
  return {
    ...lesson,
    title: s[key('Title')] as string,
    steps: s[key('Steps')] as string[],
    example: s[key('Example')] as string,
    unknown: s[key('Unknown')] as string,
    rule: s[key('Rule')] as string | undefined,
  };
}

function LessonCard({
  lesson,
  index,
  onOpenTab,
}: {
  lesson: Lesson;
  index: number;
  onOpenTab: (tab: TabId, mode?: 'token' | 'wallet') => void;
}) {
  const { s } = useLang();
  return (
    <div className="card lesson">
      <h2>
        <span className="lesson-number" aria-hidden="true">
          {index + 1}
        </span>
        {lesson.title}
      </h2>

      <h3>{s.lessonHow}</h3>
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

      <h3>{s.lessonExample}</h3>
      <p className="lesson-example">{lesson.example}</p>

      {lesson.rule != null && lesson.rule !== '' && (
        <p className="lesson-rule">
          <strong>{s.lessonRuleLabel}</strong> {lesson.rule}
        </p>
      )}

      <h3>{s.lessonUnknown}</h3>
      <p className="lesson-unknown">{lesson.unknown}</p>

      <h3>{s.lessonCheckFirst}</h3>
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
  const { s } = useLang();
  return (
    <div>
      <div className="card">
        <h2>{s.learnTitle}</h2>
        <p className="hint">{s.learnIntro}</p>
        <p className="hint" style={{ marginBottom: 0 }}>
          {s.learnDisclaimer}
        </p>
      </div>

      {LESSONS.map((lesson, index) => (
        <LessonCard
          key={lesson.id}
          lesson={localizedLesson(s, lesson)}
          index={index}
          onOpenTab={onOpenTab}
        />
      ))}

      <LearnQuiz />
    </div>
  );
}
