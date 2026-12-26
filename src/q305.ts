import type { AppState, ExamRecord } from "./store";
import type { Bank } from "./types";

export const Q305 = "CHEM-3A-055";

/** Bank v5 changed D to B. Only the latest practice selection survives in a backup. */
export function correctLast305(s: AppState, version: number): void {
  if (version < 5 || s.bankId !== "chem-250") return;
  const r = s.practice.records?.[Q305];
  if (!r?.attempts || !Array.isArray(r.lastAnswer) || r.lastAnswer.length !== 1) return;
  const w = s.wrongbook[Q305];
  // Checking both selection and old verdict makes repeated reloads/imports a no-op.
  if (r.lastAnswer[0] === "B" && r.lastCorrect === false && r.wrongCount > 0) {
    r.lastCorrect = true;
    r.wrongCount--;
    r.correctCount++;
    if (!r.wrongCount) {
      delete s.wrongbook[Q305];
      s.archivedWrong = s.archivedWrong.filter(id => id !== Q305);
    } else if (w) {
      w.wrongCount = r.wrongCount;
      w.correctAfterWrong++;
      w.needsCorrection = false;
      // The previous last error time was overwritten. Only the first is recoverable.
      w.lastWrongAt = r.wrongCount === 1 ? w.firstWrongAt : 0;
    }
  } else if (r.lastAnswer[0] === "D" && r.lastCorrect === true && r.correctCount > 0) {
    r.lastCorrect = false;
    r.correctCount--;
    r.wrongCount++;
    s.archivedWrong = s.archivedWrong.filter(id => id !== Q305);
    s.wrongbook[Q305] = {
      questionId: Q305, firstWrongAt: w?.firstWrongAt ?? r.lastPracticedAt,
      lastWrongAt: r.lastPracticedAt, wrongCount: r.wrongCount,
      correctAfterWrong: Math.max(0, (w?.correctAfterWrong ?? 0) - 1),
      needsCorrection: true, mastered: false,
    };
  }
}

/** Return a separate score only when the original grade can be verified against the old key. */
export function correctedScore(exam: ExamRecord, bank: Bank): number | null {
  if (!exam.submittedAt || exam.correctCount == null || exam.bankVersion >= 5 ||
      bank.meta.version < 5 || exam.bankId !== bank.meta.bankId || exam.mode === "legacy" ||
      !exam.questionIds.includes(Q305) || exam.questionIds.length !== exam.total) return null;
  const chosen = exam.answers?.[Q305];
  if (!Array.isArray(chosen) || chosen.length !== 1 || !["B", "D"].includes(chosen[0])) return null;
  const keys = new Map(bank.questions.map(q => [q.id, q.answer]));
  let score = 0;
  for (const id of exam.questionIds) {
    const key = keys.get(id);
    if (!key?.length) return null;
    const pick = exam.answers[id] || [];
    if (pick.length === key.length && key.every(k => pick.includes(k))) score++;
  }
  const delta = chosen[0] === "B" ? 1 : -1;
  return score === exam.correctCount + delta ? score : null;
}
