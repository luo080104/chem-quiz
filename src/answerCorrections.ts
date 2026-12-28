import { isSelfAssessed } from "./examScoring";
import type { AppState, ExamRecord } from "./store";
import type { Bank } from "./types";

export const corrections = [
  { id: "CHEM-3B-095", version: 8, oldAnswer: "B", answer: "A", note: "第 445 题按配位圈异构的典型例子更正为 A。" },
  { id: "CHEM-3B-055", version: 7, oldAnswer: "E", answer: "D", note: "第 405 题按甲胺的电离平衡方程更正为 D。" },
  { id: "CHEM-3B-039", version: 6, oldAnswer: "D", answer: "C", note: "第 389 题按原表更正为 C。" },
  { id: "CHEM-3B-040", version: 6, oldAnswer: "B", answer: "D", note: "第 390 题结合第 389 题的甲胺数据更正为 D。" },
  { id: "CHEM-3A-055", version: 5, oldAnswer: "D", answer: "B", note: "第 305 题按教材更正为 B。" },
];

/** Only the latest practice selection survives in a backup. */
export function correctLatestPractice(s: AppState, version: number): void {
  if (s.bankId !== "chem-250") return;
  for (const change of corrections) {
    if (version >= change.version) correctOne(s, change);
  }
}

function correctOne(s: AppState, { id, answer, oldAnswer }: typeof corrections[number]): void {
  const r = s.practice.records?.[id];
  if (!r?.attempts || !Array.isArray(r.lastAnswer) || r.lastAnswer.length !== 1) return;
  const w = s.wrongbook[id];
  // Checking both selection and old verdict makes repeated reloads/imports a no-op.
  if (r.lastAnswer[0] === answer && r.lastCorrect === false && r.wrongCount > 0) {
    r.lastCorrect = true;
    r.wrongCount--;
    r.correctCount++;
    if (!r.wrongCount) {
      delete s.wrongbook[id];
      s.archivedWrong = s.archivedWrong.filter(q => q !== id);
    } else if (w) {
      w.wrongCount = r.wrongCount;
      w.correctAfterWrong++;
      w.needsCorrection = false;
      // The previous last error time was overwritten. Only the first is recoverable.
      w.lastWrongAt = r.wrongCount === 1 ? w.firstWrongAt : 0;
    }
  } else if (r.lastAnswer[0] === oldAnswer && r.lastCorrect === true && r.correctCount > 0) {
    r.lastCorrect = false;
    r.correctCount--;
    r.wrongCount++;
    s.archivedWrong = s.archivedWrong.filter(q => q !== id);
    s.wrongbook[id] = {
      questionId: id, firstWrongAt: w?.firstWrongAt ?? r.lastPracticedAt,
      lastWrongAt: r.lastPracticedAt, wrongCount: r.wrongCount,
      correctAfterWrong: Math.max(0, (w?.correctAfterWrong ?? 0) - 1),
      needsCorrection: true, mastered: false,
    };
  }
}

/** Return a separate score only when the original grade can be verified against the old key. */
export function correctedScore(exam: ExamRecord, bank: Bank): number | null {
  const graded = exam.gradedVersion ?? exam.bankVersion;
  if (!exam.submittedAt || exam.correctCount == null || !exam.answers || !Number.isInteger(graded) ||
      exam.bankId !== "chem-250" || exam.bankId !== bank.meta.bankId || exam.mode === "legacy" ||
      exam.questionIds.length !== exam.total) return null;
  const changes = corrections.filter(c => graded < c.version && c.version <= bank.meta.version &&
    exam.questionIds.includes(c.id));
  if (!changes.length) return null;
  let affected = false;
  let delta = 0;
  for (const { id, oldAnswer, answer } of changes) {
    if (isSelfAssessed(exam, id)) continue;
    const pick = exam.answers[id] ?? [];
    if (!Array.isArray(pick) || pick.length > 1) return null;
    if (pick[0] === answer || pick[0] === oldAnswer) {
      affected = true;
      delta += pick[0] === answer ? 1 : -1;
    }
  }
  // Two changed verdicts can cancel each other while both still matter on review.
  if (!affected || new Set(exam.questionIds).size !== exam.total) return null;
  const keys = new Map(bank.questions.map(q => [q.id, q.answer]));
  let score = 0;
  for (const id of exam.questionIds) {
    const key = keys.get(id);
    if (!key?.length) return null;
    if (isSelfAssessed(exam, id)) { score++; continue; }
    const pick = exam.answers[id] || [];
    if (!Array.isArray(pick)) return null;
    if (pick.length === key.length && key.every(k => pick.includes(k))) score++;
  }
  return score === exam.correctCount + delta ? score : null;
}
