/**
 * Bridges the note's stored Markdown and the formatted (WYSIWYG) editor.
 *   Markdown → HTML: uses the same parser as the on-screen renderer and exporters.
 *   HTML → Markdown: uses the same Turndown rules as rich paste.
 * Keeping one dialect means what you see in the editor is what gets saved and exported.
 */
import { parseBlocks, type Block, type Run } from "./export/model";
import { createTurndown } from "./paste";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function runsToHtml(runs: Run[]): string {
  return runs
    .map((r) => {
      if (r.image) return `<img src="${esc(r.image)}" alt="${esc(r.text === "image" ? "" : r.text)}">`;
      let h = esc(r.text);
      if (r.code) h = `<code>${h}</code>`;
      if (r.italic) h = `<em>${h}</em>`;
      if (r.bold) h = `<strong>${h}</strong>`;
      if (r.strike) h = `<s>${h}</s>`;
      if (r.link) h = `<a href="${esc(r.link)}">${h}</a>`;
      return h;
    })
    .join("");
}

type ListBlock = Extract<Block, { type: "bullet" | "numbered" | "task" }>;
const isList = (b: Block): b is ListBlock => b.type === "bullet" || b.type === "numbered" || b.type === "task";

/** Builds properly nested lists from flat list items carrying indent levels. */
function listsToHtml(items: ListBlock[], level = 0): string {
  let html = "";
  let i = 0;
  while (i < items.length) {
    const type = items[i].type;
    const tag = type === "numbered" ? "ol" : "ul";
    const attrs =
      type === "task" ? ' data-type="taskList"' : type === "numbered" && items[i].type === "numbered" ? ` start="${(items[i] as { number: number }).number}"` : "";
    html += `<${tag}${attrs}>`;
    while (i < items.length && items[i].type === type) {
      const item = items[i];
      i++;
      // Deeper items that follow belong to this item.
      const children: ListBlock[] = [];
      while (i < items.length && items[i].indent > level) children.push(items[i++]);
      const nested = children.length ? listsToHtml(children, level + 1) : "";
      const body = `<p>${runsToHtml(item.runs)}</p>${nested}`;
      html += item.type === "task" ? `<li data-type="taskItem" data-checked="${item.done}">${body}</li>` : `<li>${body}</li>`;
    }
    html += `</${tag}>`;
  }
  return html;
}

export function markdownToHtml(md: string): string {
  const blocks = parseBlocks(md);
  let html = "";
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (isList(b)) {
      const items: ListBlock[] = [];
      while (i < blocks.length && isList(blocks[i])) items.push(blocks[i++] as ListBlock);
      i--;
      // Normalize so the shallowest item in this run is level 0.
      const min = Math.min(...items.map((x) => x.indent));
      html += listsToHtml(items.map((x) => ({ ...x, indent: x.indent - min })));
      continue;
    }
    switch (b.type) {
      case "heading":
        html += `<h${b.level}>${runsToHtml(b.runs)}</h${b.level}>`;
        break;
      case "paragraph":
        html += `<p>${runsToHtml(b.runs)}</p>`;
        break;
      case "quote": {
        let inner = `<p>${runsToHtml(b.runs)}</p>`;
        while (blocks[i + 1]?.type === "quote") inner += `<p>${runsToHtml((blocks[++i] as { runs: Run[] }).runs)}</p>`;
        html += `<blockquote>${inner}</blockquote>`;
        break;
      }
      case "code":
        html += `<pre><code>${esc(b.lines.join("\n"))}</code></pre>`;
        break;
      case "image":
        html += `<img src="${esc(b.src)}" alt="${esc(b.alt)}">`;
        break;
      case "hr":
        html += "<hr>";
        break;
      case "table": {
        const cell = (tag: "th" | "td", runs: Run[], c: number) =>
          `<${tag}${b.align[c] !== "left" ? ` style="text-align: ${b.align[c]}"` : ""}><p>${runsToHtml(runs)}</p></${tag}>`;
        html += `<table><tbody><tr>${b.header.map((r, c) => cell("th", r, c)).join("")}</tr>${b.rows
          .map((row) => `<tr>${row.map((r, c) => cell("td", r, c)).join("")}</tr>`)
          .join("")}</tbody></table>`;
        break;
      }
      case "blank":
        break;
    }
  }
  return html || "<p></p>";
}

let service: ReturnType<typeof createTurndown> | null = null;

/** Editor HTML → stored Markdown. */
export function htmlToMarkdownSync(html: string): string {
  service ??= createTurndown([]);
  return service
    .turndown(html)
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Plain text that is probably Markdown (so pasting it should keep its structure). */
export function looksLikeMarkdown(text: string): boolean {
  return /^(#{1,6}\s|\s*[-*+]\s|\s*\d+[.)]\s|>\s|```|\|.*\|)|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\)/m.test(text);
}
