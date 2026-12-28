import type { ExamRecord } from "./store";
import type { Question } from "./types";
import { sameSet } from "./ui";

/** Before the mode field existed, bank versions 1–2 used the original chapters. */
export function examMode(exam: ExamRecord): "legacy" | "current" {
  if (exam.mode) return exam.mode;
  return exam.bankVersion >= 3 ? "current" : "legacy";
}

export function isSelfAssessed(exam: ExamRecord, id: string): boolean {
  return examMode(exam) === "current" &&
    Array.isArray(exam.selfAssessed) && exam.selfAssessed.includes(id);
}

export function selfCount(exam: ExamRecord): number {
  return exam.questionIds.filter(id => isSelfAssessed(exam, id)).length;
}

/** Preserve a prior selection for undo. Never write a made-up answer into the paper. */
export function setSelfAssessed(exam: ExamRecord, id: string, on: boolean): void {
  if (exam.submittedAt || !exam.questionIds.includes(id) ||
      examMode(exam) !== "current") return;
  const ids = new Set(Array.isArray(exam.selfAssessed) ? exam.selfAssessed : []);
  if (on) ids.add(id);
  else ids.delete(id);
  exam.selfAssessed = [...ids];
}

export function earnsPoint(exam: ExamRecord, q: Question): boolean {
  return q.answer.length > 0 && (isSelfAssessed(exam, q.id) || sameSet(exam.answers[q.id] ?? [], q.answer));
}
