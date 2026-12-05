// The Learn quiz: one question per lesson, instant feedback, a score at
// the end. Question text comes from the language dict (so the quiz reads
// in the header language); the logic — which option is right, the score —
// comes from src/lib/quiz.ts and never depends on the translation.

import { useState } from 'react';
import { QUIZ_META, scoreQuiz } from '../lib/quiz';
import { useLang } from '../lib/language';
import type { Dict } from '../lib/i18n';

function cap(id: string): string {
  return id.charAt(0).toUpperCase() + id.slice(1);
}

export default function LearnQuiz() {
  const { s } = useLang();
  const [started, setStarted] = useState(false);
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [answers, setAnswers] = useState<(number | null)[]>([]);
  const [done, setDone] = useState(false);

  // The dict holds every question string; this accessor keeps the dynamic
  // key lookup in one place.
  const qs = (key: keyof Dict): string => s[key] as string;

  const meta = QUIZ_META[index];
  const total = QUIZ_META.length;

  const questionText = qs(`quiz${cap(meta.id)}Q` as keyof Dict);
  const options = [0, 1, 2, 3].map((i) =>
    qs(`quiz${cap(meta.id)}O${i}` as keyof Dict),
  );
  const why = qs(`quiz${cap(meta.id)}Why` as keyof Dict);
  const isLast = index === total - 1;

  const pick = (option: number) => {
    if (picked != null) return;
    setPicked(option);
    setAnswers((prev) => {
      const next = [...prev];
      next[index] = option;
      return next;
    });
  };

  const next = () => {
    if (isLast) {
      setDone(true);
      return;
    }
    setIndex((i) => i + 1);
    setPicked(null);
  };

  const retry = () => {
    setStarted(false);
    setIndex(0);
    setPicked(null);
    setAnswers([]);
    setDone(false);
  };

  if (!started) {
    return (
      <div className="card">
        <h2>{s.quizTitle}</h2>
        <p className="hint">{s.quizIntro}</p>
        <button type="button" className="btn" onClick={() => setStarted(true)}>
          {s.quizStart}
        </button>
      </div>
    );
  }

  if (done) {
    const score = scoreQuiz(answers);
    const message =
      score === total ? s.quizScoreAll : score === 0 ? s.quizScoreNone : s.quizScoreSome;
    return (
      <div className="card" aria-live="polite">
        <h2>{s.quizTitle}</h2>
        <p className="hint">
          {s.quizScore(score, total)} — {message}
        </p>
        <button type="button" className="btn secondary" onClick={retry}>
          {s.quizRetry}
        </button>
      </div>
    );
  }

  return (
    <div className="card" aria-live="polite">
      <h2>{s.quizTitle}</h2>
      <p className="hint">{s.quizProgress(index + 1, total)}</p>
      <p className="quiz-question">{questionText}</p>
      <div className="quiz-options">
        {options.map((option, i) => {
          const isCorrect = i === meta.correctIndex;
          const isPicked = i === picked;
          const cls =
            picked == null
              ? ''
              : isCorrect
                ? ' correct'
                : isPicked
                  ? ' wrong'
                  : '';
          return (
            <button
              key={option}
              type="button"
              className={`btn secondary quiz-option${cls}`}
              disabled={picked != null}
              onClick={() => pick(i)}
            >
              {option}
            </button>
          );
        })}
      </div>
      {picked != null && (
        <>
          <p className="quiz-feedback">
            {picked === meta.correctIndex ? (
              <strong>{s.quizCorrect}</strong>
            ) : (
              <>
                <strong>{s.quizWrong}</strong> {options[meta.correctIndex]}
              </>
            )}
          </p>
          <p className="hint">
            {s.quizWhyLabel} {why}
          </p>
          <button type="button" className="btn" onClick={next}>
            {isLast ? s.quizSeeScore : s.quizNext}
          </button>
        </>
      )}
    </div>
  );
}
