import { getBank } from "../bank";
import { legacyRound } from "../legacy";
import type { RouteCtx } from "../main";
import { state, type ExamRecord } from "../store";
import { el, fmtDateTime, go } from "../ui";
import { renderPracticeList } from "./practice";

export function roundButtons(exam?: ExamRecord): HTMLElement[] {
  if (!exam || exam.bankId !== getBank().meta.bankId) return [];
  const round = legacyRound(getBank().questions, exam);
  if (!round) return [];
  const path = `#/round/${exam.id}`;
  const button = (title: string, detail: string, target: string) =>
    el("button", { class: "round-link", onClick: () => go(target) }, [
      el("strong", {}, [title]), el("span", {}, [detail]), el("b", {}, ["›"]),
    ]);
  return [
    button("老题新知", `本轮错题 ${round.wrong.length} 道 · 查看与重做`, path),
  ];
}

export function renderRound({ app, parts }: RouteCtx): void {
  const exam = state().exams.find(e => e.id === parts[1] && e.bankId === getBank().meta.bankId);
  const round = legacyRound(getBank().questions, exam);
  const back = el("a", { class: "back", href: "#/" }, ["← 首页"]);
  if (!exam || !round) {
    app.replaceChildren(el("div", { class: "page" }, [back, el("p", {}, ["找不到对应的老题卷。"])]));
    return;
  }
  const path = `#/round/${exam.id}`;
  const { remaining, wrong, originalWrong, additionalWrong } = round;
  if (parts[2]) {
    const rest = parts[2] === "rest";
    const replay = parts[2] === "replay";
    const list = rest ? remaining : replay ? round.replay : wrong;
    const index = Math.min(Number(parts[3]), list.length - 1);
    const id = list[index]?.id;
    renderPracticeList(app, list, index, {
      title: rest ? "剩余老题" : replay ? "剩余老题2" : "老题新知",
      backHref: path,
      backLabel: "← 本轮总览",
      basePath: i => `${path}/${parts[2]}/${i}`,
      emptyHint: "本轮还没有错题。",
      firstAnswers: rest ? (exam.remainingAnswers ??= {}) : replay ? (exam.replayAnswers ??= {}) : undefined,
      mistakes: replay ? (exam.replayMistakes ??= {}) : undefined,
      originalChoice: rest || replay ? undefined :
        exam.replayMistakes?.[id] ?? exam.answers[id] ?? exam.remainingAnswers?.[id],
      showNumber: true,
    });
    return;
  }
  app.replaceChildren(
    el("header", { class: "topbar" }, [back, el("span", { class: "topbar-title" }, ["本轮总览"])]),
    el("div", { class: "page" }, [
      el("div", { class: "muted small" }, [`老题卷 · ${fmtDateTime(exam.submittedAt)} · ${exam.correctCount} / 100`]),
      el("h2", {}, [`老题新知 · ${wrong.length} 题`]),
      el("p", { class: "muted small" }, [`原卷错 ${originalWrong.length} 题，卷外练习首答错 ${additionalWrong.length} 题，原卷重练错过 ${round.replayWrong.length} 题。重复错题只列一次，订正后仍可复习。`]),
      wrong.length ? el("button", { class: "primary-btn", onClick: () => go(`${path}/wrong/0`) }, ["重做本轮错题"]) : null,
      el("div", { class: "card-grid" }, wrong.map((q, i) =>
        el("button", { class: "cell missed", onClick: () => go(`${path}/wrong/${i}`) }, [String(q.originalNumber)])
      )),
    ])
  );
}
