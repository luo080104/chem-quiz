import { getBank } from "../bank";
import { legacyRound } from "../legacy";
import type { RouteCtx } from "../main";
import { state, type ExamRecord } from "../store";
import { el, fmtDateTime, go, sameSet } from "../ui";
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
    button("剩余老题", `已做 ${round.done} / 150 · ${round.done === 150 ? "查看结果" : "继续练习"}`,
      round.done === 150 ? path : `${path}/rest/${round.next}`),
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
  const { remaining, wrong, done, originalWrong, additionalWrong } = round;
  if (parts[2]) {
    const rest = parts[2] === "rest";
    const list = rest ? remaining : wrong;
    const index = Math.min(Number(parts[3]), list.length - 1);
    const id = list[index]?.id;
    renderPracticeList(app, list, index, {
      title: rest ? "剩余老题" : "老题新知",
      backHref: path,
      backLabel: "← 本轮总览",
      basePath: i => `${path}/${parts[2]}/${i}`,
      emptyHint: "本轮还没有错题。",
      firstAnswers: rest ? (exam.remainingAnswers ??= {}) : undefined,
      originalChoice: rest ? undefined : exam.answers[id] ?? exam.remainingAnswers?.[id],
      showNumber: true,
    });
    return;
  }
  const cards = remaining.map((q, i) => {
    const answer = exam.remainingAnswers?.[q.id];
    const status = !answer?.length ? "" : sameSet(answer, q.answer) ? "answered" : "missed";
    return el("button", { class: `cell ${status}`, onClick: () => go(`${path}/rest/${i}`) }, [String(q.originalNumber)]);
  });
  app.replaceChildren(
    el("header", { class: "topbar" }, [back, el("span", { class: "topbar-title" }, ["本轮总览"])]),
    el("div", { class: "page" }, [
      el("div", { class: "muted small" }, [`老题重刷 · ${fmtDateTime(exam.submittedAt)} · ${exam.correctCount} / 100`]),
      el("h2", {}, [`老题新知 · ${wrong.length} 题`]),
      el("p", { class: "muted small" }, [`原卷错 ${originalWrong.length} 题，剩余老题首次作答错 ${additionalWrong.length} 题。订正后仍可复习。`]),
      wrong.length ? el("button", { class: "primary-btn", onClick: () => go(`${path}/wrong/0`) }, ["重做本轮错题"]) : null,
      el("div", { class: "card-grid" }, wrong.map((q, i) =>
        el("button", { class: "cell missed", onClick: () => go(`${path}/wrong/${i}`) }, [String(q.originalNumber)])
      )),
      el("h2", {}, [`剩余老题 · 已答 ${done} / 150`]),
      done < 150 ? el("button", { class: "primary-btn", onClick: () => go(`${path}/rest/${round.next}`) }, ["继续做未答题"]) : null,
      el("div", { class: "muted small" }, ["按原题号跳转。绿色为首次答对，红色为首次答错。"]),
      el("div", { class: "card-grid" }, cards),
    ])
  );
}
