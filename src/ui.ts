import { escapeHtml, formatChem, formatScripts } from "./render";
import type { Option } from "./types";

type Child = Node | string | null | undefined | false;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | boolean | number | EventListener | undefined> = {},
  children: Child[] = []
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k === "class") node.className = String(v);
    else if (k.startsWith("on") && typeof v === "function") {
      node.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    } else if (k === "html") {
      node.innerHTML = String(v);
    } else if (v === true) {
      node.setAttribute(k, "");
    } else {
      node.setAttribute(k, String(v));
    }
  }
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    node.append(typeof c === "string" ? document.createTextNode(c) : c);
  }
  return node;
}

/** Render chemistry-aware text (returns a span with safe innerHTML). */
export function rich(text: string, className?: string): HTMLSpanElement {
  return el("span", { class: className ?? "", html: formatChem(text ?? "") });
}

export function scriptText(text: string): HTMLElement {
  return el("span", { html: formatScripts(text) });
}

export function richBlock(text: string, className?: string): HTMLElement {
  return el("div", { class: className ?? "", html: formatChem(text ?? "") });
}

const figures: Record<string, string> = {
  "chapter1b/img006.jpeg": "题目示意图",
  "chapter1c/img006.jpeg": "题目示意图",
  "chapter1c/img007.jpeg": "题目示意图",
  "chapter1c/img009.jpeg": "题目示意图",
  "chapter3a/solubility.jpeg": "各物质的溶解度曲线",
  "chapter3a/initial-rates.jpeg": "反应物浓度与初始速率表",
  "chapter3a/energy.jpeg": "反应能量曲线",
  "chapter3a/moles.jpeg": "时间与 A 的物质的量",
  "chapter3b/ka-380.jpeg": "酸的 Ka 数据表",
  "chapter3b/ka-387.jpeg": "酸的 Ka 数据表",
  "chapter3b/ka-388.jpeg": "酸的 Ka 数据表",
  "chapter3b/kb-389.jpeg": "碱的 Kb 数据表",
  "chapter3b/kb-390.jpeg": "碱的 Kb 数据表",
  "chapter4/potentials.jpeg": "标准还原电势表",
};

function viewFigure(src: string, alt: string) {
  const close = el("button", { type: "button", class: "nav-btn" }, ["关闭"]);
  const dialog = el("dialog", { class: "figure-view", "aria-label": alt }, [
    el("div", { class: "figure-bar" }, ["滑动查看原图", close]),
    el("div", { class: "figure-scroll" }, [el("img", { src, alt })]),
  ]);
  close.onclick = () => dialog.close();
  const dismiss = () => dialog.close();
  dialog.onclose = () => {
    window.removeEventListener("hashchange", dismiss);
    dialog.remove();
  };
  document.body.append(dialog);
  window.addEventListener("hashchange", dismiss);
  dialog.showModal();
}

/**
 * Render a stem that may contain inline image placeholders (U+0001).
 * Images are interleaved in order; a missing image shows a visible hint.
 */
export function richStem(text: string, images?: (string | null)[], zoom = false): HTMLElement {
  const wrap = el("div", { class: "stem-body" });
  const parts = String(text ?? "").split("\u0001");
  parts.forEach((seg, i) => {
    if (seg) wrap.append(el("span", { html: formatChem(seg) }));
    if (i < parts.length - 1) {
      const url = images?.[i];
      if (!url) {
        wrap.append(el("span", { class: "opt-image" }, ["[图片缺失]"]));
        return;
      }
      const alt = figures[url.replace(/^images\//, "")];
      if (alt) {
        const img = el("img", { class: "question-figure", src: url, alt });
        // List previews may already be links. Only add a button in the question and exam views.
        wrap.append(zoom && typeof HTMLDialogElement !== "undefined"
          ? el("button", { type: "button", class: "figure-open", onclick: () => viewFigure(url, alt) }, [img, "点图放大"])
          : img);
      } else {
        const formula = url.endsWith("/ch3nc.jpeg");
        wrap.append(el("img", { class: formula ? "inline-img concentration" : "inline-img", src: url,
          alt: formula ? "[CH₃−N≡C]" : "公式或图片" }));
      }
    }
  });
  return wrap;
}

/**
 * Collapsible "中文翻译 / 难词注释" block for the answer & explanation area.
 * Returns null when the question has neither translation nor glossary.
 */
export function studyBlock(q: {
  stemZh?: string;
  optionsZh?: Record<string, string>;
  glossary?: { term: string; meaning: string; note?: string }[];
  options?: { key: string; text: string }[];
}): HTMLElement | null {
  const zh = (q.stemZh || "").trim();
  const optsZh = q.optionsZh || {};
  const glossary = q.glossary || [];
  if (!zh && Object.keys(optsZh).length === 0 && glossary.length === 0) return null;

  const body = el("div", { class: "study-body" });
  if (zh) body.append(el("div", { class: "zh-stem" }, [el("span", { class: "muted" }, ["题干翻译："]), scriptText(zh)]));
  const optEntries = Object.entries(optsZh);
  if (optEntries.length) {
    body.append(
      el("ul", { class: "zh-options" }, optEntries.map(([k, v]) => el("li", {}, [`${k}. `, scriptText(v)])))
    );
  }
  if (glossary.length) {
    body.append(
      el("div", { class: "glossary-title"}, ["难词 / 术语："]),
      el(
        "dl",
        { class: "glossary" },
        glossary.flatMap((g) => [
          el("dt", {}, [g.term]),
          el("dd", {}, [g.note ? `${g.meaning}（${g.note}）` : g.meaning]),
        ])
      )
    );
  }
  return el("details", { class: "study", open: true }, [
    el("summary", {}, ["中文翻译 / 难词注释"]),
    body,
  ]);
}

export function optionContent(opt: Option): HTMLElement {
  if (opt.imageUrl) {
    const prefix = opt.imagePrefix ?? "";
    return el("span", { class: "opt-text opt-imagebox" }, [
      prefix,
      el("img", { class: "opt-img", src: opt.imageUrl, alt: opt.text.slice(prefix.length) || "图片选项" }),
    ]);
  }
  if (opt.textImages && opt.textImages.length) {
    const wrap = el("span", { class: "opt-text" });
    const parts = opt.text.split("\u0001");
    parts.forEach((seg, i) => {
      if (seg) wrap.append(el("span", { html: formatChem(seg) }));
      if (i < parts.length - 1) {
        const url = opt.textImages![i];
        if (url) wrap.append(el("img", { class: "inline-img", src: url, alt: "公式" }));
      }
    });
    return wrap;
  }
  return rich(opt.text, "opt-text");
}

export function clear(node: HTMLElement): void {
  node.replaceChildren();
}

/** Only two consecutive taps on the same option within this question can confirm. */
export function createOptionTaps() {
  let previous: string | undefined;
  let lastAt = 0;
  return {
    reset() {
      previous = undefined;
    },
    isDoubleTap(key: string): boolean {
      const now = performance.now();
      const confirmed = previous === key && now - lastAt <= 400;
      previous = confirmed ? undefined : key;
      lastAt = now;
      return confirmed;
    },
  };
}

export function go(hash: string): void {
  location.hash = hash;
}

export function pct(n: number, d: number): number {
  if (d <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((n / d) * 100)));
}

export function fmtDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (x: number) => String(x).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export function fmtDateTime(ms: number | null | undefined): string {
  if (!ms) return "—";
  const d = new Date(ms);
  const pad = (x: number) => String(x).padStart(2, "0");
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function sameSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort();
  const sb = [...b].sort();
  return sa.every((x, i) => x === sb[i]);
}

export { escapeHtml };
