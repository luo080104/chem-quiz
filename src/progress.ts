import { getBank } from "./bank";
import { isSelfAssessed } from "./examScoring";
import { practicedQuestionIds, state } from "./store";

/** Count known questions toward coverage without creating answers or altering scores. */
export function studyProgress(bank = getBank()) {
  const { practice, exams } = state();
  const current = new Set(bank.questions.map(q => q.id));
  const completed = new Set(practicedQuestionIds().filter(id => current.has(id)));
  const practiced = completed.size;
  if (Array.isArray(practice.newKnown)) {
    for (const id of practice.newKnown) if (current.has(id)) completed.add(id);
  }
  for (const exam of exams) {
    if (!exam.submittedAt || exam.bankId !== bank.meta.bankId || !exam.selfAssessed?.length) continue;
    for (const id of exam.questionIds) {
      if (current.has(id) && isSelfAssessed(exam, id)) completed.add(id);
    }
  }
  return { completed, practiced, knownOnly: completed.size - practiced };
}
