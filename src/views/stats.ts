import { studyProgress } from "../progress";
import { selfCount } from "../examScoring";
import { getBank } from "../bank";
import { correctedScore } from "../answerCorrections";
import { state, activeWrongIds, examMode } from "../store";
import { el, fmtDuration, fmtDateTime } from "../ui";
import type { RouteCtx } from "../main";

function header(title: string): HTMLElement {
  return el("header", { class: "topbar" }, [
    el("a", { class: "back", href: "#/" }, ["← 首页"]),
    el("span", { class: "topbar-title" }, [title]),
  ]);
}

export function renderStats({ app }: RouteCtx): void {
  const bank = getBank();
  const total = bank.questions.length;
  const { completed } = studyProgress(bank);
  const wrong = activeWrongIds().length;
  const exams = state()
    .exams.filter((e) => e.submittedAt)
    .sort((a, b) => (a.submittedAt || 0) - (b.submittedAt || 0));

  const recs = Object.values(state().practice.records).filter((r) => r.attempts > 0);
  const attempts = recs.reduce((a, r) => a + r.attempts, 0);
  const corrects = recs.reduce((a, r) => a + r.correctCount, 0);
  const acc = attempts ? Math.round((corrects / attempts) * 100) : 0;

  const scores = exams.map((e) => e.correctCount ?? 0);
  const best = scores.length ? Math.max(...scores) : 0;
  const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0;

  const currentExams = exams.filter((e) => examMode(e) === "current");
  const legacyExams = exams.filter((e) => examMode(e) === "legacy");

  const rowsOf = (list: typeof exams) =>
    list.map((e, i) => {
      const prev = i > 0 ? list[i - 1].correctCount ?? 0 : null;
      const delta = prev === null ? null : (e.correctCount ?? 0) - prev;
      const adjusted = correctedScore(e, bank);
      return el("a", { class: "score-row", href: `#/exam/result/${e.id}` }, [
        el("span", { class: "score-seq" }, [`第 ${i + 1} 次`]),
        el("span", { class: "score-date muted small" }, [fmtDateTime(e.submittedAt)]),
        el("span", { class: "score-score" }, [
          `${e.correctCount ?? 0} / ${e.total}`,
          selfCount(e) ? el("div", { class: "small" }, [`含自评 ${selfCount(e)} 题`]) : null,
          adjusted === null ? null : el("div", { class: "small" }, [`校正分 ${adjusted}`]),
        ]),
        el("span", { class: "score-time muted small" }, [fmtDuration(e.elapsedMs)]),
        delta === null
          ? el("span", { class: "score-delta" }, ["—"])
          : el("span", { class: `score-delta ${delta >= 0 ? "ok" : "bad"}` }, [
              `${delta >= 0 ? "▲" : "▼"}${Math.abs(delta)}`,
            ]),
      ]);
    });

  const scoreTable = (title: string, list: typeof exams): HTMLElement[] =>
    list.length === 0
      ? []
      : [
          el("h2", {}, [title]),
          el("div", { class: "score-table" }, [
            el("div", { class: "score-row score-head" }, [
              el("span", { class: "score-seq" }, ["次序"]),
              el("span", { class: "score-date" }, ["日期"]),
              el("span", { class: "score-score" }, ["得分"]),
              el("span", { class: "score-time" }, ["用时"]),
              el("span", { class: "score-delta" }, ["较上次"]),
            ]),
            ...rowsOf(list),
          ]),
        ];

  app.replaceChildren(
    header("成绩与用时"),
    el("div", { class: "page" }, [
      el("div", { class: "cards" }, [
        el("div", { class: "card" }, [
          el("div", { class: "card-label" }, ["刷题进度"]),
          el("div", { class: "card-value" }, [`${completed.size}/${total}`]),
          el("div", { class: "card-hint muted small" }, ["已练和已会题目合并去重"]),
        ]),
        el("div", { class: "card" }, [
          el("div", { class: "card-label" }, ["正确率"]),
          el("div", { class: "card-value" }, [`${acc}%`]),
          el("div", { class: "card-hint muted small" }, [`答对 ${corrects}/${attempts} 次`]),
        ]),
        el("div", { class: "card" }, [
          el("div", { class: "card-label" }, ["错题数"]),
          el("div", { class: "card-value" }, [String(wrong)]),
        ]),
        el("div", { class: "card" }, [
          el("div", { class: "card-label" }, ["模拟 / 最高 / 平均"]),
          el("div", { class: "card-value" }, [`${exams.length} / ${best} / ${avg}`]),
        ]),
      ]),
      el("h2", {}, ["模拟成绩单"]),
      exams.length === 0
        ? el("div", { class: "empty" }, ["尚无已交卷的模拟记录。"])
        : el("div", {}, [
            ...scoreTable("仿真模拟", currentExams),
            ...scoreTable("老题重刷（原 250 题）", legacyExams),
          ]),
      el("div", { class: "muted small" }, [
        "点任意一行 → 查看那一次的成绩、逐题解析，并可“开始练习本次错题”。",
      ]),
      el("div", { class: "muted small" }, [
        "说明：成绩仅供本人参考；本产品未设及格线，也不代表学校官方计分规则。",
      ]),
    ])
  );
}
