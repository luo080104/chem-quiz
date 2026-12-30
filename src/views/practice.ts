import { openReview } from "../review";
import { earnsPoint } from "../examScoring";
import { newDeck, recallDeck, recallNote, openRecall } from "../recall";
import { getBank, byId } from "../bank";
import {
  state,
  reloadState,
  persist,
  recordPracticeAnswer,
  toggleFlag,
  isFlagged,
  archiveWrong,
  removeFlag,
  activeWrongIds,
  flaggedQuestionIds,
} from "../store";
import {
  el,
  go,
  rich,
  richBlock,
  scriptText,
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
  recall?: Set<string>;
  review?: "wrong" | "flag";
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

export function renderReview({ app, parts }: RouteCtx): void {
  const kind = parts[1] === "wrong" ? "wrong" : "flag";
  const wrong = kind === "wrong";
  reloadState();
  const ids = (wrong ? activeWrongIds() : flaggedQuestionIds()).filter(id => byId(id));
  const { round, idx } = openReview(kind, ids, parts[2] === undefined ? undefined : Number(parts[2]));
  const basePath = (i: number) => `#/drill/${kind}/${i}`;
  if (idx >= 0) history.replaceState(history.state, "", basePath(idx));
  renderPracticeList(app, resolve(round.order), idx, {
    title: wrong ? "错题回测" : "标记不懂回测", review: kind, showNumber: true,
    backHref: wrong ? "#/wrongbook" : "#/flagged",
    backLabel: wrong ? "← 错题复习" : "← 标记不懂",
    basePath, emptyHint: wrong ? "错题列表为空，先去做题吧。" : "还没有标记不懂的题。",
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
    el("p", { class: "muted" }, ["点原题号可撤销已会，并回到该题。已会题计入刷题进度，不改变练习正确率和模拟抽题。"]),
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
  const practice = reloadState().practice;
  const linkSeed = parts[3] === undefined ? undefined : Number(parts[3]) >>> 0;
  const { deck, seed, idx, answered } = openRecall(pool, practice.recall, Number(parts[2]) || 0, linkSeed);
  const path = (i: number) => `#/drill/quick/${i}/${seed}`;
  if (deck.length) {
    practice.recall = { seed, cursor: deck[idx].id, answered: [...answered] };
    persist();
    history.replaceState(history.state, "", path(idx));
  }
  renderPracticeList(app, deck, idx, {
    title: "直接刷透", backHref: "#/", backLabel: "← 首页", showNumber: true,
    basePath: path, emptyHint: "当前题库没有对应原题。",
    recall: answered,
    extra: el("details", { class: "recall-jump" }, [
      el("summary", {}, ["按原题号跳转"]),
      el("div", { class: "card-grid" }, deck.map((q, i) =>
        el("button", { class: i === idx ? "cell current" : answered.has(q.id) ? "cell answered" : "cell", onClick: () => go(path(i)) },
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
  let total = list.length;
  let idx = Math.max(0, Math.min(startIndex, total - 1));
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

  const answered = ctx?.recall ?? (ctx?.review ? new Set(state().practice.reviews?.[ctx.review]?.answered) : undefined);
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
    tapHint.textContent = submitted
      ? correct === true ? "已答对 · 改答请点「重做本题」" : "可重做本题，或手动进入下一题"
      : idx === total - 1 ? "最后一题 · 双击同一选项提交" : "0.4 秒内双击同一选项提交，答错停留";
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
    if (leaving || (submitted && (correct !== true || ctx?.recall))) return;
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

  function onPickSubmit(doubleTap = false): void {
    if (submitted || selected.size === 0) return;
    taps.reset();
    submitted = true;
    const chosen = selectedArr();
    correct = question.answer.length === 0 ? null : sameSet(chosen, question.answer);
    if (ctx?.firstAnswers) ctx.firstAnswers[question.id] ??= chosen.slice();
    if (ctx?.mistakes && correct === false) ctx.mistakes[question.id] ??= chosen.slice();
    if (answered) {
      answered.add(question.id);
      const practice = state().practice;
      const progress = ctx?.review ? practice.reviews?.[ctx.review] : practice.recall;
      if (progress) progress.answered = [...answered];
    }
    if (ctx?.review) {
      previousAction?.remove();
      history.replaceState(null, "");
    }
    recordPracticeAnswer(question.id, chosen, correct);
    sfx(correct === true ? "correct" : correct === false ? "wrong" : "tap");
    renderResult(chosen);
    paintAnswerOptions(chosen);
    refreshOptionStyles();
    renderNav();
    updateSubmit();
    // 双击只影响提交速度。所有练习都只在答对后自动翻页。
    if (correct !== true) {
      resultBox.scrollIntoView({ block: "start" });
      return;
    }
    if (ctx?.review && (idx === total - 1 || answered?.size === total)) resultBox.scrollIntoView({ block: "start" });
    if (answered?.size === total) return;
    if (idx < total - 1) {
      nextTimer = window.setTimeout(() => {
        if (leaving || !resultBox.isConnected) return;
        if (answered) {
          const next = list.findIndex((q, i) => i > idx && !answered.has(q.id));
          const pending = next >= 0 ? next : list.findIndex(q => !answered.has(q.id));
          if (pending >= 0) step(pending - idx, true);
        } else step(1);
      }, ctx?.recall ? 300 : doubleTap ? 450 : 900);
    }
  }

  function renderResult(chosen: string[]): void {
    const q = question;
    resultBox.replaceChildren();
    resultBox.classList.remove("hidden", "ok", "bad", "pending");
    const note = ctx?.recall && correct === false ? recallNote(q.originalNumber) : undefined;
    if (ctx?.recall && correct === true) {
      const last = idx === total - 1;
      const complete = ctx.recall.size === total;
      resultBox.classList.add("ok");
      resultBox.append(el("div", { class: "result-title" }, [
        complete ? "✓ 答对 · 本轮已完成" : last ? "✓ 答对 · 已到最后一题" : "✓ 答对",
      ]));
      if (!last && !complete) return;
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
        el("strong", {}, [`笔记 ${note.number} · 口诀`]), scriptText(note.text),
      ]));
    }
    if (answered?.size === total) {
      resultBox.append(el("a", { class: "nav-btn", href: ctx?.backHref }, [
        ctx?.review ? "本轮已完成 · 返回列表" : "本轮已完成 · 返回首页",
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
    if (!ctx?.review || (ctx.review === "wrong" && !isFlagged(q.id))) resultBox.append(flagBtn);
    if (ctx?.review && correct === true && (idx === total - 1 || answered?.size === total)) {
      resultBox.prepend(reviewAction(q, true));
    }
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
            window.scrollTo(0, 0);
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

  function step(delta: number, forward = delta > 0): void {
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= total) return;
    leaving = true;
    go(ctx ? ctx.basePath(nextIdx) : `#/practice/${list[nextIdx].originalNumber}`);
    if (ctx?.review && forward && correct === true) {
      history.replaceState({ review: {
        kind: ctx.review, id: question.id, next: list[nextIdx].id,
        at: state().practice.records[question.id].lastPracticedAt,
      } }, "");
    }
  }

  function reviewAction(target: Question, last: boolean): HTMLElement {
    const at = state().practice.records[target.id].lastPracticedAt;
    const action = el("div", { class: "review-action" }, [
      el("span", {}, [`原题 #${target.originalNumber} 已答对`]),
      el("button", { class: "known-btn", onClick: () => {
        if (!ctx?.review || leaving) return;
        const record = reloadState().practice.records[target.id];
        const wrong = ctx.review === "wrong";
        const active = wrong ? activeWrongIds() : flaggedQuestionIds();
        const order = state().practice.reviews?.[ctx.review]?.order;
        const removed = list.indexOf(target);
        if (!record?.lastCorrect || record.lastPracticedAt !== at || !active.includes(target.id) ||
            !active.includes(question.id) || order?.[idx] !== question.id || order[removed] !== target.id) {
          action.textContent = "记录已变动，请返回列表重新进入。";
          return;
        }
        if (wrong) archiveWrong(target.id);
        else removeFlag(target.id);
        if (last) return go(ctx.backHref);
        // Keep the current question and its unsubmitted selection on screen.
        list.splice(removed, 1);
        answered?.delete(target.id);
        if (removed < idx) idx--;
        total--;
        history.replaceState(null, "", ctx.basePath(idx));
        action.textContent = wrong ? "已移至「曾经错过」" : "已移至「曾经不懂」";
        position.textContent = `第 ${idx + 1} / ${total} 题`;
        fill.style.width = `${pct(idx + 1, total)}%`;
        renderNav();
        updateSubmit();
      } }, [last ? "移除本题" : "移除上一题"]),
    ]);
    return action;
  }

  function renderNav(): void {
    const pending = answered && idx === total - 1
      ? list.findIndex((q, i) => i !== idx && !answered.has(q.id)) : -1;
    navEl.replaceChildren(
      el("button", { class: "nav-btn", onClick: () => step(-1), disabled: idx <= 0 }, ["← 上一题"]),
      el("span", { class: "nav-pos" }, [`${idx + 1} / ${total}`]),
      pending >= 0 ? el("button", { class: "nav-btn", onClick: () => step(pending - idx) }, ["补做未答题 →"]) :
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
  const position = el("span", { class: "q-no" }, [`第 ${idx + 1} / ${total} 题`]);
  const fill = el("div", { class: "bar-fill", style: `width:${pct(idx + 1, total)}%` });
  const marker = history.state?.review;
  const prior = marker && list.find(q => q.id === marker.id);
  const record = prior && state().practice.records[prior.id];
  const previousAction = ctx?.review && marker?.kind === ctx.review && prior && marker.id === prior.id &&
    marker.next === question.id && record?.lastCorrect && record.lastPracticedAt === marker.at
    ? reviewAction(prior, false) : null;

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
      previousAction,
      el("div", { class: ctx?.onKnown ? "qmeta with-known" : "qmeta" }, [
        position,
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
        fill,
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
        ctx?.review ? "答对后可选择移除，历史记录保留。" : ctx
          ? "回测中的每题都可提交、看解析、并可“标记不懂”。"
          : `上次练习：${fmtDateTime(state().practice.updatedAt)}（进度包含已会题，同一题只计一次）`,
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
