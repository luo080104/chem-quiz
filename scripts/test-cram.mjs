import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { build } from "esbuild";
import { readFileSync } from "node:fs";

// Bundle the same TS modules as the app, including Vite's base URL substitution.
const bundle = await build({
  stdin: {
    contents: 'export * from "./src/store"; export { studyProgress } from "./src/progress"; export { drawExam } from "./src/examDraw"; export * from "./src/review"; export * from "./src/answerCorrections"; export { formatChem, formatScripts } from "./src/render"; export * from "./src/examScoring"; export { recallDeck, recallRound, recallNote, openRecall, newDeck } from "./src/recall"; export { legacyRound } from "./src/legacy"; export { buildCram } from "./src/cram"; export { loadBank } from "./src/bank";',
    resolveDir: process.cwd(),
  },
  bundle: true, format: "esm", write: false,
  define: { "import.meta.env.BASE_URL": '"/"' },
});
const app = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
const id = "sample-1";
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
const bank = JSON.parse(readFileSync("public/questions/chem-bank.json", "utf8"));
const target = bank.questions.find(q => q.originalNumber === 305);
const acids = [389, 390, 402, 405].map(n => bank.questions.find(q => q.originalNumber === n));
const isomers = bank.questions.find(q => q.originalNumber === 445);
globalThis.fetch = async () => Response.json({ questions: [{ id, answer: ["B"], originalNumber: 1 }, target, ...acids, isomers] });
await app.loadBank();
beforeEach(() => { mem.clear(); app.reloadState(); });

function answer(correct) {
  app.recordPracticeAnswer(id, correct ? ["B"] : ["A"], correct);
}

function groups() {
  return app.buildCram().groups.filter(g => g.ids.includes(id)).map(g => g.key);
}

test("305 has the same corrected key in source and published bank", () => {
  const source = JSON.parse(readFileSync(target.source.answer, "utf8")).answers[target.chapterNumber];
  assert.equal(target.id, "CHEM-3A-055");
  assert.equal(target.options.find(o => o.key === "B").text, "solvent");
  for (const key of [source.answer, target.answer, target.candidateAnswer]) assert.deepEqual(key, ["B"]);
  assert.equal(target.explanation, source.explanation);
});

for (const choice of ["B", "D"]) {
  test(`305: regrade old ${choice} exactly once on upgrade and backup import`, () => {
    const q = target.id;
    app.switchBank(bank.meta.bankId, 4);
    app.recordPracticeAnswer(q, [choice], choice === "D");
    app.toggleFlag(q);
    answer(false);
    const untouched = structuredClone(app.state().practice.records[id]);
    const old = app.exportBackup();
    app.switchBank(bank.meta.bankId, bank.meta.version);
    const expected = structuredClone(app.state());
    const r = expected.practice.records[q];
    const ok = choice === "B";
    assert.deepEqual([r.lastAnswer, r.lastCorrect, r.attempts, r.correctCount, r.wrongCount, r.flagged],
      [[choice], ok, 1, +ok, +!ok, true]);
    assert.equal(app.activeWrongIds().includes(q), !ok);
    if (ok) assert.equal(expected.wrongbook[q], undefined);
    else assert.equal(expected.wrongbook[q].lastWrongAt, r.lastPracticedAt);
    assert.deepEqual(expected.practice.records[id], untouched);
    for (const backup of [old, app.exportBackup()]) {
      assert.ok(app.importBackup(backup).ok);
      assert.equal(app.state().practice.records[q].lastCorrect, ok);
      app.reloadState();
      app.switchBank(bank.meta.bankId, bank.meta.version);
      assert.deepEqual(app.state(), expected);
      assert.equal(app.buildCram().groups.find(g => g.key === "notfixed").ids.includes(q), !ok);
    }
  });
}

test("305 keeps earlier attempts, corrects only the latest and respects later archiving", () => {
  const q = target.id;
  app.switchBank(bank.meta.bankId, 4);
  app.recordPracticeAnswer(q, ["A"], false);
  app.recordPracticeAnswer(q, ["D"], true);
  app.recordPracticeAnswer(q, ["B"], false);
  app.switchBank(bank.meta.bankId, 5);
  const r = app.state().practice.records[q], w = app.state().wrongbook[q];
  assert.deepEqual([r.attempts, r.correctCount, r.wrongCount, w.wrongCount, w.correctAfterWrong, w.needsCorrection],
    [3, 2, 1, 1, 2, false]);
  app.recordPracticeAnswer(q, ["D"], false);
  app.archiveWrong(q);
  app.reloadState();
  app.switchBank(bank.meta.bankId, 5);
  assert.deepEqual(app.archivedWrongIds(), [q]);
  assert.equal(app.state().practice.records[q].wrongCount, 2);
});

