/**
 * Local learning-record store. Everything lives in the phone's own browser
 * (localStorage). No account, no server. Clearing browser data erases it,
 * so the app provides export/import backups.
 */

import { correctLatestPractice } from "./answerCorrections";

export const STORAGE_KEY = "chemquiz.state.v1";
export const SCHEMA_VERSION = 1;

export interface QuestionRecord {
  questionId: string;
  attempts: number;
  correctCount: number;
  wrongCount: number;
  lastAnswer: string[];
  lastCorrect: boolean | null; // null = not scored (answer not yet audited)
  lastPracticedAt: number;
  mastered: boolean;
  flagged?: boolean;
}

export interface WrongbookEntry {
  questionId: string;
  firstWrongAt: number;
  lastWrongAt: number;
  wrongCount: number;
  correctAfterWrong: number;
  needsCorrection?: boolean; // Absent in older v1 backups.
  mastered: boolean;
}

export interface ExamRecord {
  id: string;
  seed?: number; // Older papers also stored their shuffle seed.
  bankVersion: number;
  gradedVersion?: number; // A saved draft can be submitted after an answer-key update.
  bankId: string;
  mode?: "legacy" | "current";
  // Neither practice group modifies the submitted answers or score.
  remainingAnswers?: Record<string, string[]>;
  replayAnswers?: Record<string, string[]>;
  replayMistakes?: Record<string, string[]>;
  selfAssessed?: string[];
  questionIds: string[];
  startedAt: number;
  submittedAt: number | null;
  elapsedMs: number;
  lastTickAt: number;
  answers: Record<string, string[]>;
  correctCount: number | null;
  total: number;
  cursor: number;
}

export interface ArchivedBank {
  bankId: string;
  bankVersion: number | null;
  archivedAt: number;
  practice: AppState["practice"];
  wrongbook: Record<string, WrongbookEntry>;
}

export { examMode } from "./examScoring";

export type ReviewKind = "wrong" | "flag";

export interface ReviewRound {
  order: string[];
  answered: string[];
  cursor?: string;
}

export interface AppState {
  schema: number;
  bankId: string | null;
  bankVersion: number | null;
  practice: {
    newKnown?: string[];
    newCursor?: string;
    reviews?: Partial<Record<ReviewKind, ReviewRound>>;
    recall?: import("./recall").RecallProgress;
    lastIndex: number;
    lastQuestionId: string | null;
    updatedAt: number;
    records: Record<string, QuestionRecord>;
  };
  wrongbook: Record<string, WrongbookEntry>;
  exams: ExamRecord[];
  activeExamId: string | null;
  archivedBanks: Record<string, ArchivedBank>;
  archivedWrong: string[];
  archivedFlagged: string[];
}

export function emptyState(): AppState {
  return {
    schema: SCHEMA_VERSION,
    bankId: null,
    bankVersion: null,
    practice: { lastIndex: 0, lastQuestionId: null, updatedAt: 0, records: {} },
    wrongbook: {},
    exams: [],
    activeExamId: null,
    archivedBanks: {},
    archivedWrong: [],
    archivedFlagged: [],
  };
}

/**
 * Bind the app to a bank. If the bank id changed, archive the previous bank's
 * practice/wrongbook under its own id (so IDs from a different bank never get
 * mis-matched) and start a fresh active bank. A version bump within the SAME
 * bank id keeps records (IDs are stable across revisions).
 */
export function switchBank(bankId: string, bankVersion: number): boolean {
  const s = state();
  if (s.bankId === bankId) {
    correctLatestPractice(s, bankVersion);
    s.bankVersion = bankVersion;
    persist();
    return false;
  }
  const hasData =
    Object.keys(s.practice.records).length > 0 || Object.keys(s.wrongbook).length > 0 || !!s.practice.newKnown?.length;
  if (s.bankId && hasData) {
    s.archivedBanks[s.bankId] = {
      bankId: s.bankId,
      bankVersion: s.bankVersion,
      archivedAt: nowMs(),
      practice: s.practice,
      wrongbook: s.wrongbook,
    };
  }
  s.bankId = bankId;
  s.bankVersion = bankVersion;
  s.practice = emptyState().practice;
  s.wrongbook = {};
  s.activeExamId = null;
  persist();
  return true;
}

