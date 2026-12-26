import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { questions } = JSON.parse(readFileSync("public/questions/chem-bank.json", "utf8"));
const byNumber = new Map(questions.map(q => [q.originalNumber, q]));

// Each question must be self-contained when shuffled into an exam or a wrong-answer drill.
for (const [ids, path] of [
  [[314, 315], "chapter3a/solubility"],
  [[322, 323, 324, 325], "chapter3a/initial-rates"],
  [[332], "chapter3a/energy"],
  [[340, 341, 342, 343, 344, 345], "chapter3a/moles"],
  [[380], "chapter3b/ka-380"],
  [[387], "chapter3b/ka-387"],
  [[388], "chapter3b/ka-388"],
  [[389], "chapter3b/kb-389"],
  [[390], "chapter3b/kb-390"],
  [[483, 484], "chapter4/potentials"],
]) {
  for (const n of ids) {
    const q = byNumber.get(n);
    assert.deepEqual(q.stemImages, ["images/" + path + ".jpeg"], "figure for " + n);
    assert.doesNotMatch(q.stem, /沿用|溶解度约|（能量曲线图）/);
    if (n >= 340 && n <= 345) assert.match(q.stem, /A\(g\) → B\(g\)/);
  }
}
assert.deepEqual(byNumber.get(327).stemImages, Array(2).fill("images/chapter3a/ch3nc.jpeg"));
for (const [n, keys, prefix] of [[329, "BD", "k"], [354, "ABC", ""], [356, "ABCDE", ""], [485, "ABE", "ΔG = "]]) {
  const options = byNumber.get(n).options.filter(o => o.imageUrl);
  assert.equal(options.map(o => o.key).join(""), keys);
  for (const o of options) {
    assert.ok(o.imageUrl.endsWith("/" + n + "-" + o.key.toLowerCase() + ".jpeg"));
    assert.equal(o.imagePrefix ?? "", prefix);
    assert.ok(o.text.startsWith(prefix));
  }
}
console.log("PASS: restored figures and formula options on 25 questions");
