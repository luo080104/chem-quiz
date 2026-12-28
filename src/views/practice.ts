import { earnsPoint } from "../examScoring";
import { newDeck, recallDeck, recallNote, recallRound } from "../recall";
import { getBank, byId } from "../bank";
import {
  state,
  reloadState,
  persist,
  recordPracticeAnswer,
  toggleFlag,
  isFlagged,
  activeWrongIds,
  flaggedQuestionIds,
} from "../store";
import {
  el,
  go,
  rich,
  richBlock,
  richStem,
  createOptionTaps,
  optionContent,
  studyBlock,
  pct,
  sameSet,
  fmtDateTime,
} from "../ui";
import { statusLabel, type Question } from "../types";
import { sfx } from "../audio";
import { buildCram, loadCramSession } from "../cram";
import type { RouteCtx } from "../main";

interface DrillCtx {
  title: string;
  backHref: string;
  backLabel: string;
  basePath: (i: number) => string;
  emptyHint: string;
  firstAnswers?: Record<string, string[]>;
  originalChoice?: string[];
  showNumber?: boolean;
  onKnown?: () => void;
  mistakes?: Record<string, string[]>;
  recall?: boolean;
  extra?: HTMLElement;
}

function header(title: string, backHref = "#/", backLabel = "← 首页"): HTMLElement {
  return el("header", { class: "topbar" }, [
    el("a", { class: "back", href: backHref }, [backLabel]),
    el("span", { class: "topbar-title" }, [title]),
  ]);
}

function resolve(ids: string[]): Question[] {
  return ids.map((id) => byId(id)).filter((q): q is Question => !!q);
}

export function renderPractice({ app, parts }: RouteCtx): void {
  const bank = getBank();
  const paramN = parts[1] ? Number(parts[1]) : NaN;
  let startIndex: number;
  if (Number.isFinite(paramN)) {
    startIndex = bank.questions.findIndex((q) => q.originalNumber === paramN);
  } else {
    startIndex = state().practice.lastIndex ?? 0;
  }
  if (startIndex < 0) startIndex = 0;
  renderPracticeList(app, bank.questions, startIndex, null);
}

/** Drill only the active wrong questions. */
export function renderDrillWrong({ app, parts }: RouteCtx): void {
  const list = resolve(activeWrongIds());
  const idx = parts[2] ? Number(parts[2]) : 0;
  renderPracticeList(app, list, idx, {
    title: "错题回测",
    backHref: "#/wrongbook",
    backLabel: "← 错题复习",
    basePath: (i) => `#/drill/wrong/${i}`,
    emptyHint: "错题列表为空，先去做题吧。",
  });
}

/** Drill only the active flagged ("标记不懂") questions. */
export function renderDrillFlag({ app, parts }: RouteCtx): void {
  const list = resolve(flaggedQuestionIds());
  const idx = parts[2] ? Number(parts[2]) : 0;
  renderPracticeList(app, list, idx, {
    title: "标记不懂回测",
    backHref: "#/flagged",
    backLabel: "← 标记不懂",
    basePath: (i) => `#/drill/flag/${i}`,
    emptyHint: "还没有标记不懂的题。",
  });
}

/** Drill the crash-review list (fixed order for this session). */
export function renderDrillCram({ app, parts }: RouteCtx): void {
  const saved = loadCramSession();
  const list = saved
    ? resolve(saved)
    : buildCram().ordered;
  const idx = parts[2] ? Number(parts[2]) : 0;
  renderPracticeList(app, list, idx, {
    title: "突击练习",
    backHref: "#/cram",
    backLabel: "← 突击清单",
    basePath: (i) => `#/drill/cram/${i}`,
    emptyHint: "突击清单为空。",
  });
}

