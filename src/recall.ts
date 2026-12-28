import { sampleIds } from "./store";
import type { Question } from "./types";

// Keep the order of the 25 notes. Several prompts point to more than one question.
const notes = [
  [258, 261], [264, 265, 266, 270], [282], [301, 302], [311],
  [314, 315], [333, 374], [338], [355, 353], [382, 383],
  [405], [412], [426], [432, 441], [424, 433],
  [434], [435], [436], [442], [446, 447],
  [449], [450], [463], [468], [485, 486, 487],
];

export function recallDeck(questions: Question[]): Question[] {
  const byNumber = new Map(questions.map(q => [q.originalNumber, q]));
  return notes.flat().map(n => byNumber.get(n)).filter((q): q is Question => !!q);
}

/** The round seed reproduces every page. Only a fresh start excludes the previous opener. */
export function recallRound(pool: Question[], seed: number, previousFirst?: string | null) {
  let deck = sampleIds(pool, pool.length, seed);
  while (deck.length > 1 && deck[0].id === previousFirst) {
    seed = (seed + 1) >>> 0;
    deck = sampleIds(pool, pool.length, seed);
  }
  return { deck, seed };
}

export function newDeck(questions: Question[], knownIds: string[] = []) {
  const all = questions.filter(q => ["chapter3a", "chapter3b", "chapter4"].includes(q.label));
  const ids = new Set(Array.isArray(knownIds) ? knownIds : []);
  return { all, pending: all.filter(q => !ids.has(q.id)), known: all.filter(q => ids.has(q.id)) };
}