test("305: separate verified scores in both directions, no double correction or exam mutation", () => {
  const q = target.id, other = bank.questions[0];
  for (const [choice, score, adjusted] of [["B", 1, 2], ["D", 2, 1], ["A", 1, null], [null, 1, null]]) {
    const exam = { bankId: bank.meta.bankId, bankVersion: 4, submittedAt: 123, total: 2,
      correctCount: score, questionIds: [q, other.id],
      answers: { [other.id]: other.answer, ...(choice ? { [q]: [choice] } : {}) } };
    const snapshot = structuredClone(exam);
    assert.equal(app.correctedScore(exam, bank), adjusted);
    assert.deepEqual(exam, snapshot);
    for (const change of [{ bankVersion: 5 }, { mode: "legacy" }, { submittedAt: null },
      { correctCount: adjusted }, { bankId: "other" }, { questionIds: [other.id] }]) {
      assert.equal(app.correctedScore({ ...exam, ...change }, bank), null);
    }
  }
});

test("conjugate acid formulas distinguish atom counts from ionic charges", () => {
  assert.equal(app.formatChem("NH3CH3+"), "NH<sub>3</sub>CH<sub>3</sub><sup>+</sup>");
  assert.equal(app.formatChem("NH4+ and HCO3-"), "NH<sub>4</sub><sup>+</sup> and HCO<sub>3</sub><sup>-</sup>");
  assert.equal(app.formatChem("Ca2+"), "Ca<sup>2+</sup>");
});

test("402 keeps the five original options and marks the closest pH without regrading", () => {
  const q = acids.find(item => item.originalNumber === 402);
  const x = (Math.sqrt(0.017 ** 2 + 4 * 0.017 * 0.163) - 0.017) / 2;
  const pH = -Math.log10(x);
  assert.deepEqual(q.options.map(o => o.text), ["4.53", "1.28", "1.86", "6.21", "1.93"]);
  const distance = o => Math.abs(Number(o.text) - pH);
  assert.deepEqual(q.answer, [[...q.options].sort((a, b) => distance(a) - distance(b))[0].key]);
  assert.equal(q.answer[0], "B");
  assert.match(q.stem, /最接近/);
  assert.ok(q.explanation.includes(pH.toFixed(2)));
  assert.ok(!app.corrections.some(c => c.id === q.id));
});

test("mobile exponents use baseline digits and never drop a sign or power", () => {
  const q = acids.find(q => q.originalNumber === 405);
  const power = '<span class="power">10<sup>-4</sup></span>';
  for (const text of [q.stem, q.stemZh, q.explanation, "4.4 × 10-4", "4.4 × 10^-4"]) {
    assert.ok(app.formatChem(text).includes(power));
  }
  assert.match(app.formatScripts("10⁻³¹"), /10<sup>-31<\/sup>/);
  assert.equal(app.formatChem("CO₃²⁻"), "CO<sub>3</sub><sup>2-</sup>");
  assert.equal(app.formatScripts("<img>"), "&lt;img&gt;");
  for (const literal of ["2×107.87", "9.0 ÷ 101 × 100", "1.2 × 100", "1.2 × 104.5", "0.050 M"]) {
    assert.equal(app.formatChem(literal), literal);
  }
  for (const q of bank.questions) {
    const texts = [q.stem, q.stemZh, ...q.options.map(o => o.text), ...Object.values(q.optionsZh ?? {}),
      q.explanation, app.recallNote(q.originalNumber)?.text];
    for (const text of texts.filter(Boolean)) {
      const html = app.formatChem(text);
      assert.doesNotMatch(html, /[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺₀-₉]/, `#${q.originalNumber} ${text}`);
      assert.doesNotMatch(html, /×\s*10(?:\^|[−-]\d)/, `#${q.originalNumber} ${text}`);
    }
  }
});

test("405 uses the positive equilibrium root rather than the small-x estimate", () => {
  const q = acids.find(item => item.originalNumber === 405);
  const c = 0.050, k = 4.4e-4;
  const x = (Math.sqrt(k * k + 4 * k * c) - k) / 2;
  assert.equal(Number(x.toPrecision(2)), 0.0045);
  assert.equal(Number(Math.sqrt(k * c).toPrecision(2)), 0.0047);
  assert.deepEqual(q.answer, ["D"]);
  assert.ok(q.explanation.includes(x.toFixed(6)));
});

