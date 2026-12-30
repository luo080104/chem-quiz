import { drawExam } from "../examDraw";
import { earnsPoint, isSelfAssessed, selfCount, setSelfAssessed } from "../examScoring";
import { getBank, byId, scorableQuestions } from "../bank";
import { correctedScore } from "../answerCorrections";
import { oldQuestions, legacyRound } from "../legacy";
import { state, persist, uid, nowMs, reloadState, examMode, type ExamRecord } from "../store";
import { el, go, rich, richBlock, richStem, createOptionTaps, optionContent, studyBlock, fmtDuration, fmtDateTime } from "../ui";
import { statusLabel, type Question } from "../types";
import type { RouteCtx, } from "../main";

function header(title: string): HTMLElement {
  return el("header", { class: "topbar" }, [
    el("a", { class: "back", href: "#/" }, ["← 首页"]),
    el("span", { class: "topbar-title" }, [title]),
  ]);
}

function activeExam(mode: "legacy" | "current") {
  const s = state();
  return s.exams.find((e) => !e.submittedAt && e.bankId === s.bankId && examMode(e) === mode);
}

export function renderExam({ app, parts }: RouteCtx): void {
  const mode: "legacy" | "current" = parts[1] === "legacy" ? "legacy" : "current";
  reloadState();
  const exam = activeExam(mode);
  if (!exam) {
    renderExamStart(app, mode);
    return;
  }
  renderExamRunning(app, exam);
}

function examPool(mode: "legacy" | "current"): Question[] {
  if (mode === "legacy") {
    return oldQuestions(getBank().questions);
  }
  return scorableQuestions().filter((q) => q.reviewStatus === "approved");
}

const MODE_TITLE: Record<"legacy" | "current", string> = {
  legacy: "老题重刷",
  current: "仿真模拟",
};

function renderExamStart(app: HTMLElement, mode: "legacy" | "current"): void {
  const bank = getBank();
  const pool = examPool(mode);
  const size = Math.min(100, pool.length);
  const isReal = bank.questions.length >= 250 && pool.length >= 100;
  const title = MODE_TITLE[mode];
  const sub = mode === "legacy"
    ? `只从原 250 题（1a/1b/2）中随机无放回抽取 ${size} 题。`
    : `从 ${pool.length} 道已核题中随机无放回抽取 ${size} 题。`;

  app.replaceChildren(
    header(title),
    el("div", { class: "page" }, [
      el("div", { class: isReal ? "banner ok" : "banner warn" }, [
        el("strong", {}, [isReal ? `${title}：${pool.length} 抽 ${size}` : "样机演示："]),
        el("div", {}, [sub]),
      ]),
      el("ul", { class: "rules-list" }, [
        el("li", {}, [`本次抽题：${size} 题`]),
        el("li", {}, ["正计时显示用时，不设倒计时、不自动交卷"]),
        el("li", {}, ["交卷前不显示正确答案与解析"]),
        el("li", {}, ["刷新会恢复同一套卷、已答内容与计时"]),
        mode === "current" ? el("li", {}, ["点本题已会直接得 1 分，单列自评题数。交卷前可在答题卡中撤销。"]) : null,
        el("li", {}, ["未答记 0 分，不倒扣"]),
      ]),
      el(
        "button",
        {
          class: "primary-btn",
          disabled: size === 0,
          onClick: () => startExam(app, mode),
        },
        [size === 0 ? "没有可判分的题目" : `开始${title}（${size} 题）`]
      ),
    ])
  );
}

function startExam(app: HTMLElement, mode: "legacy" | "current"): void {
  const s = reloadState();
  const existing = activeExam(mode);
  if (existing) {
    renderExamRunning(app, existing);
    return;
  }
  const pool = examPool(mode).map((q) => q.id);
  const ids = drawExam(pool, 100);
  const bank = getBank();
  const rec: ExamRecord = {
    id: uid("exam"),
    bankVersion: bank.meta.version,
    bankId: bank.meta.bankId,
    mode,
    questionIds: ids,
    startedAt: nowMs(),
    submittedAt: null,
    elapsedMs: 0,
    lastTickAt: nowMs(),
    answers: {},
    correctCount: null,
    total: ids.length,
    cursor: 0,
  };
  s.exams.push(rec);
  s.activeExamId = rec.id;
  persist();
  renderExamRunning(app, rec);
}

