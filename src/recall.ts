import { sampleIds } from "./store";
import type { Question } from "./types";

// Each row corresponds to one handwritten note. Match by original number, never shuffled position.
const notes: [number, string][][] = [
  [[258, "铬酸银、硝酸铅都记 331。Ag₂CrO₄ 认 331.73。"],
   [261, "铬酸银、硝酸铅都记 331。Pb(NO₃)₂ 认 331.2。"]],
  [[264, "Pt、Pb 粗算记 200。铂这题整式约 300，问氮看 28。"],
   [265, "Pt、Pb 粗算记 200。PbCO₃ 问铅，估算用 200 ÷ (200 + 60)。"],
   [266, "Pt 粗算记 200，整式约 300。问氢看 6，约占 2%。"],
   [270, "Ar 记 40，1.40 先除 40，再乘阿伏伽德罗常数。"]],
  [[282, "燃烧题见 0.9827 g，想 4、11、2，认 C₄H₁₁O₂。"]],
  [[301, "molality 里有 l，分母反而用 kg，认 mol/kg solvent。"],
   [302, "molality 看 kg，molarity 看 L。问随温度变，选看体积的那个。"]],
  [[311, "葡萄糖蒸气压记 23.48，别拿纯水的 23.76。"]],
  [[314, "这两题记「101 过，201 未」。101 g 水选过饱和 supersaturated。"],
   [315, "这两题记「101 过，201 未」。201 g 水选未饱和 unsaturated。"]],
  [[333, "Arrhenius 看方程，A 是频率因子。A 是符号，这题选项是 B。"],
   [374, "Arrhenius 看 acid，水中 H⁺ 浓度上升。"]],
  [[338, "汽车尾气，认 heterogeneous，多相催化。"]],
  [[355, "问 expression 看计量，认 stoi 开头的 stoichiometry。"],
   [353, "问常数的 value 看温度，认 temperature。"]],
  [[382, "三酸看开头。benzoic 开头，W S W，弱强弱。"],
   [383, "三酸看开头。hypochlorous 开头，W S S，弱强强。"]],
  [[405, "0.050 M 甲胺 methylamine，问 [OH⁻] 记 4.5 × 10⁻³ M。"]],
  [[412, "同离子效应 common-ion，找 Ag⁺ 选择性沉淀。"]],
  [[426, "这题钴问 d 电子，Co³⁺ 记 9 减 3 得 6。"]],
  [[432, "EDTA 六只手，六齿认 hexa。"],
   [441, "EDTA 能螯合。看清 not a chelating agent，单齿 chloride 才是例外。"]],
  [[424, "Pt 配位数，这道题记 4。别把题里的 always 当通则。"],
   [433, "平面四方、抗磁，想 Pt²⁺，认 d⁸。"]],
  [[434, "two oxidation states 想铁，Fe²⁺、Fe³⁺，选 +2 和 +3。"]],
  [[435, "镧系收缩 lanthanide，Zr 和 Hf 半径近。"]],
  [[436, "过渡金属通常熔点高。问 not true，反选 low melting points。"]],
  [[442, "铁在血中，这道题记六成，60%。"]],
  [[446, "找无色，先找 Cd²⁺，它是 d¹⁰。"],
   [447, "这题吸收 420 nm 紫光，看到互补色黄，认 yellow。"]],
  [[449, "d¹⁰ 已满，认 no d electron that can be promoted。没有可跃迁的空位，仍有 10 个 d 电子。"]],
  [[450, "金属离子配中性配体，认 ion-dipole。"]],
  [[463, "这道中和题记水加盐，水是分子化合物，可溶盐是强电解质。"]],
  [[468, "这道储存盐酸的内衬题，HCl 对 Cu，认 copper。"]],
  [[485, "ΔG = −nFE，记住负号。用 V 算 kJ/mol，F 取 96.5。"],
   [486, "求 kJ/mol 记 96.5。Pb 升两价，−2 × 96.5 × 0.126。"],
   [487, "求 kJ/mol 记 96.5。3 个 Cu 各升两价，−6 × 96.5 × 1.34。"]],
];

const byNumber = new Map(notes.flatMap((group, i) =>
  group.map(([n, text]) => [n, { number: i + 1, text }] as const)
));

export function recallNote(originalNumber: number) {
  return byNumber.get(originalNumber);
}

export function recallDeck(questions: Question[]): Question[] {
  const bank = new Map(questions.map(q => [q.originalNumber, q]));
  return [...byNumber.keys()].map(n => bank.get(n)).filter((q): q is Question => !!q);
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