/** Drill only the wrong questions of one exam paper. */
export function renderDrillExamWrong({ app, parts }: RouteCtx): void {
  const examId = parts[2];
  const exam = state().exams.find((e) => e.id === examId);
  if (!exam) {
    app.replaceChildren(header("错题回测"), el("div", { class: "page" }, ["找不到该次模拟"]));
    return;
  }
  const list = exam.questionIds
    .map((id) => byId(id))
    .filter((q): q is Question => !!q)
    .filter((q) => q.answer.length > 0 && !earnsPoint(exam, q));
  const idx = parts[3] ? Number(parts[3]) : 0;
  renderPracticeList(app, list, idx, {
    title: "本次模拟错题",
    backHref: `#/exam/result/${examId}`,
    backLabel: "← 模拟结果",
    basePath: (i) => `#/drill/examwrong/${examId}/${i}`,
    emptyHint: "本次模拟没有错题。",
  });
}

export function renderKnown({ app }: RouteCtx): void {
  const practice = reloadState().practice;
  const { all, known, pending } = newDeck(getBank().questions, practice.newKnown);
  app.replaceChildren(header("已会题目"), el("div", { class: "page" }, [
    el("h2", {}, [`已会 ${known.length} / ${all.length}`]),
    el("p", { class: "muted" }, ["点原题号可撤销已会，并回到该题。标记只影响新题开刷，不改变正确率和模拟抽题。"]),
    el("div", { class: "card-grid" }, known.map(q => el("button", {
      class: "cell answered", onClick: () => {
        practice.newKnown = known.filter(k => k !== q).map(k => k.id);
        persist();
        go(`#/drill/new/${all.indexOf(q)}`);
      },
    }, [String(q.originalNumber)]))),
    pending.length ? el("a", { class: "nav-btn", href: "#/drill/new/0" }, ["从头刷未标记的题"]) : null,
  ]));
}

export function renderDrillNew(ctx: RouteCtx): void {
  const { app, parts } = ctx;
  const practice = reloadState().practice;
  const { all, known, pending } = newDeck(getBank().questions, practice.newKnown);
  if (!pending.length) return renderKnown(ctx);
  // URLs keep the original position even as the visible list shrinks.
  const start = all[Number(parts[2])] ?? all[0];
  const idx = Math.max(0, pending.findIndex(q => q.originalNumber >= start.originalNumber));
  const path = (i: number) => `#/drill/new/${all.indexOf(pending[i])}`;
  practice.newCursor = pending[idx].id;
  persist();
  renderPracticeList(app, pending, idx, {
    title: "新题开刷", backHref: "#/", backLabel: "← 首页", showNumber: true,
    basePath: path, emptyHint: "新题还没导入。",
    onKnown: () => {
      practice.newKnown = [...known, pending[idx]].map(q => q.id);
      practice.newCursor = pending[idx + 1]?.id;
      persist();
      go(idx + 1 < pending.length ? path(idx + 1) : "#/drill/known");
    },
    extra: el("div", { class: "study-tools" }, [
      el("span", { class: "muted small" }, ["已会题以后跳过，不计对错。"]),
      known.length ? el("a", { class: "nav-btn ghost", href: "#/drill/known" }, [`已会 ${known.length} · 撤销`]) : null,
      idx > 0 ? el("a", { class: "nav-btn ghost", href: path(0) }, ["从头刷"]) : null,
    ]),
  });
}

export function renderQuick({ app, parts }: RouteCtx): void {
  const pool = recallDeck(getBank().questions);
  const firstKey = "chemquiz.recallFirst";
  const fresh = parts[3] === undefined;
  const { deck, seed } = fresh
    ? recallRound(pool, Math.floor(Math.random() * 2 ** 32), sessionStorage.getItem(firstKey))
    : recallRound(pool, Number(parts[3]) >>> 0);
  const idx = Math.min(Number(parts[2]), deck.length - 1);
  const path = (i: number) => `#/drill/quick/${i}/${seed}`;
  if (fresh && deck.length) {
    sessionStorage.setItem(firstKey, deck[0].id);
    history.replaceState(history.state, "", path(idx));
  }
  renderPracticeList(app, deck, idx, {
    title: "直接刷透", backHref: "#/", backLabel: "← 首页", showNumber: true,
    basePath: path, emptyHint: "当前题库没有对应原题。",
    recall: true,
    extra: el("details", { class: "recall-jump" }, [
      el("summary", {}, ["按原题号跳转"]),
      el("div", { class: "card-grid" }, deck.map((q, i) =>
        el("button", { class: i === idx ? "cell current" : "cell", onClick: () => go(path(i)) },
          [String(q.originalNumber)]))),
    ]),
  });
}