function renderExamRunning(app: HTMLElement, exam: ExamRecord): void {
  // A second exam tab can have saved another paper since this view was rendered.
  function refreshDraft(): boolean {
    const saved = reloadState().exams.find((e) => e.id === exam.id);
    if (!saved || saved.submittedAt) {
      go(saved ? `#/exam/result/${saved.id}` : "#/");
      return false;
    }
    exam = saved;
    return true;
  }
  const qs = exam.questionIds.map((id) => byId(id)).filter((q): q is Question => !!q);
  let cursor = Math.max(0, Math.min(exam.cursor, qs.length - 1));

  const timerEl = el("span", { class: "timer" }, ["0:00"]);
  const qBox = el("div", { class: "exam-qbox" });
  const cardOverlay = el("div", { class: "overlay hidden" });
  const cardGrid = el("div", { class: "card-grid" });
  const cardCount = el("div", { class: "muted small" });
  const navEl = el("div", { class: "practice-nav" });

  function elapsed(): number {
    return exam.submittedAt ? exam.elapsedMs : nowMs() - exam.startedAt;
  }

  function tick(): void {
    if (!timerEl.isConnected) return;
    timerEl.textContent = fmtDuration(elapsed());
  }
  const interval = window.setInterval(tick, 1000);
  // safety cleanup if this view is torn down without clearing
  window.addEventListener("hashchange", () => window.clearInterval(interval), { once: true });

  function saveAnswer(qid: string, chosen: string[]): void {
    if (chosen.length) exam.answers[qid] = chosen;
    else delete exam.answers[qid];
    persist();
  }

  const taps = createOptionTaps();

  function toggle(qid: string, key: string, type: string): void {
    if (!refreshDraft()) return;
    if (isSelfAssessed(exam, qid)) {
      setSelfAssessed(exam, qid, false);
      saveAnswer(qid, [key]);
      renderQuestion();
      if (type === "single") taps.isDoubleTap(key);
      return;
    }
    const cur = new Set(exam.answers[qid] || []);
    if (type === "multiple") {
      if (cur.has(key)) cur.delete(key);
      else cur.add(key);
    } else {
      if (taps.isDoubleTap(key) && cur.has(key)) {
        if (cursor < qs.length - 1) {
          cursor++;
          renderQuestion();
          window.scrollTo(0, 0);
        }
        return;
      }
      cur.clear();
      cur.add(key);
    }
    saveAnswer(qid, [...cur]);
    paintOptions();
    renderCardGrid();
  }

  function paintOptions(): void {
    const q = qs[cursor];
    for (const child of Array.from(qBox.querySelectorAll(".option"))) {
      const btn = child as HTMLElement;
      const chosen = new Set(exam.answers[q.id] || []);
      btn.classList.toggle("selected", chosen.has(btn.dataset.key!));
    }
  }

  function toggleKnown(id: string, on: boolean): void {
    if (!refreshDraft()) return;
    setSelfAssessed(exam, id, on);
    if (on && cursor < qs.length - 1) cursor++;
    exam.cursor = cursor;
    persist();
    renderQuestion();
    window.scrollTo(0, 0);
  }

  function renderQuestion(): void {
    taps.reset();
    if (!refreshDraft()) return;
    const q = qs[cursor];
    if (exam.cursor !== cursor) {
      exam.cursor = cursor;
      persist();
    }
    const self = isSelfAssessed(exam, q.id);
    const chosen = new Set(self ? [] : exam.answers[q.id] || []);
    const opts = el("div", { class: "options" });
    for (const opt of q.options) {
      opts.append(
        el(
          "button",
          { class: `option${chosen.has(opt.key) ? " selected" : ""}`, "data-key": opt.key, onClick: () => toggle(q.id, opt.key, q.type) },
          [el("span", { class: "opt-key" }, [opt.key]), optionContent(opt)]
        )
      );
    }
    qBox.replaceChildren(
      el("div", { class: examMode(exam) === "current" ? "qmeta with-known" : "qmeta" }, [
        el("span", { class: "q-no" }, [`第 ${cursor + 1} / ${qs.length} 题`]),
        el("span", { class: "badge neutral" }, [q.type === "multiple" ? "多选" : "单选"]),
        examMode(exam) === "current" ? el("button", {
          class: "known-btn", onClick: () => toggleKnown(q.id, !self),
        }, [self ? "撤销已会" : "本题已会"]) : null,
      ]),
      el("div", { class: "bar" }, [
        el("div", { class: "bar-fill", style: `width:${Math.round(((cursor + 1) / qs.length) * 100)}%` }),
      ]),
      el("div", { class: "stem" }, [richStem(q.stem, q.stemImages, true)]),
      self ? el("div", { class: "banner" }, ["已会 · 自评 1 分。重新选择将按实际答案判分。"]) : "",
      opts
    );
    if (q.type === "single") {
      qBox.append(el("div", { class: "muted small tap-hint" }, [
        cursor === qs.length - 1
          ? "最后一题 · 选项自动保存，请手动交卷"
          : "点一次保存，0.4 秒内双击同一选项进入下一题",
      ]));
    }
    renderNav();
    renderCardGrid();
  }

  function renderNav(): void {
    navEl.replaceChildren(
      el("button", { class: "nav-btn", disabled: cursor <= 0, onClick: () => { cursor--; renderQuestion(); } }, ["← 上一题"]),
      el("button", { class: "nav-btn ghost", onClick: () => cardOverlay.classList.remove("hidden") }, ["答题卡"]),
      el("button", { class: "nav-btn", disabled: cursor >= qs.length - 1, onClick: () => { cursor++; renderQuestion(); } }, ["下一题 →"])
    );
  }

  function renderCardGrid(): void {
    cardGrid.replaceChildren();
    let answeredCount = 0;
    qs.forEach((q, i) => {
      const self = isSelfAssessed(exam, q.id);
      const answered = self || (exam.answers[q.id] || []).length > 0;
      if (answered) answeredCount++;
      cardGrid.append(
        el(
          "button",
          { class: `cell${self ? " self-mark" : answered ? " answered" : " unanswered"}${i === cursor ? " current" : ""}`, onClick: () => { cursor = i; cardOverlay.classList.add("hidden"); renderQuestion(); } },
          [String(i + 1)]
        )
      );
    });
    cardCount.textContent = `已答 ${answeredCount} / ${qs.length}，未答 ${qs.length - answeredCount}。绿色=已答，斜纹=未答，蓝色边框=当前题。`;
    if (selfCount(exam)) cardCount.textContent += `紫色为自评 ${selfCount(exam)} 题，点题号可撤销。`;
  }

  function submit(): void {
    if (!refreshDraft()) return;
    const unanswered = qs.filter((q) => !isSelfAssessed(exam, q.id) && !(exam.answers[q.id] || []).length).length;
    const msg = unanswered > 0 ? `还有 ${unanswered} 题未答，确定交卷？` : "确定交卷？";
    const count = selfCount(exam);
    if (!window.confirm(count ? `含 ${count} 道已会自评题，每题计 1 分。${msg}` : msg)) return;
    doSubmit(exam, qs);
  }

  cardOverlay.append(
    el("div", { class: "overlay-panel" }, [
      el("div", { class: "overlay-head" }, [
        el("strong", {}, ["答题卡"]),
        el("button", { class: "x", onClick: () => cardOverlay.classList.add("hidden") }, ["关闭"]),
      ]),
      cardGrid,
      cardCount,
    ])
  );

  app.replaceChildren(
    header(MODE_TITLE[examMode(exam)]),
    el("div", { class: "page" }, [
      el("div", { class: "exam-top" }, [
        el("span", { class: "exam-label" }, [`用时（正计时）`]),
        timerEl,
      ]),
      qBox,
      navEl,
      el("button", { class: "primary-btn submit-exam", onClick: submit }, ["交卷"]),
      el("div", { class: "muted small" }, [
        `本卷题库版本 v${exam.bankVersion}${exam.seed == null ? "" : ` · 种子 ${exam.seed}`} · 开考 ${fmtDateTime(exam.startedAt)}`,
      ]),
      cardOverlay,
    ])
  );
  renderQuestion();
  tick();
}