for (const [n, oldKey, key, formula, previousVersion] of [
  [445, "B", "A", "have the same molecular formula and coordination number", 7],
  [389, "D", "C", "H2S", 5], [390, "B", "D", "NH3CH3+", 5], [405, "E", "D", "4.5 × 10⁻³", 6],
]) {
  const q = bank.questions.find(item => item.originalNumber === n);
  test(n + ": corrected option matches the source and the generated bank", () => {
    const source = JSON.parse(readFileSync(q.source.answer, "utf8")).answers[q.chapterNumber];
    assert.equal(q.options.find(o => o.key === key).text, formula);
    for (const answer of [source.answer, q.answer, q.candidateAnswer]) assert.deepEqual(answer, [key]);
    assert.equal(q.explanation, source.explanation);
  });
  const other = q.options.find(o => o.key !== oldKey && o.key !== key).key;
  for (const choice of [oldKey, key, other]) {
    test(n + ": upgrade and repeated import of " + choice + " preserve earlier history", () => {
      app.switchBank(bank.meta.bankId, previousVersion);
      app.recordPracticeAnswer(q.id, [other], false);
      app.recordPracticeAnswer(q.id, [choice], choice === oldKey);
      app.toggleFlag(q.id);
      const saved = app.exportBackup();
      app.switchBank(bank.meta.bankId, bank.meta.version);
      const expected = structuredClone(app.state());
      const rec = expected.practice.records[q.id], ok = choice === key;
      assert.deepEqual([rec.attempts, rec.correctCount, rec.wrongCount, rec.lastCorrect, rec.flagged],
        [2, +ok, 2 - Number(ok), ok, true]);
      assert.equal(expected.wrongbook[q.id].correctAfterWrong, +ok);
      assert.equal(expected.wrongbook[q.id].needsCorrection, !ok);
      for (const backup of [saved, saved, app.exportBackup()]) {
        assert.equal(app.importBackup(backup).ok, true);
        assert.equal(app.state().practice.records[q.id].lastCorrect, ok);
        app.reloadState();
        app.switchBank(bank.meta.bankId, bank.meta.version);
        assert.deepEqual(app.state(), expected);
        assert.equal(app.buildCram().groups.find(g => g.key === "notfixed").ids.includes(q.id), !ok);
      }
      app.archiveWrong(q.id);
      app.switchBank(bank.meta.bankId, bank.meta.version);
      assert.deepEqual(app.archivedWrongIds(), [q.id]);
    });
  }
}

test("combined corrections respect the version used for grading and verify the original score", () => {
  const [q389, q390] = acids;
  const questionIds = [target, q389, q390].map(q => q.id);
  for (const [version, choices, original, adjusted] of [
    [4, "BCD", 0, 3], [4, "DDB", 3, 0], [5, "BCD", 1, 3], [5, "DDB", 2, 0],
    [5, "BCB", 2, 2], [5, "AAA", 0, null], [5, "BCD", 2, null], [6, "BCD", 3, null],
  ]) {
    const exam = { bankId: bank.meta.bankId, bankVersion: version, submittedAt: 1, total: 3,
      questionIds, correctCount: original, answers: Object.fromEntries(questionIds.map((q, i) => [q, [choices[i]]])) };
    const before = structuredClone(exam);
    assert.equal(app.correctedScore(exam, bank), adjusted);
    assert.deepEqual(exam, before);
    for (const patch of [{ mode: "legacy" }, { submittedAt: null }, { gradedVersion: 6 }, { bankId: "another" }]) {
      assert.equal(app.correctedScore({ ...exam, ...patch }, bank), null);
    }
  }
});

test("405 adjusts old exam scores once, including mixed versions, leaving 402 unchanged", () => {
  const questionIds = [target, ...acids].map(q => q.id);
  for (const [version, picks, original, adjusted] of [
    [4, "BCDBD", 1, 5], [5, "BCDBD", 2, 5], [6, "BCDBD", 4, 5],
    [6, "BCDBE", 5, 4], [6, "BCDBA", 4, null], [7, "BCDBD", 5, null],
  ]) {
    const exam = { bankId: bank.meta.bankId, bankVersion: version, submittedAt: 1, total: 5,
      questionIds, correctCount: original, answers: Object.fromEntries(questionIds.map((q, i) => [q, [picks[i]]])) };
    const saved = structuredClone(exam);
    assert.equal(app.correctedScore(exam, bank), adjusted);
    assert.deepEqual(exam, saved);
    assert.equal(app.correctedScore({ ...exam, gradedVersion: 7 }, bank), null);
  }
});