function restoreWrongbook(saved: AppState): AppState["wrongbook"] {
  const entries = saved.wrongbook || {};
  for (const [id, entry] of Object.entries(entries)) {
    if (!entry || typeof entry !== "object" || typeof entry.needsCorrection === "boolean") continue;
    const last = saved.practice?.records?.[id];
    // Equal times or an unscored last answer cannot establish the order.
    entry.needsCorrection = !(entry.correctAfterWrong > 0 && last?.lastCorrect === true
      && last.lastPracticedAt > entry.lastWrongAt);
  }
  return entries;
}

export function loadState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyState();
    const parsed = JSON.parse(raw) as AppState;
    // shallow merge to tolerate older/partial states
    const base = emptyState();
    return {
      ...base,
      ...parsed,
      practice: { ...base.practice, ...(parsed.practice || {}) },
      wrongbook: restoreWrongbook(parsed),
      exams: parsed.exams || [],
      archivedBanks: parsed.archivedBanks || {},
      archivedWrong: parsed.archivedWrong || [],
      archivedFlagged: parsed.archivedFlagged || [],
    };
  } catch {
    return emptyState();
  }
}

export function saveState(state: AppState): void {
  state.schema = SCHEMA_VERSION;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

let cache: AppState | null = null;
export function state(): AppState {
  if (!cache) cache = loadState();
  return cache;
}
export function persist(): void {
  if (cache) saveState(cache);
}
export function reloadState(): AppState {
  cache = loadState();
  return cache;
}

export function uid(prefix = "id"): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/** Seeded shuffle for reproducible practice rounds. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Sample n items without replacement, deterministically from seed. */
export function sampleIds<T>(ids: T[], n: number, seed: number): T[] {
  const pool = ids.slice();
  const rand = mulberry32(seed);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, Math.min(n, pool.length));
}

export function nowMs(): number {
  return Date.now();
}

export function ensureRecord(questionId: string): QuestionRecord {
  const s = state();
  if (!s.practice.records[questionId]) {
    s.practice.records[questionId] = {
      questionId,
      attempts: 0,
      correctCount: 0,
      wrongCount: 0,
      lastAnswer: [],
      lastCorrect: null,
      lastPracticedAt: 0,
      mastered: false,
    };
  }
  return s.practice.records[questionId];
}

/**
 * Record a practice answer. Historical wrongs are never erased: a later
 * correct answer resolves the current mistake and increments the lifetime count.
 */
export function recordPracticeAnswer(
  questionId: string,
  chosen: string[],
  correct: boolean | null
): void {
  const s = state();
  const r = ensureRecord(questionId);
  r.attempts += 1;
  r.lastAnswer = chosen.slice();
  r.lastCorrect = correct;
  r.lastPracticedAt = nowMs();
  if (correct === true) {
    r.correctCount += 1;
    if (s.wrongbook[questionId]) {
      s.wrongbook[questionId].correctAfterWrong += 1;
      s.wrongbook[questionId].needsCorrection = false;
    }
  } else if (correct === false) {
    r.wrongCount += 1;
    // A fresh wrong re-activates the item if it had been archived ("曾经错过").
    s.archivedWrong = s.archivedWrong.filter((x) => x !== questionId);
    const wb = s.wrongbook[questionId];
    if (wb) {
      wb.lastWrongAt = nowMs();
      wb.wrongCount += 1;
      wb.needsCorrection = true;
    } else {
      s.wrongbook[questionId] = {
        questionId,
        firstWrongAt: nowMs(),
        lastWrongAt: nowMs(),
        wrongCount: 1,
        correctAfterWrong: 0,
        needsCorrection: true,
        mastered: false,
      };
    }
  }
  persist();
}

/** Practiced = at least one submitted attempt on that distinct question. */
export function practicedQuestionIds(): string[] {
  return Object.values(state().practice.records)
    .filter((r) => r.attempts > 0)
    .map((r) => r.questionId);
}

/** Active wrong list = wrong entries not moved to "曾经错过". */
export function activeWrongIds(): string[] {
  const s = state();
  return Object.keys(s.wrongbook).filter((id) => !s.archivedWrong.includes(id));
}

/** Archived wrong list = "曾经错过" (moved out, restorable). */
export function archivedWrongIds(): string[] {
  const s = state();
  return s.archivedWrong.filter((id) => !!s.wrongbook[id]);
}

// Drop round membership immediately so restoring the same ID makes it unanswered again.
function leaveReview(kind: ReviewKind, id: string): void {
  const round = state().practice.reviews?.[kind];
  if (!round || !Array.isArray(round.order) || !Array.isArray(round.answered)) return;
  const index = round.order.indexOf(id);
  if (index < 0) return;
  round.order.splice(index, 1);
  round.answered = round.answered.filter(q => q !== id);
  if (round.cursor === id) round.cursor = round.order[index] ?? round.order[0];
}

