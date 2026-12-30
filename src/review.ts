import { sampleIds, state, persist, type ReviewKind, type ReviewRound } from "./store";

/** Keep the current order, dropping archived questions and appending new ones. */
export function reviewProgress(kind: ReviewKind, active: string[]): ReviewRound {
  const saved = state().practice.reviews?.[kind];
  const remaining = new Set(active);
  const kept = Array.isArray(saved?.order) ? saved.order.filter(id => remaining.delete(id)) : [];
  const done = new Set(Array.isArray(saved?.answered) ? saved.answered : []);
  return { order: [...kept, ...remaining], answered: kept.filter(id => done.has(id)), cursor: saved?.cursor };
}

export function reviewLabel(kind: ReviewKind, active: string[]): string {
  const { answered, order } = reviewProgress(kind, active);
  if (answered.length === order.length) return "本轮已完成 · 再进入打乱题序";
  return `本轮已答 ${answered.length} / ${order.length} · 自动保存进度`;
}

/** An explicit index is an in-round page (including reload), never a request to reshuffle. */
export function openReview(kind: ReviewKind, active: string[], page?: number) {
  const round = reviewProgress(kind, active);
  const total = round.order.length;
  let idx = Math.min(page ?? 0, total - 1);
  if (page === undefined && total) {
    if (round.answered.length === total) {
      const first = round.order[0];
      const order = sampleIds(round.order, total, Math.floor(Math.random() * 2 ** 32));
      if (total > 1 && order[0] === first) {
        const swap = 1 + Math.floor(Math.random() * (total - 1));
        [order[0], order[swap]] = [order[swap], order[0]];
      }
      round.order = order;
      round.answered = [];
    } else {
      const done = new Set(round.answered);
      idx = Math.max(0, round.order.indexOf(round.cursor ?? ""));
      while (done.has(round.order[idx])) idx = (idx + 1) % total;
    }
  }
  round.cursor = round.order[idx];
  const reviews = state().practice.reviews ??= {};
  reviews[kind] = round;
  persist();
  return { round, idx };
}