test("445 removes a sole false error and corrects archived B without double counting", () => {
  const q = isomers.id;
  app.switchBank(bank.meta.bankId, 7);
  app.recordPracticeAnswer(q, ["A"], false);
  app.archiveWrong(q);
  app.switchBank(bank.meta.bankId, bank.meta.version);
  assert.equal(app.state().practice.records[q].lastCorrect, true);
  assert.equal(app.state().wrongbook[q], undefined);
  assert.ok(!app.archivedWrongIds().includes(q));
  app.switchBank(bank.meta.bankId, 7);
  app.recordPracticeAnswer(q, ["C"], false);
  app.recordPracticeAnswer(q, ["B"], true);
  app.archiveWrong(q);
  app.switchBank(bank.meta.bankId, bank.meta.version);
  app.switchBank(bank.meta.bankId, bank.meta.version);
  const r = app.state().practice.records[q];
  assert.deepEqual([r.attempts, r.correctCount, r.wrongCount, r.lastCorrect], [3, 1, 2, false]);
  assert.ok(app.activeWrongIds().includes(q));
  assert.equal(app.state().wrongbook[q].needsCorrection, true);
});

test("445 adjusts verified older scores, preserves originals and respects grading version", () => {
  const questionIds = [isomers.id, acids[3].id];
  for (const [version, choices, original, adjusted] of [
    [7, "AD", 1, 2], [7, "BD", 2, 1], [7, "CD", 1, null],
    [7, "AD", 0, null], [6, "AD", 0, 2], [6, "BD", 1, 1], [8, "AD", 2, null],
  ]) {
    const exam = { bankId: bank.meta.bankId, bankVersion: version, submittedAt: 1, total: 2,
      questionIds, correctCount: original, answers: Object.fromEntries(questionIds.map((q, i) => [q, [choices[i]]])) };
    const saved = structuredClone(exam);
    assert.equal(app.correctedScore(exam, bank), adjusted);
    assert.deepEqual(exam, saved);
    assert.equal(app.correctedScore({ ...exam, gradedVersion: 8 }, bank), null);
    assert.equal(app.correctedScore({ ...exam, submittedAt: null }, bank), null);
  }
});

test("one old paper partitions 250 questions and collects only its own mistakes", () => {
  const { questions } = JSON.parse(readFileSync("public/questions/chem-bank.json", "utf8"));
  const old = questions.filter(q => q.originalNumber <= 250);
  const selected = old.filter(q => q.originalNumber % 5 < 2);
  const paper = {
    mode: "legacy", submittedAt: 1, questionIds: selected.map(q => q.id),
    answers: Object.fromEntries(selected.map(q => [q.id, q.answer])),
  };
  paper.answers[selected[0].id] = ["incorrect"];
  delete paper.answers[selected[1].id];
  const round = app.legacyRound(questions, paper);
  assert.deepEqual(round.remaining, old.filter(q => !selected.includes(q)));
  assert.equal(round.remaining.length, 150);
  assert.deepEqual(round.wrong, [selected[0]]);
  const original = structuredClone(paper.answers);
  paper.remainingAnswers = { [round.remaining[1].id]: ["incorrect"] };
  assert.equal(app.legacyRound(questions, paper).next, 0);
  paper.remainingAnswers[round.remaining[0].id] = round.remaining[0].answer;
  const updated = app.legacyRound(questions, paper);
  assert.equal(updated.next, 2);
  assert.equal(updated.done, 2);
  assert.deepEqual(updated.wrong, [selected[0], round.remaining[1]]);
  assert.deepEqual(updated.replay, selected);
  assert.equal(new Set([...updated.remaining, ...updated.replay]).size, 250);
  paper.replayAnswers = { [selected[0].id]: ["incorrect"], [selected[1].id]: selected[1].answer };
  paper.replayMistakes = { [selected[0].id]: ["incorrect"], [selected[1].id]: ["retry wrong"] };
  const replayed = app.legacyRound(questions, paper);
  assert.deepEqual([replayed.replayDone, replayed.replayNext], [2, 2]);
  assert.deepEqual(replayed.replayWrong, selected.slice(0, 2));
  assert.deepEqual(replayed.wrong, [selected[0], round.remaining[1], selected[1]]);
  assert.deepEqual(paper.answers, original);
  for (const change of [{ mode: "current" }, { submittedAt: null },
    { questionIds: Array(100).fill(selected[0].id) },
    { questionIds: [...paper.questionIds.slice(1), questions[300].id] }]) {
    assert.equal(app.legacyRound(questions, { ...paper, ...change }), null);
  }
});

