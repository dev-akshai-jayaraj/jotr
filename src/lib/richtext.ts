/**
 * Stored Markdown → HTML for the formatted (WYSIWYG) editor.
 * Uses the same parser as the on-screen renderer and exporters, so what you see in
 * the editor is what gets exported. The way back (saving) is serialize.ts.
 */
import { isListBlock, nesting, parseBlocks, type Block, type ListBlock, type Run } from "./export/model";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const imageHtml = (src: string, alt: string) => `<img src="${esc(src)}" alt="${esc(alt)}">`;

function runsToHtml(runs: Run[]): string {
  return runs
    .map((r) => {
      if (r.image) return imageHtml(r.image, r.text === "image" ? "" : r.text);
      let h = esc(r.text).replace(/\n/g, "<br>");
      if (r.code) h = `<code>${h}</code>`;
      if (r.italic) h = `<em>${h}</em>`;
      if (r.bold) h = `<strong>${h}</strong>`;
      if (r.strike) h = `<s>${h}</s>`;
      if (r.link) h = `<a href="${esc(r.link)}">${h}</a>`;
      return h;
    })
    .join("");
}

/** A table cell's content: text, with images as blocks of their own (as the editor stores them). */
function cellToHtml(runs: Run[]): string {
  let html = "";
  let text: Run[] = [];
  const flush = () => {
    const inner = runsToHtml(text).replace(/^(?:<br>)+|(?:<br>)+$/g, "");
    if (inner) html += `<p>${inner}</p>`;
    text = [];
  };
  for (const r of runs) {
    if (r.image) {
      flush();
      html += runsToHtml([r]);
    } else text.push(r);
  }
  flush();
  return html || "<p></p>";
}

/** Builds properly nested lists from flat blocks: list items and the blocks inside them. */
function listToHtml(entries: Block[], level = 0): string {
  let html = "";
  let i = 0;
  while (i < entries.length) {
    const first = entries[i];
    if (!isListBlock(first)) {
      html += blockToHtml(first);
      i++;
      continue;
    }
    const tag = first.type === "numbered" ? "ol" : "ul";
    const attrs = first.type === "task" ? ' data-type="taskList"' : first.type === "numbered" ? ` start="${first.number}"` : "";
    html += `<${tag}${attrs}>`;
    while (i < entries.length && entries[i].type === first.type) {
      const item = entries[i++] as ListBlock;
      // Deeper entries that follow belong to this item.
      const children: Block[] = [];
      while (i < entries.length && nesting(entries[i]) > level) children.push(entries[i++]);
      const text = item.runs.length || children[0]?.type !== "quote" ? `<p>${runsToHtml(item.runs)}</p>` : "";
      const body = text + listToHtml(children, level + 1);
      html += item.type === "task" ? `<li data-type="taskItem" data-checked="${item.done}">${body}</li>` : `<li>${body}</li>`;
    }
    html += `</${tag}>`;
  }
  return html;
}

function blockToHtml(b: Block): string {
  switch (b.type) {
    case "heading":
      return `<h${b.level}>${runsToHtml(b.runs)}</h${b.level}>`;
    case "paragraph":
      return `<p>${runsToHtml(b.runs)}</p>`;
    case "quote":
      return `<blockquote>${blocksToHtml(b.blocks)}</blockquote>`;
    case "code":
      return `<pre><code${b.lang ? ` class="language-${esc(b.lang)}"` : ""}>${esc(b.lines.join("\n"))}</code></pre>`;
    case "image":
      return imageHtml(b.src, b.alt);
    case "hr":
      return "<hr>";
    case "table": {
      const cell = (tag: "th" | "td", runs: Run[], c: number) =>
        `<${tag}${b.align[c] !== "left" ? ` style="text-align: ${b.align[c]}"` : ""}>${cellToHtml(runs)}</${tag}>`;
      const row = (tag: "th" | "td", cells: Run[][]) => `<tr>${cells.map((r, c) => cell(tag, r, c)).join("")}</tr>`;
      return `<table><tbody>${row("th", b.header)}${b.rows.map((r) => row("td", r)).join("")}</tbody></table>`;
    }
    default:
      return "";
  }
}

function blocksToHtml(blocks: Block[]): string {
  let html = "";
  for (let i = 0; i < blocks.length; i++) {
    if (!isListBlock(blocks[i])) {
      html += blockToHtml(blocks[i]);
      continue;
    }
    const run: Block[] = [];
    while (i < blocks.length && (isListBlock(blocks[i]) || nesting(blocks[i]) > 0)) run.push(blocks[i++]);
    i--;
    // Normalize so the shallowest item in this run is level 0.
    const min = Math.min(...run.map((b) => (isListBlock(b) ? b.indent : Infinity)));
    html += listToHtml(
      run.map((b) => (isListBlock(b) ? { ...b, indent: b.indent - min } : b.type === "blank" ? b : { ...b, depth: Math.max(1, nesting(b) - min) })),
    );
  }
  return html;
}

export function markdownToHtml(md: string): string {
  return blocksToHtml(parseBlocks(md)) || "<p></p>";
}

/** Plain text that is probably Markdown (so pasting it should keep its structure). */
export function looksLikeMarkdown(text: string): boolean {
  return /^(#{1,6}\s|\s*[-*+]\s|\s*\d+[.)]\s|>\s|```|\|.*\|)|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\)/m.test(text);
}
