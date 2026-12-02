/**
 * Converts rich clipboard content (chat replies, web pages, Word, email) into the
 * note's Markdown, so pasted headings, lists, tables, links and emphasis survive.
 */
import TurndownService from "turndown";
import { taskListItems } from "turndown-plugin-gfm";
import { saveImage } from "./images";

/** HTML worth converting: it carries structure, not just colored spans (e.g. a code editor copy). */
export function isRichHtml(html: string): boolean {
  return /<(h[1-6]|table|ul|ol|li|strong|b|em|i|a\s|blockquote|pre|code|hr|img|del|s)\b/i.test(html);
}

const cellText = (md: string) => md.trim().replace(/\s*\n\s*/g, "<br>").replace(/\|/g, "\\|");

/** Trims line ends, but keeps the two spaces that mark a line break. */
const trimLines = (md: string) => md.replace(/[ \t]+$/gm, (ws) => (ws.length >= 2 && !ws.includes("\t") ? "  " : ""));

function alignOf(cell: Element): "left" | "center" | "right" | null {
  const a = (cell.getAttribute("align") || (cell as HTMLElement).style?.textAlign || "").toLowerCase();
  return a === "center" ? "center" : a === "right" ? "right" : a === "left" ? "left" : null;
}

/** Turndown configured for the note dialect. Embedded data: images are collected into `dataImages`. */
export function createTurndown(dataImages: string[]): TurndownService {
  const td = new TurndownService({
    headingStyle: "atx",
    hr: "---",
    bulletListMarker: "-",
    codeBlockStyle: "fenced",
    emDelimiter: "_",
    strongDelimiter: "**",
    linkStyle: "inlined",
  });
  td.use([taskListItems]);
  // Text that happens to look like the inline HTML the note format uses.
  const escape = td.escape.bind(td);
  td.escape = (text) => escape(text).replace(/<(?=(?:\/?(?:em|strong|s)|br ?\/?)>)/g, "\\<");
  // "_" can't mark italics inside a word.
  td.addRule("emphasis", {
    filter: ["em", "i"],
    replacement(content, node) {
      if (!content.trim()) return content;
      const insideWord = /\w$/.test(node.previousSibling?.textContent ?? "") || /^\w/.test(node.nextSibling?.textContent ?? "");
      return insideWord ? `<em>${content}</em>` : `_${content}_`;
    },
  });
  // Link addresses end at the first ")", so brackets in them are encoded.
  td.addRule("link", {
    filter: (node) => node.nodeName === "A" && Boolean(node.getAttribute("href")),
    replacement(content, node) {
      const href = ((node as Element).getAttribute("href") ?? "").replace(/\(/g, "%28").replace(/\)/g, "%29").replace(/\s/g, "%20");
      return content.trim() ? `[${content}](${href})` : content;
    },
  });
  // Double-tilde strikethrough (the GFM plugin writes a single "~", which the note format doesn't use).
  td.addRule("strike", {
    filter: (node) => ["DEL", "S", "STRIKE"].includes(node.nodeName),
    replacement: (content) => (content.trim() ? `~~${content}~~` : content),
  });
  td.remove(["script", "style", "meta", "link", "title", "noscript", "iframe", "object", "button", "select", "textarea"]);

  // Checklists copied from another Jotr note: <li data-type="taskItem" data-checked><label><input></label><div>…</div></li>
  td.addRule("taskCheckbox", {
    filter: (node) => node.nodeName === "LABEL" && (node.parentNode as Element | null)?.getAttribute?.("data-type") === "taskItem",
    replacement: () => "",
  });

  // Lists: one space after the marker and two-space nesting, matching the editor.
  td.addRule("listItem", {
    filter: "li",
    replacement(content, node, options) {
      // Tight lists: one item per line (the editor wraps item text in <p>); nested lines indented two spaces.
      content = content.replace(/^\n+/, "").replace(/\s+$/, "");
      if (!content.includes("```")) content = content.replace(/\n{2,}/g, "\n");
      content = content.replace(/\n(?=[^\n])/g, "\n  ");
      const parent = node.parentNode as Element | null;
      const el = node as Element;
      let prefix = `${options.bulletListMarker} `;
      if (el.getAttribute?.("data-type") === "taskItem") {
        prefix = `- [${el.getAttribute("data-checked") === "true" ? "x" : " "}] `;
      }
      if (parent?.nodeName === "OL") {
        const start = Number(parent.getAttribute("start") || 1);
        prefix = `${start + Array.prototype.indexOf.call(parent.children, node)}. `;
      }
      return prefix + content + (node.nextSibling ? "\n" : "");
    },
  });

  // Tables: always GFM pipe tables (first row is the header), pipes escaped inside cells.
  td.addRule("table", {
    filter: "table",
    replacement(_content, node) {
      const rows = Array.from((node as HTMLTableElement).rows);
      if (!rows.length) return "";
      const cells = rows.map((r) => Array.from(r.cells).map((c) => cellText(td.turndown(c.innerHTML))));
      const cols = Math.max(...cells.map((r) => r.length));
      const pad = (r: string[]) => Array.from({ length: cols }, (_, i) => r[i] ?? "");
      const aligns = Array.from(rows[0].cells).map(alignOf);
      const sep = Array.from({ length: cols }, (_, i) =>
        aligns[i] === "center" ? ":---:" : aligns[i] === "right" ? "---:" : aligns[i] === "left" ? ":---" : "---",
      );
      const line = (r: string[]) => `| ${r.join(" | ")} |`;
      return `\n\n${[line(pad(cells[0])), line(sep), ...cells.slice(1).map((r) => line(pad(r)))].join("\n")}\n\n`;
    },
  });

  // Images: keep web images; embedded (data:) images are stored as note images afterwards.
  td.addRule("image", {
    filter: "img",
    replacement(_content, node) {
      const img = node as HTMLImageElement;
      const src = img.getAttribute("src") || "";
      const alt = (img.getAttribute("alt") || "").replace(/[[\]]/g, "");
      if (/^(https?|qnimg):\/\//i.test(src)) return `![${alt}](${src})`;
      if (/^data:image\//i.test(src)) {
        dataImages.push(src);
        return `![${alt || "image"}](QNPASTEIMG${dataImages.length - 1})`;
      }
      return alt ? `_[image: ${alt}]_` : "";
    },
  });

  return td;
}

/** Converts clipboard HTML to Markdown. Embedded images are saved and referenced as note images. */
export async function htmlToMarkdown(html: string): Promise<string> {
  const dataImages: string[] = [];
  let md = createTurndown(dataImages).turndown(html);

  for (let i = 0; i < dataImages.length; i++) {
    let ref = "";
    try {
      const blob = await (await fetch(dataImages[i])).blob();
      ref = await saveImage(blob);
    } catch {
      /* unsupported/oversized image: drop it */
    }
    md = md.replace(`(QNPASTEIMG${i})`, ref ? `(${ref})` : "()");
  }

  return trimLines(md.replace(/\r\n?/g, "\n").replace(/!\[[^\]]*\]\(\)/g, ""))
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