test("wrong, correct, wrong re-enters the ordered list and preserves totals", () => {
  answer(false);
  assert.deepEqual(groups(), ["notfixed", "never"]);
  answer(true);
  assert.equal(app.buildCram().total, 0);
  answer(false);
  assert.deepEqual(app.buildCram().ordered.map(q => q.id), [id]);
  assert.deepEqual(groups(), ["notfixed"]);
  const w = app.state().wrongbook[id];
  const r = app.state().practice.records[id];
  assert.deepEqual([w.wrongCount, w.correctAfterWrong, r.attempts, r.correctCount, r.wrongCount], [2, 1, 3, 1, 2]);
});

test("unscored answers retain the previous correction state through backup and reload", () => {
  answer(false);
  for (const corrected of [false, true]) {
    if (corrected) answer(true);
    answer(null);
    const backup = app.exportBackup();
    app.clearLearningData();
    assert.ok(app.importBackup(backup).ok);
    app.reloadState();
    assert.equal(groups().includes("notfixed"), !corrected);
    assert.equal(app.state().wrongbook[id].correctAfterWrong, Number(corrected));
  }
});

test("archiving hides both practice groups while keeping flag and exam evidence", () => {
  answer(false);
  app.archiveWrong(id);
  assert.deepEqual(groups(), []);
  app.toggleFlag(id);
  app.state().exams.push({ submittedAt: 1, questionIds: [id], answers: { [id]: ["A"] } });
  assert.deepEqual(groups(), ["sim", "flag"]);
  assert.equal(app.buildCram().total, 1);
});

test("manual return and another wrong answer each reactivate an archived correction", () => {
  answer(false);
  answer(true);
  app.archiveWrong(id);
  app.unarchiveWrong(id);
  assert.deepEqual(groups(), ["notfixed"]);
  assert.equal(app.state().wrongbook[id].wrongCount, 1);
  answer(true);
  app.archiveWrong(id);
  answer(false);
  assert.deepEqual(app.archivedWrongIds(), []);
  assert.deepEqual(groups(), ["notfixed"]);
  assert.equal(app.state().wrongbook[id].correctAfterWrong, 2);
});

// Old backups lack needsCorrection. Only a later scored correct answer proves order.
for (const [label, lastCorrect, lastPracticedAt, expected] of [
  ["later correct", true, 30, false],
  ["later wrong", false, 30, true],
  ["unscored", null, 30, true],
  ["same timestamp", true, 20, true],
  ["wrong after last practice", true, 10, true],
  ["missing practice", undefined, 0, true],
]) {
  test(`legacy ${label} via import and existing browser storage`, () => {
    const old = app.emptyState();
    old.bankId = "chem-250";
    old.wrongbook[id] = { questionId: id, wrongCount: 2, correctAfterWrong: 1, firstWrongAt: 5, lastWrongAt: 20, mastered: false };
    old.wrongbook.unrelated = null; // A partial entry must not erase the rest of the backup.
    if (lastCorrect !== undefined) {
      old.practice.records[id] = { questionId: id, attempts: 3, correctCount: 1, wrongCount: 2,
        lastAnswer: ["B"], lastCorrect, lastPracticedAt, mastered: false };
    }
    old.exams = [{ id: "historical", questionIds: [], correctCount: 37, total: 60, submittedAt: 2 }];
    old.archivedBanks.previous = { bankId: "previous", bankVersion: 1, archivedAt: 4, practice: old.practice, wrongbook: old.wrongbook };
    for (const viaImport of [false, true]) {
      if (viaImport) assert.ok(app.importBackup(JSON.stringify({ state: old })).ok);
      else mem.set(app.STORAGE_KEY, JSON.stringify(old));
      app.reloadState();
      assert.equal(groups().includes("notfixed"), expected);
      answer(null);
      assert.equal(groups().includes("notfixed"), expected);
      const saved = JSON.parse(app.exportBackup()).state;
      assert.equal(saved.wrongbook[id].correctAfterWrong, 1);
      assert.equal(saved.wrongbook[id].wrongCount, 2);
      assert.deepEqual(saved.exams, old.exams);
      assert.deepEqual(saved.archivedBanks, old.archivedBanks);
    }
  });
}