export function renderPracticeList(
  app: HTMLElement,
  list: Question[],
  startIndex: number,
  ctx: DrillCtx | null
): void {
  const total = list.length;
  const idx = Math.max(0, Math.min(startIndex, total - 1));
  const question = list[idx];
  if (!question) {
    app.replaceChildren(
      header(ctx ? ctx.title : "顺序刷题", ctx ? ctx.backHref : "#/", ctx ? ctx.backLabel : "← 首页"),
      el("div", { class: "page" }, [ctx ? ctx.emptyHint : "题库为空"])
    );
    return;
  }

  if (!ctx) {
    state().practice.lastIndex = getBank().questions.findIndex((q) => q.id === question.id);
    state().practice.lastQuestionId = question.id;
    state().practice.updatedAt = Date.now();
    persist();
  }

  const selected = new Set<string>();
  let submitted = false;
  let correct: boolean | null = null;
  let leaving = false;
  let nextTimer: number | undefined;
  const taps = createOptionTaps();

  const optionList = el("div", { class: "options" });
  const tapHint = el("div", { class: "muted small tap-hint" });
  const resultBox = el("div", { class: "result hidden" });
  const submitBtn = el(
    "button",
    { class: "primary-btn", onClick: () => onPickSubmit() },
    [question.type === "multiple" ? "提交答案（多选）" : "提交答案"]
  );

  // Only restore answers belonging to the current session.
  const stored = state().practice.records[question.id];
  const previous = ctx ? ctx.firstAnswers?.[question.id] : stored?.lastAnswer;
  const already = Array.isArray(previous) && previous.length > 0 && (ctx !== null || stored.attempts > 0);
  if (already) {
    for (const k of previous) selected.add(k);
    submitted = true;
    correct = ctx ? sameSet(previous, question.answer) : stored.lastCorrect;
  }

  function updateSubmit(): void {
    submitBtn.classList.toggle("hidden", submitted);
    tapHint.classList.toggle("hidden", question.type === "multiple" || (submitted && idx === total - 1));
    if (ctx?.recall) {
      tapHint.textContent = submitted
        ? (correct ? "" : "可重做本题，或手动进入下一题")
        : "0.4 秒内双击同一选项提交，答错停留";
      return;
    }
    tapHint.textContent = submitted
      ? "已提交 · 双击同一选项只翻页，改答请点「重做本题」"
      : idx === total - 1 ? "最后一题 · 双击同一选项提交" : "0.4 秒内双击同一选项，提交并进入下一题";
  }

  function selectedArr(): string[] {
    return [...selected].sort();
  }

  function refreshOptionStyles(): void {
    for (const child of Array.from(optionList.children)) {
      const btn = child as HTMLElement;
      btn.classList.toggle("selected", selected.has(btn.dataset.key!));
    }
    submitBtn.toggleAttribute("disabled", selected.size === 0);
  }

  function paintAnswerOptions(chosen: string[]): void {
    if (ctx?.recall && correct !== false) return;
    for (const child of Array.from(optionList.children)) {
      const btn = child as HTMLElement;
      const key = btn.dataset.key!;
      btn.classList.toggle("correct", question.answer.includes(key));
      btn.classList.toggle("wrong", !question.answer.includes(key) && chosen.includes(key));
    }
  }
  function clearAnswerPaint(): void {
    for (const child of Array.from(optionList.children)) {
      (child as HTMLElement).classList.remove("correct", "wrong");
    }
  }

  function onOptionTap(key: string): void {
    if (leaving || (ctx?.recall && submitted)) return;
    if (question.type === "single") {
      if (taps.isDoubleTap(key)) {
        if (submitted) step(1);
        else onPickSubmit(true);
        return;
      }
      if (submitted) return;
      selected.clear();
      selected.add(key);
    } else {
      if (submitted) return;
      if (selected.has(key)) selected.delete(key);
      else selected.add(key);
    }
    refreshOptionStyles();
  }

  function onPickSubmit(advance = false): void {
    if (submitted || selected.size === 0) return;
    taps.reset();
    submitted = true;
    const chosen = selectedArr();
    correct = question.answer.length === 0 ? null : sameSet(chosen, question.answer);
    if (ctx?.firstAnswers) ctx.firstAnswers[question.id] ??= chosen.slice();
    if (ctx?.mistakes && correct === false) ctx.mistakes[question.id] ??= chosen.slice();
    recordPracticeAnswer(question.id, chosen, correct);
    sfx(correct === true ? "correct" : correct === false ? "wrong" : "tap");
    renderResult(chosen);
    paintAnswerOptions(chosen);
    refreshOptionStyles();
    renderNav();
    updateSubmit();
    // 直接刷透答错时，双击也要停下看解析。
    if (ctx?.recall && correct === false) {
      resultBox.scrollIntoView({ block: "start" });
    }
    if ((correct === true || (advance && !ctx?.recall)) && idx < total - 1) {
      nextTimer = window.setTimeout(() => {
        if (leaving || !resultBox.isConnected) return;
        step(1);
      }, ctx?.recall ? 300 : advance ? 450 : 900);
    }
  }

  function renderResult(chosen: string[]): void {
    const q = question;
    resultBox.replaceChildren();
    resultBox.classList.remove("hidden", "ok", "bad", "pending");
    const note = ctx?.recall && correct === false ? recallNote(q.originalNumber) : undefined;
    if (ctx?.recall && correct === true) {
      const last = idx === total - 1;
      resultBox.classList.add("ok");
      resultBox.append(el("div", { class: "result-title" }, [last ? "✓ 答对 · 已到最后一题" : "✓ 答对"]));
      if (!last) return;
    } else if (correct === null) {
      resultBox.classList.add("pending");
      resultBox.append(
        el("div", { class: "result-title" }, ["本题答案待核，暂不判分"]),
        el("div", { class: "muted" }, [q.explanation || "原题选项为图片，文本导出丢失，待补图后审核。"])
      );
    } else {
      resultBox.classList.add(correct ? "ok" : "bad");
      resultBox.append(
        el("div", { class: "result-title" }, [correct ? "✓ 答对" : "✗ 答错"]),
        el("div", { class: "answer-line" }, [
          el("span", { class: "muted" }, ["正确答案："]),
          rich(q.answer.join(" "), "ans"),
          el("span", { class: "muted" }, ["　你的选择："]),
          rich(chosen.join(" ") || "（未答）"),
        ]),
        richBlock(q.explanation || "（暂无解析）", "explain")
      );
    }
    if (note) {
      resultBox.append(el("div", { class: "mnemonic" }, [
        el("strong", {}, [`笔记 ${note.number} · 口诀`]), note.text,
      ]));
    }
    if (ctx?.originalChoice) {
      resultBox.append(el("div", { class: "muted small" }, [`本轮错选：${ctx.originalChoice.join(" ")}`]));
    }
    const study = ctx?.recall && correct ? null : studyBlock(q);
    if (study) resultBox.append(study);
    const flagBtn = el(
      "button",
      {
        class: "nav-btn ghost flag-btn",
        onClick: () => {
          const on = toggleFlag(q.id);
          flagBtn.textContent = on ? "已标记不懂（点此取消）" : "标记不懂";
        },
      },
      [isFlagged(q.id) ? "已标记不懂（点此取消）" : "标记不懂"]
    );
    resultBox.append(flagBtn);
    resultBox.append(
      el(
        "button",
        {
          class: "nav-btn ghost",
          onClick: () => {
            window.clearTimeout(nextTimer);
            taps.reset();
            leaving = false;
            submitted = false;
            correct = null;
            selected.clear();
            resultBox.classList.add("hidden");
            resultBox.replaceChildren();
            clearAnswerPaint();
            if (ctx?.recall) window.scrollTo(0, 0);
            updateSubmit();
            refreshOptionStyles();
            renderNav();
          },
        },
        ["重做本题"]
      )
    );
    if (!ctx?.recall || !correct) resultBox.append(
      el("div", { class: "src muted small" }, [
        `题目来源：${q.source.question}　|　答案来源：${q.source.answer || "无"}　|　状态：${statusLabel(q.reviewStatus)}`,
      ])
    );
  }

  function step(delta: number): void {
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= total) return;
    leaving = true;
    if (ctx) go(ctx.basePath(nextIdx));
    else go(`#/practice/${list[nextIdx].originalNumber}`);
  }

  function renderNav(): void {
    navEl.replaceChildren(
      el("button", { class: "nav-btn", onClick: () => step(-1), disabled: idx <= 0 }, ["← 上一题"]),
      el("span", { class: "nav-pos" }, [`${idx + 1} / ${total}`]),
      el("button", { class: "nav-btn", onClick: () => step(1), disabled: idx >= total - 1 }, [
        submitted ? "下一题 →" : "下一题（未提交）→",
      ])
    );
  }

  for (const opt of question.options) {
    optionList.append(
      el("button", { class: "option", "data-key": opt.key, onClick: () => onOptionTap(opt.key) }, [
        el("span", { class: "opt-key" }, [opt.key]),
        optionContent(opt),
      ])
    );
  }

  const navEl = el("div", { class: "practice-nav" });

  const jumpInput = el("input", {
    class: "jump-input",
    type: "number",
    min: "1",
    max: String(getBank().questions.length),
    inputmode: "numeric",
    value: String(question.originalNumber),
  }) as HTMLInputElement;
  const jumpBtn = el(
    "button",
    {
      class: "jump-btn",
      onClick: () => {
        const target = getBank().questions.find((q) => q.originalNumber === Number(jumpInput.value));
        if (target) go(`#/practice/${target.originalNumber}`);
      },
    },
    ["跳转"]
  );

  const chapterJump = ctx
    ? null
    : el(
        "div",
        { class: "chapter-jump" },
        [...new Set(getBank().questions.map((q) => q.label))]
          .filter(Boolean)
          .map((lbl) => {
            const first = getBank().questions.find((q) => q.label === lbl)!;
            return el("a", { class: "nav-btn ghost", href: `#/practice/${first.originalNumber}` }, [
              `${String(lbl).replace("chapter", "Ch.")} 起点`,
            ]);
          })
      );

  app.replaceChildren(
    header(
      ctx ? ctx.title : "顺序刷题",
      ctx ? ctx.backHref : "#/",
      ctx ? ctx.backLabel : "← 首页"
    ),
    el("div", { class: "page" }, [
      el("div", { class: ctx?.onKnown ? "qmeta with-known" : "qmeta" }, [
        el("span", { class: "q-no" }, [`第 ${idx + 1} / ${total} 题`]),
        el("span", { class: "badge neutral" }, [
          ctx?.showNumber ? `原题 #${question.originalNumber}` : ctx?.title ?? String(question.label || "").replace("chapter", "Ch."),
        ]),
        ctx?.onKnown ? el("button", { class: "known-btn", onClick: () => {
          if (leaving) return;
          leaving = true;
          window.clearTimeout(nextTimer);
          ctx.onKnown?.();
        } }, ["本题已会"]) : el("span", { class: `badge ${question.reviewStatus}` }, [statusLabel(question.reviewStatus)]),
      ]),
      el("div", { class: "bar" }, [
        el("div", { class: "bar-fill", style: `width:${pct(idx + 1, total)}%` }),
      ]),
      el("div", { class: "stem" }, [richStem(question.stem, question.stemImages, true)]),
      optionList,
      tapHint,
      el("div", { class: "practice-controls" }, [submitBtn]),
      resultBox,
      navEl,
      ctx?.extra,
      ctx ? null : el("div", { class: "jump" }, [el("span", { class: "muted small" }, ["题号跳转："]), jumpInput, jumpBtn]),
      chapterJump,
      ctx?.extra ? null : el("div", { class: "muted small" }, [
        ctx
          ? "回测中的每题都可提交、看解析、并可“标记不懂”。"
          : `上次练习：${fmtDateTime(state().practice.updatedAt)}（进度按已提交的不同题数计算）`,
      ]),
    ])
  );
  refreshOptionStyles();
  renderNav();
  updateSubmit();
  if (already) {
    renderResult(selectedArr());
    paintAnswerOptions(selectedArr());
  }
}