export function archiveWrong(questionId: string): void {
  leaveReview("wrong", questionId);
  const s = state();
  if (!s.archivedWrong.includes(questionId)) s.archivedWrong.push(questionId);
  persist();
}

export function unarchiveWrong(questionId: string): void {
  const s = state();
  if (s.wrongbook[questionId]) s.wrongbook[questionId].needsCorrection = true;
  s.archivedWrong = s.archivedWrong.filter((x) => x !== questionId);
  persist();
}

export function toggleFlag(questionId: string): boolean {
  const r = ensureRecord(questionId);
  r.flagged = !r.flagged;
  const s = state();
  if (r.flagged) s.archivedFlagged = s.archivedFlagged.filter((x) => x !== questionId);
  else leaveReview("flag", questionId);
  persist();
  return !!r.flagged;
}

/** Turn flag off and keep it in "曾经不懂". */
export function removeFlag(questionId: string): void {
  const s = state();
  const r = ensureRecord(questionId);
  r.flagged = false;
  leaveReview("flag", questionId);
  if (!s.archivedFlagged.includes(questionId)) s.archivedFlagged.push(questionId);
  persist();
}

export function unarchiveFlagged(questionId: string): void {
  const s = state();
  s.archivedFlagged = s.archivedFlagged.filter((x) => x !== questionId);
  const r = ensureRecord(questionId);
  r.flagged = true;
  persist();
}

export function isFlagged(questionId: string): boolean {
  return !!state().practice.records[questionId]?.flagged;
}

/** Active flagged list (excludes "曾经不懂"). */
export function flaggedQuestionIds(): string[] {
  const s = state();
  return Object.values(s.practice.records)
    .filter((r) => r.flagged && !s.archivedFlagged.includes(r.questionId))
    .map((r) => r.questionId);
}

export function archivedFlaggedIds(): string[] {
  return state().archivedFlagged.slice();
}

export function exportBackup(): string {
  const s = state();
  return JSON.stringify(
    {
      app: "chem-quiz",
      exportedAt: new Date().toISOString(),
      bankId: s.bankId,
      bankVersion: s.bankVersion,
      state: s,
    },
    null,
    2
  );
}

export interface ImportResult {
  ok: boolean;
  message: string;
}

export function importBackup(text: string): ImportResult {
  try {
    const data = JSON.parse(text);
    const incoming: AppState | undefined = data.state || data;
    if (!incoming || !incoming.practice || typeof incoming.practice !== "object" || Array.isArray(incoming.practice)) {
      return { ok: false, message: "文件格式无法识别（缺少 practice 字段）" };
    }
    const bankIds = [data.bankId, incoming.bankId].filter((id) => id != null);
    const chemicalBank = (id: unknown) => typeof id === "string" && id.startsWith("chem-");
    const ids = [
      ...Object.keys(incoming.practice.records || {}),
      ...Object.keys(incoming.wrongbook || {}),
      ...(incoming.exams || []).flatMap((exam) => exam.questionIds || []),
    ];
    // Early raw exports can identify themselves by their bank or question IDs.
    if ((data.app != null && data.app !== "chem-quiz") ||
        bankIds.some((id) => !chemicalBank(id)) ||
        (!data.app && !bankIds.length && !(ids.length && ids.every((id) => id.startsWith("CHEM-"))))) {
      return { ok: false, message: "无法确认为化学刷题备份，请选择化学站导出的文件。本机记录已保留。" };
    }
    const restored: AppState = {
      ...emptyState(),
      ...incoming,
      bankId: incoming.bankId ?? data.bankId ?? state().bankId,
      practice: { ...emptyState().practice, ...(incoming.practice || {}) },
      wrongbook: restoreWrongbook(incoming),
      exams: incoming.exams || [],
      archivedBanks: incoming.archivedBanks || {},
      archivedWrong: incoming.archivedWrong || [],
      archivedFlagged: incoming.archivedFlagged || [],
    };
    const active = state();
    if (restored.bankId === active.bankId && active.bankVersion != null) {
      correctLatestPractice(restored, active.bankVersion);
      restored.bankVersion = active.bankVersion;
    }
    saveState(restored);
    cache = restored;
    return { ok: true, message: "导入成功，学习记录已恢复" };
  } catch (e) {
    return { ok: false, message: "导入失败：不是有效的 JSON 备份文件" };
  }
}

export function clearLearningData(): void {
  const s = emptyState();
  cache = s;
  saveState(s);
}