test("the recall list includes the original notes and the added question exactly once", () => {
  const entries = app.recallDeck(bank.questions);
  assert.deepEqual(entries.map(q => q.originalNumber),
    [258,261,270,282,301,302,311,314,315,333,374,338,355,353,382,383,405,
     412,426,432,441,424,433,434,435,436,442,446,447,449,450,463,468,485,486,487,249,
     183,225,138,139,200,45,247,195]);
  assert.equal(new Set(entries.map(q => q.id)).size, entries.length);
  for (const question of entries) {
    assert.equal(question, bank.questions[question.originalNumber - 1]);
  }
});

test("249 uses the original bank question, answer and both scientific exponents", () => {
  const q = app.recallDeck(bank.questions).find(q => q.originalNumber === 249);
  assert.deepEqual(q.answer, ["A"]);
  assert.equal(app.formatChem(q.options[0].text), '2.40 × <span class="power">10<sup>24</sup></span>');
  assert.equal(app.formatChem(q.options[3].text), '3.82 × <span class="power">10<sup>23</sup></span>');
  assert.match(app.recallNote(249).text, /2\.40 × 10²⁴/);
  assert.ok(!app.newDeck(bank.questions).all.includes(q));
});

test("the added old questions use their original keys, including the two bond-order items", () => {
  const old = app.recallDeck(bank.questions).filter(q => q.originalNumber <= 250);
  assert.deepEqual(old.map(q => [q.originalNumber, q.answer.join("")]), [
    [249, "A"], [183, "E"], [225, "A"], [138, "A"], [139, "D"],
    [200, "D"], [45, "B"], [247, "A"], [195, "A"],
  ]);
  assert.match(app.recallNote(138).text, /equal numbers/);
  assert.match(app.recallNote(139).text, /三个空/);
  assert.equal(app.newDeck(bank.questions).all.length, 250);
});

test("each shuffled question maps to its note and a bank explanation", () => {
  const { deck } = app.recallRound(app.recallDeck(bank.questions), 42);
  const notes = deck.map(q => app.recallNote(q.originalNumber));
  assert.equal(new Set(notes.map(n => n.number)).size, 33);
  assert.ok(notes.every((n, i) => n.text.trim() && deck[i].explanation.trim()));
  assert.match(app.recallNote(333).text, /频率因子/);
  assert.match(app.recallNote(374).text, /H⁺/);
  assert.match(app.recallNote(441).text, /chloride/);
  assert.equal(app.recallNote(487).number, 25);
  assert.match(app.recallNote(487).text, /96.5/);
  assert.equal(app.recallNote(251), undefined);
});

test("Pt/Pb mass estimates stay in the full bank but not in recall", () => {
  const recall = app.recallDeck(bank.questions);
  const practice = app.newDeck(bank.questions).pending;
  for (const n of [264, 265, 266]) {
    const q = bank.questions.find(q => q.originalNumber === n);
    assert.equal(q.reviewStatus, "approved");
    assert.ok(practice.includes(q));
    assert.ok(!recall.includes(q));
  }
  assert.equal(app.recallNote(270).number, 2);
  assert.match(app.recallNote(261).text, /331/);
});

test("recall shuffles the same 45 questions once per round, including when a seed repeats", () => {
  const pool = app.recallDeck(bank.questions);
  const original = pool.slice();
  const first = app.recallRound(pool, 42);
  const next = app.recallRound(pool, 42, first.deck[0].id);
  assert.notEqual(first.deck[0].id, next.deck[0].id);
  assert.deepEqual(app.recallRound(pool, next.seed).deck, next.deck);
  for (let seed = 0; seed < 100; seed++) {
    const { deck } = app.recallRound(pool, seed);
    assert.equal(deck.length, 45);
    assert.deepEqual(new Set(deck), new Set(original));
    assert.notDeepEqual(deck, original);
  }
  assert.deepEqual(pool, original);
  assert.deepEqual(app.recallRound([], 1).deck, []);
  assert.deepEqual(app.recallRound([pool[0]], 1, pool[0].id).deck, [pool[0]]);
});

