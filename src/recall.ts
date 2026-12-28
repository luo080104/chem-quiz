import type { Question } from "./types";

// Keep the order of the 25 notes. Several prompts point to more than one question.
const notes: [number, string][][] = [
  [[258, "Ag₂CrO₄ 和硝酸铅都约 331。铬酸银选 331.73。"],
   [261, "Pb(NO₃)₂ 也约 331。硝酸铅选 331.2。"]],
  [[264, "Pt 约 195，整个式子约 300。问氮就用 28 ÷ 300，选 9.34%。"],
   [265, "Pb 约 207。PbCO₃ 中铅占 207 ÷ (207 + 60)，选 77.54%。"],
   [266, "同一个铂配合物，问氢看 6 个 H。约 6 ÷ 300，选 2.016%。"],
   [270, "Ar 记 40。每升原子数约为 1.40 ÷ 40 × Nₐ，选 2.11 × 10²²。"]],
  [[282, "燃烧题认准 0.9827 g 这一组数据，选 C₄H₁₁O₂。"]],
  [[301, "molality 的分母用 kg 溶剂，找 mol/kg solvent。"],
   [302, "问随温度变化，找 molarity。分母是溶液体积，体积会变。"]],
  [[311, "这题溶液的蒸气压选 23.48 mm Hg，比纯水的 23.76 略低。"]],
  [[314, "49 g 硝酸钾、101 g 水，冷却后没析出，过饱和 supersaturated。"],
   [315, "15 g 氯酸钾、201 g 水，冷却后仍未饱和 unsaturated。"]],
  [[333, "Arrhenius 方程里的频率因子是符号 A，这题在 B 选项。"],
   [374, "Arrhenius 后面问 acid，找使水中 H⁺ 浓度上升的选项。"]],
  [[338, "汽车尾气催化器用固体催化剂处理气体，选 heterogeneous。"]],
  [[355, "问 expression 看系数，找 stoichiometry（化学计量）。"],
   [353, "问常数的 value 怎么变，找 changing temperature。"]],
  [[382, "苯甲酸、硝酸、乙酸，弱强弱，W S W。"],
   [383, "次氯酸、高氯酸、氯酸，弱强强，W S S。"]],
  [[405, "0.050 M 的 methylamine（甲胺），问 [OH⁻] 选 4.5 × 10⁻³ M。"]],
  [[412, "common-ion effect 找 Ag⁺ 选择性沉淀的长选项。"]],
  [[426, "这里 Co³⁺ 的 d 电子数是 9 − 3 = 6。"]],
  [[432, "EDTA 是六齿配体，找 hexa。"],
   [441, "看清 not。EDTA 是螯合剂，题目要找的例外是 chloride anion。"]],
  [[424, "这道 platinum 配位数题按题库选 4。别把 always 当通则。"],
   [433, "平面正方形、抗磁，联想到 Pt²⁺，选 d⁸。"]],
  [[434, "two oxidation states，想 Fe²⁺ 和 Fe³⁺，选 +2 和 +3。"]],
  [[435, "lanthanide contraction（镧系收缩），找 Zr 和 Hf 半径相近。"]],
  [[436, "过渡金属通常熔点高。问 not true，选 low melting points。"]],
  [[442, "这题问吸收的铁有多少在血液里，记 60%。"]],
  [[446, "找最可能无色的配合物，认 Cd²⁺，它是 d¹⁰。"],
   [447, "这题吸收 420 nm 的紫光，看到的是互补色，选 yellow。"]],
  [[449, "d¹⁰ 已填满，无法靠可见光发生 d–d 跃迁。这里仍有 10 个 d 电子。"]],
  [[450, "金属离子和中性配体间的吸引，找 ion-dipole。"]],
  [[463, "这道中和题产物是水和可溶盐，找分子化合物和强电解质。"]],
  [[468, "储存 hydrochloric acid 的内衬，这道题给的选项中选 copper。"]],
  [[485, "ΔG = −nFE。E 为正时 ΔG 为负，n 是转移的电子数。"],
   [486, "求 kJ/mol 就用 96.5。Pb 升两价，−2 × 96.5 × 0.126 ≈ −24.3。"],
   [487, "3 个 Cu 各失 2 个电子，n = 6。−6 × 96.5 × 1.34 ≈ −776 kJ/mol。"]],
];

export function recallDeck(questions: Question[]) {
  const byNumber = new Map(questions.map(q => [q.originalNumber, q]));
  return notes.flatMap((group, i) => group.flatMap(([number, hint]) => {
    const question = byNumber.get(number);
    return question ? [{ question, hint, note: i + 1 }] : [];
  }));
}

export function newDeck(questions: Question[], knownIds: string[] = []) {
  const all = questions.filter(q => ["chapter3a", "chapter3b", "chapter4"].includes(q.label));
  const ids = new Set(Array.isArray(knownIds) ? knownIds : []);
  return { all, pending: all.filter(q => !ids.has(q.id)), known: all.filter(q => ids.has(q.id)) };
}