function doSubmit(exam: ExamRecord, qs: Question[]): void {
  let correct = 0;
  for (const q of qs) {
    if (earnsPoint(exam, q)) correct++;
  }
  exam.submittedAt = nowMs();
  exam.elapsedMs = exam.submittedAt - exam.startedAt;
  exam.correctCount = correct;
  exam.gradedVersion = getBank().meta.version;
  const s = state();
  s.activeExamId = s.exams.find((e) => !e.submittedAt && e.bankId === s.bankId)?.id ?? null;
  persist();
  go(`#/exam/result/${exam.id}`);
}

export function renderExamResult({ app, parts }: RouteCtx): void {
  reloadState();
  const examId = parts[2];
  const exam = state().exams.find((e) => e.id === examId);
  if (!exam) {
    app.replaceChildren(header("模拟结果"), el("div", { class: "page" }, ["找不到该次模拟记录"]));
    return;
  }
  const bankChanged = exam.bankId !== getBank().meta.bankId;
  const adjusted = correctedScore(exam, getBank());
  const qs = bankChanged
    ? []
    : exam.questionIds.map((id) => byId(id)).filter((q): q is Question => !!q);
  const items: HTMLElement[] = [];
  let wrongCount = 0;
  qs.forEach((q, i) => {
    const chosen = exam.answers[q.id] || [];
    const scorable = q.answer.length > 0;
    const self = isSelfAssessed(exam, q.id);
    const ok = earnsPoint(exam, q);
    if (scorable && !ok) wrongCount++;
    items.push(
      el("div", { class: `review-item ${scorable ? (ok ? "ok" : "bad") : "pending"}` }, [
        el("div", { class: "review-head" }, [
          el("span", { class: "q-no" }, [`第 ${i + 1} 题`]),
          el("span", { class: `badge ${q.reviewStatus}` }, [statusLabel(q.reviewStatus)]),
          scorable
            ? el("span", { class: `tag ${ok ? "ok" : "bad"}` }, [self ? "已会 +1" : ok ? "答对" : "答错"])
            : el("span", { class: "tag pending" }, ["待核"]),
        ]),
        el("div", { class: "stem small" }, [richStem(q.stem, q.stemImages, true)]),
        scorable
          ? el("div", { class: "answer-line" }, [
              el("span", { class: "muted" }, ["正确答案："]),
              rich(q.answer.join(" "), "ans"),
              el("span", { class: "muted" }, ["　你的选择："]),
              rich(self ? "本题已会（自评）" : chosen.join(" ") || "（未答）"),
            ])
          : el("div", { class: "muted" }, ["（此题为图片选项，待补图后判分）"]),
        richBlock(q.explanation || "（暂无解析）", "explain small"),
        studyBlock(q),
      ])
    );
  });

  app.replaceChildren(
    header("模拟结果"),
    el("div", { class: "page" }, [
      el("div", { class: "score-card" }, [
        adjusted !== null ? el("div", { class: "muted small" }, ["原卷得分"]) : null,
        el("div", { class: "score-num" }, [`${exam.correctCount ?? 0} / ${exam.total}`]),
        selfCount(exam) ? el("div", {}, [`实答得分 ${(exam.correctCount ?? 0) - selfCount(exam)} · 自评 ${selfCount(exam)} 题`]) : null,
        adjusted !== null ? el("div", { class: "strong" }, [
          `校正分 ${adjusted} / ${exam.total}（按更正后的答案计算）`,
        ]) : null,
        el("div", { class: "muted" }, [`用时 ${fmtDuration(exam.elapsedMs)} · ${fmtDateTime(exam.submittedAt)}`]),
        el("div", { class: "muted small" }, [`题库版本 v${exam.bankVersion}${exam.seed == null ? "" : ` · 种子 ${exam.seed}`}`]),
      ]),
      bankChanged
        ? el("div", { class: "banner warn" }, [
            `该次模拟使用的题库（${exam.bankId} v${exam.bankVersion}）与当前题库不同，逐题解析不可用；仅保留成绩与用时。`,
          ])
        : null,
      !bankChanged && wrongCount > 0
        ? el("a", { class: "drill-btn", href: `#/drill/examwrong/${exam.id}/0` }, [
            `开始练习本次错题（${wrongCount} 题）`,
          ])
        : null,
      !bankChanged && legacyRound(getBank().questions, exam)
        ? el("a", { class: "nav-btn", href: `#/round/${exam.id}` }, ["老题新知"])
        : null,
      el("div", { class: "btn-row" }, [
        el("a", { class: "nav-btn", href: "#/" }, ["返回首页"]),
        el("a", { class: "nav-btn", href: "#/stats" }, ["看历次趋势"]),
      ]),
      bankChanged
        ? null
        : el("div", { class: "muted small" }, [
            `本次错题 ${wrongCount} 道。下面为逐题解析；点上方按钮可只重做错题。`,
          ]),
      bankChanged ? null : el("h2", {}, ["逐题解析"]),
      ...items,
    ])
  );
}