for (const kind of ["wrong", "flag"]) {
  test(`${kind} review keeps its place across backup, removal, restoration and new entries`, () => {
    app.switchBank(bank.meta.bankId, bank.meta.version);
    const [a, b, c, d] = bank.questions.slice(0, 4).map(q => q.id);
    const active = kind === "wrong" ? app.activeWrongIds : app.flaggedQuestionIds;
    const add = kind === "wrong" ? id => app.recordPracticeAnswer(id, ["X"], false) : app.toggleFlag;
    for (const id of [a, b, c]) add(id);
    const old = app.exportBackup();
    app.clearLearningData();
    assert.equal(app.importBackup(old).ok, true);
    const { round } = app.openReview(kind, active(), 1);
    round.answered.push(a, b);
    const backup = app.exportBackup();
    app.clearLearningData();
    assert.equal(app.importBackup(backup).ok, true);
    assert.equal(app.openReview(kind, active()).round.cursor, c);
    if (kind === "wrong") app.archiveWrong(a);
    else app.removeFlag(a);
    add(d);
    const resumed = app.openReview(kind, active()).round;
    assert.deepEqual(resumed.order, [b, c, d]);
    assert.deepEqual(resumed.answered, [b]);
    assert.equal(resumed.cursor, c);
    if (kind === "wrong") app.unarchiveWrong(a);
    else app.unarchiveFlagged(a);
    const restored = app.openReview(kind, active()).round;
    assert.deepEqual(restored.order, [b, c, d, a]);
    assert.deepEqual(restored.answered, [b]);
    restored.answered.push(c, d, a);
    assert.deepEqual(app.openReview(kind, active(), 3).round.order, restored.order);
    const next = app.openReview(kind, active()).round;
    assert.notEqual(next.cursor, b);
    assert.deepEqual(next.answered, []);
    assert.deepEqual(new Set(next.order), new Set(active()));
    assert.equal(app.openReview(kind, active()).round.cursor, next.cursor);
  });
}

test("recall resumes across backups, skips repeats and only reshuffles after all submissions", () => {
  app.switchBank(bank.meta.bankId, bank.meta.version);
  const pool = app.recallDeck(bank.questions);
  const { deck, seed } = app.openRecall(pool, undefined, 0);
  const ids = deck.map(q => q.id);
  const saved = { seed, cursor: ids.at(-1), answered: [...ids.slice(1), ids[1], "unknown"] };
  app.state().practice.recall = saved;
  const backup = app.exportBackup();
  app.clearLearningData();
  assert.equal(app.importBackup(backup).ok, true);
  const restored = app.reloadState().practice.recall;
  const resume = app.openRecall(pool, restored, 0);
  assert.equal(resume.answered.size, 44);
  assert.deepEqual(resume.deck, deck);
  assert.equal(resume.idx, 0);
  assert.equal(app.openRecall(pool, restored, 44, seed).idx, 44);
  assert.equal(app.openRecall(pool, restored, 9, seed + 1).seed, seed);
  restored.answered.push(ids[0]);
  assert.equal(app.openRecall(pool, restored, 44, seed).idx, 44);
  const fresh = app.openRecall(pool, restored, 0);
  assert.notEqual(fresh.deck[0].id, ids[0]);
  assert.equal(fresh.answered.size, 0);
  assert.equal(fresh.idx, 0);
});

test("known skips persist separately from attempts and leave recall and exam pools intact", () => {
  app.switchBank(bank.meta.bankId, bank.meta.version);
  const q = bank.questions[257];
  app.recordPracticeAnswer(q.id, ["X"], false);
  const prev = structuredClone(app.state());
  app.state().practice.newKnown = [q.id];
  const backup = app.exportBackup();
  app.clearLearningData();
  assert.equal(app.importBackup(backup).ok, true);
  const s = app.reloadState();
  assert.deepEqual(s.practice.records, prev.practice.records);
  assert.deepEqual(s.wrongbook, prev.wrongbook);
  const deck = app.newDeck(bank.questions, s.practice.newKnown);
  assert.deepEqual(deck.known, [q]);
  assert.equal(deck.pending.length, 249);
  assert.equal(app.newDeck(bank.questions, deck.all.map(q => q.id)).pending.length, 0);
  assert.equal(app.newDeck(bank.questions).pending.length, 250);
  assert.ok(app.recallDeck(bank.questions).includes(q));
  assert.equal(bank.questions.filter(q => q.answer.length && q.reviewStatus === "approved").length, 500);
});

