import { examMode, type ExamRecord } from "./store";
import type { Question } from "./types";
import { sameSet } from "./ui";

export function oldQuestions(questions: Question[]): Question[] {
  return questions.filter(q => ["chapter1a", "chapter1b", "chapter1c"].includes(q.label));
}

/** A round belongs to one submitted 100-question paper, even after a newer exam. */
export function legacyRound(questions: Question[], exam?: ExamRecord) {
  if (!exam?.submittedAt || examMode(exam) !== "legacy" || exam.questionIds.length !== 100) return null;
  const old = oldQuestions(questions);
  const bank = new Map(old.map(q => [q.id, q]));
  const used = new Set(exam.questionIds);
  if (old.length !== 250 || bank.size !== 250 || used.size !== 100 || exam.questionIds.some(id => !bank.has(id))) return null;
  const remaining = old.filter(q => !used.has(q.id));
  const answers = exam.remainingAnswers || {};
  const missed = (q: Question, chosen?: string[]) =>
    Boolean(chosen?.length && q.answer.length && !sameSet(chosen, q.answer));
  const originalWrong = exam.questionIds.map(id => bank.get(id)!).filter(q => missed(q, exam.answers[q.id]));
  const additionalWrong = remaining.filter(q => missed(q, answers[q.id]));
  const wrong = [...originalWrong, ...additionalWrong];
  const done = remaining.filter(q => answers[q.id]?.length).length;
  const next = remaining.findIndex(q => !answers[q.id]?.length);
  return { remaining, wrong, done, next: Math.max(0, next), originalWrong, additionalWrong };
}
