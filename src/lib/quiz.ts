// The Learn quiz: one question per lesson, checked against the lessons.
//
// The questions themselves live in the language dicts (src/lib/i18n.ts),
// so the quiz reads in whatever language the header toggle picked. This
// file holds only the logic: which lesson each question belongs to, which
// option is correct, and the score. The correct option is always the one
// whose words come from the lesson itself — the offline self-test checks
// that against the English dict, so a question can never drift away from
// what its lesson teaches.
//
// A question's "why" is the lesson's one-line rule when it has one, else
// the first sentence of its rarely-known fact. Same rule, same source.

import { LESSONS, type Lesson } from './lessons';

/** One quiz question: its lesson, and which of its four options is right.
 *  The option order is fixed across languages, so the correct index never
 *  depends on the translation. */
export interface QuizMeta {
  id: string;
  lessonId: string;
  correctIndex: number;
}

export const QUIZ_META: QuizMeta[] = [
  { id: 'drainer', lessonId: 'drainer', correctIndex: 0 },
  { id: 'rug', lessonId: 'rug', correctIndex: 2 },
  { id: 'phishing', lessonId: 'phishing', correctIndex: 3 },
  { id: 'honeypot', lessonId: 'honeypot', correctIndex: 1 },
];

/** The lesson a question belongs to, or undefined when the id is wrong. */
export function quizLesson(meta: QuizMeta): Lesson | undefined {
  return LESSONS.find((lesson) => lesson.id === meta.lessonId);
}

/** The takeaway shown after an answer: the lesson's one-line rule when it
 *  has one, else the first sentence of its rarely-known fact. */
export function lessonTakeaway(lesson: Lesson): string {
  if (lesson.rule != null && lesson.rule !== '') return lesson.rule;
  const first = lesson.unknown.split(/(?<=[.!?])\s/)[0];
  return first != null && first !== '' ? first : lesson.unknown;
}

/** How many answers are right. Answers are option indexes per question,
 *  in QUIZ_META order; a missing or out-of-range answer counts as wrong. */
export function scoreQuiz(answers: (number | null)[]): number {
  let score = 0;
  for (let i = 0; i < QUIZ_META.length; i++) {
    if (answers[i] === QUIZ_META[i].correctIndex) score++;
  }
  return score;
}

/** True when every question maps to a different real lesson. */
export function quizCoversAllLessons(): boolean {
  const ids = QUIZ_META.map((q) => q.lessonId);
  return (
    ids.length === LESSONS.length && new Set(ids).size === ids.length &&
    ids.every((id) => LESSONS.some((lesson) => lesson.id === id))
  );
}