test("progress counts known IDs once without manufacturing attempts or changing exam results", () => {
  app.switchBank(bank.meta.bankId, bank.meta.version);
  const [a, b, c, d, e, f] = bank.questions.slice(250, 256).map(q => q.id);
  app.recordPracticeAnswer(a, ["X"], false);
  const s = app.state();
  const oldBackup = app.exportBackup();
  s.practice.newKnown = [a, b, b, "missing"];
  const exam = {
    mode: "current", bankId: bank.meta.bankId, bankVersion: bank.meta.version,
    submittedAt: 1, questionIds: [a, b, c], selfAssessed: [a, b, c, d], answers: {}, correctCount: 3,
  };
  s.exams.push(exam, { ...exam, bankId: "chem-other", questionIds: [d] },
    { ...exam, mode: "legacy", questionIds: [e], selfAssessed: [e] },
    { ...exam, submittedAt: null, questionIds: [f], selfAssessed: [f] });
  const before = structuredClone(s);
  assert.deepEqual(app.studyProgress(bank), { completed: new Set([a,b,c]), practiced: 1, knownOnly: 2 });
  assert.deepEqual(s, before);
  const backup = app.exportBackup();
  app.clearLearningData();
  assert.equal(app.importBackup(backup).ok, true);
  assert.equal(app.studyProgress(bank).completed.size, 3);
  assert.deepEqual(app.practicedQuestionIds(), [a]);
  assert.deepEqual(app.activeWrongIds(), [a]);
  assert.equal(app.state().exams[0].correctCount, 3);
  assert.equal(app.importBackup(oldBackup).ok, true);
  assert.equal(app.studyProgress(bank).completed.size, 1);
});

test("self-assessed points survive backups, are reversible and never enter simulated mistakes", () => {
  app.switchBank(bank.meta.bankId, bank.meta.version);
  const paper = { mode: "current", questionIds: [id, target.id], answers: { [id]: ["A"] } };
  app.state().exams.push(paper);
  const q = { id, answer: ["B"] };
  app.setSelfAssessed(paper, id, true);
  app.setSelfAssessed(paper, id, true);
  app.setSelfAssessed(paper, "not-on-paper", true);
  assert.equal(app.selfCount(paper), 1);
  assert.equal(app.earnsPoint(paper, q), true);
  app.setSelfAssessed(paper, id, false);
  assert.equal(app.earnsPoint(paper, q), false);
  assert.deepEqual(paper.answers[id], ["A"]);
  app.setSelfAssessed(paper, id, true);
  paper.submittedAt = 1;
  app.setSelfAssessed(paper, id, false);
  assert.equal(app.importBackup(app.exportBackup()).ok, true);
  assert.equal(app.selfCount(app.reloadState().exams[0]), 1);
  assert.deepEqual(app.buildCram().ordered.map(q => q.id), [target.id]);
  const old = { ...paper, mode: "legacy", submittedAt: null };
  app.setSelfAssessed(old, target.id, true);
  assert.equal(app.selfCount(old), 0);
  assert.equal(app.earnsPoint(old, q), false);
});

test("self-assessment stays worth one point across a later key correction", () => {
  const paper = {
    bankId: bank.meta.bankId, bankVersion: 4, total: 2, mode: "current", submittedAt: 1,
    questionIds: [target.id, isomers.id], correctCount: 1, selfAssessed: [target.id],
    answers: { [target.id]: ["D"], [isomers.id]: ["A"] },
  };
  assert.equal(app.correctedScore(paper, bank), 2);
});

test("exam draw reaches every ordered pair and rejects the incomplete range", () => {
  const pool = ["a", "b", "c"];
  const pairs = new Set();
  for (let first = 0; first < 3; first++) {
    for (let second = 0; second < 2; second++) {
      const pair = app.drawExam(pool, 2, words => words.set([first, second]));
      assert.notEqual(pair[0], pair[1]);
      pairs.add(pair.join(""));
    }
  }
  assert.equal(pairs.size, 6);
  const batches = [[0xffffffff, 2], [1, 0]];
  assert.deepEqual(app.drawExam(pool, 2, words => words.set(batches.shift())), ["c", "a"]);
  assert.deepEqual(pool, ["a", "b", "c"]);
  assert.deepEqual(app.drawExam([], 60), []);
  assert.deepEqual(new Set(app.drawExam(["a", "a", "b"], 60)), new Set(["a", "b"]));
});
