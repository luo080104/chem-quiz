import { sampleIds } from "./store";
import type { Question } from "./types";

// Keep the 25 handwritten notes in order and append later additions by original number.
const notes: [number, string][][] = [
  [[258, "铬酸银、硝酸铅都记 331。Ag₂CrO₄ 认 331.73。"],
   [261, "铬酸银、硝酸铅都记 331。Pb(NO₃)₂ 认 331.2。"]],
  [[270, "Ar 记 40，1.40 先除 40，再乘阿伏伽德罗常数。"]],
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
  [[249, "298 K 下，2 SO₂ + O₂ → 2 SO₃，问平衡常数 K，记 2.40 × 10²⁴，选 A。"]],
  [[183, "聚合物 more crystalline，四个 decreases 都排除，选 E（None of the above）。"]],
  [[225, "黄金 24.3 g，升温吸热记正的 24.5 J，选 A。"]],
  [[138, "键级两题记 A、D。看到 equal numbers，成键反键相抵，键级为 0，选 A。"],
   [139, "键级两题记 A、D。三个空按原卷选 D，键级小、键长长、键能小。A 也符合规律。"]],
  [[200, "graphene 石墨烯，强度高、零能隙，排除低导热，A 和 C 合选 D。"]],
  [[45, "FeCl₃ 三个氯，铁写 (III)。选 B，iron (III) chloride，不加 tri。"]],
  [[247, "问 entropy 最大，这组认气态 B₂F₄，选 A。"]],
  [[195, "NaCl 为什么溶于水？找 small charges 和 relatively low lattice energy，选 A。"]],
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

export interface RecallProgress {
  seed: number;
  cursor: string;
  answered: string[];
}

export function recallAnswered(pool: Question[], saved?: RecallProgress): Set<string> {
  const ids = new Set(Array.isArray(saved?.answered) ? saved.answered : []);
  return new Set(pool.filter(q => ids.has(q.id)).map(q => q.id));
}

/** Reopen at the next unanswered question. Only the home entry can start another round. */
export function openRecall(pool: Question[], saved: RecallProgress | undefined, index: number, linkSeed?: number) {
  if (!Number.isInteger(saved?.seed)) saved = undefined;
  const answered = recallAnswered(pool, saved);
  const existing = saved ? recallRound(pool, saved.seed) : undefined;
  const fresh = linkSeed === undefined && answered.size === pool.length;
  const { deck, seed } = existing && !fresh ? existing :
    recallRound(pool, linkSeed ?? Math.floor(Math.random() * 2 ** 32), existing?.deck[0]?.id);
  if (fresh) answered.clear();
  let idx = Math.min(Math.max(0, index), deck.length - 1);
  if (saved && !fresh && linkSeed !== seed) {
    idx = Math.max(0, deck.findIndex(q => q.id === saved.cursor));
    if (answered.size < deck.length) {
      while (answered.has(deck[idx].id)) idx = (idx + 1) % deck.length;
    }
  }
  return { deck, seed, idx, answered };
}

export function newDeck(questions: Question[], knownIds: string[] = []) {
  const all = questions.filter(q => ["chapter3a", "chapter3b", "chapter4"].includes(q.label));
  const ids = new Set(Array.isArray(knownIds) ? knownIds : []);
  return { all, pending: all.filter(q => !ids.has(q.id)), known: all.filter(q => ids.has(q.id)) };
}
