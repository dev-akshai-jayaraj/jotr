/**
 * Editor document → stored Markdown.
 *
 * Everything written here must read back as the same document through
 * parseBlocks() + markdownToHtml(); serialize.test.ts checks that round trip.
 * Notes auto-save, so anything lost here would be lost for good.
 *
 * Where plain Markdown can't express something, standard inline HTML is used:
 *   <em>/<strong>/<s>  styles that can't use delimiters (e.g. italics inside a word)
 *   <br>               line breaks in headings and table cells, and repeated breaks
 */
import type { Node } from "@tiptap/pm/model";
import { AUTO_URL, BOLD, ITALIC, STRIKE, TABLE_SEP } from "./export/model";

interface Piece {
  text: string;
  code: boolean;
  link: string;
  bold: boolean;
  strike: boolean;
  italic: boolean;
}

type Style = "link" | "bold" | "strike" | "italic";
/** Outermost first. Styles are always nested in this order. */
const STYLES: Style[] = ["link", "bold", "strike", "italic"];

const DELIMITED = {
  bold: { mark: "**", tag: "strong", valid: new RegExp(`^${BOLD}$`) },
  strike: { mark: "~~", tag: "s", valid: new RegExp(`^${STRIKE}$`) },
  italic: { mark: "_", tag: "em", valid: new RegExp(`^${ITALIC}$`) },
};

const encodeUrl = (url: string) => url.replace(/[\s()<>\\]/g, (c) => (c === "(" ? "%28" : c === ")" ? "%29" : encodeURIComponent(c)));

function escapeText(text: string, strike: boolean): string {
  return text
    .replace(/[\\`*_[\]]/g, "\\$&")
    .replace(strike ? /~/g : /~(?=~)|(?<=~)~/g, "\\~")
    .replace(/<(?=(?:\/?(?:em|strong|s)|br ?\/?)>)/g, "\\<");
}

/** Plain text. Bare web addresses stay unescaped so they remain links. */
function plainText(p: Piece, last: boolean): string {
  if (p.link) return escapeText(p.text, p.strike);
  let out = "";
  let done = 0;
  for (const m of p.text.matchAll(new RegExp(AUTO_URL, "g"))) {
    out += escapeText(p.text.slice(done, m.index), p.strike);
    done = m.index + m[0].length;
    // Directly followed by a styled piece, the address would swallow its delimiter.
    out += done === p.text.length && !last ? `[${escapeText(m[0], p.strike)}](${encodeUrl(m[0])})` : m[0];
  }
  out += escapeText(p.text.slice(done), p.strike);
  return last ? out : out.replace(/!$/, "\\!"); // "!" + link would read as an image
}

function codeSpan(text: string): string {
  const longest = Math.max(0, ...Array.from(text.matchAll(/`+/g), (m) => m[0].length));
  const ticks = "`".repeat(longest + 1);
  const pad = text.startsWith("`") || text.endsWith("`") || (text.length > 2 && text.startsWith(" ") && text.endsWith(" ") && text.trim()) ? " " : "";
  return ticks + pad + text + pad + ticks;
}

function inlineMarkdown(pieces: Piece[], styles: Style[] = STYLES, last = true): string {
  const [style, ...inner] = styles;
  if (!style) {
    return pieces.map((p, i) => (p.code ? codeSpan(p.text) : plainText(p, last && i === pieces.length - 1))).join("");
  }
  let out = "";
  for (let i = 0; i < pieces.length; ) {
    let end = i + 1;
    while (end < pieces.length && pieces[end][style] === pieces[i][style]) end++;
    const value = pieces[i][style];
    const isLast = last && end === pieces.length;
    const content = inlineMarkdown(pieces.slice(i, end), inner, isLast || Boolean(value));
    // Delimiters must touch the text, so spaces at the edges move outside.
    const [, lead, core, trail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(content)!;
    if (!value || !core) out += content;
    else if (style === "link") out += `${lead}[${core}](${encodeUrl(String(value))})${trail}`;
    else {
      const { mark, tag, valid } = DELIMITED[style];
      const before = (out + lead).slice(-1);
      const after = trail || (pieces[end]?.text ?? "");
      const marked = mark + core + mark;
      const insideWord = style === "italic" && (/\w$/.test(before) || /^\w/.test(after));
      out += lead + (valid.test(marked) && !insideWord ? marked : `<${tag}>${core}</${tag}>`) + trail;
    }
    i = end;
  }
  return out;
}

/** A text block's content as Markdown, with "\n" for line breaks. */
function inline(block: Node): string {
  const pieces: Piece[] = [];
  block.forEach((node) => {
    const text = node.isText ? node.text! : node.type.name === "hardBreak" ? "\n" : "";
    if (!text) return;
    const has = (name: string) => node.marks.some((m) => m.type.name === name);
    const code = node.isText && has("code");
    const next: Piece = {
      text,
      code,
      link: String(node.marks.find((m) => m.type.name === "link")?.attrs.href ?? ""),
      bold: has("bold"),
      strike: has("strike"),
      italic: has("italic"),
    };
    const prev = pieces[pieces.length - 1];
    if (prev && !prev.code && !code && STYLES.every((s) => prev[s] === next[s])) prev.text += text;
    else pieces.push(next);
  });
  return inlineMarkdown(pieces)
    .split("\n")
    .map((l) => l.replace(/^[ \t]+|[ \t]+$/g, ""))
    .join("\n")
    .replace(/^\n+|\n+$/g, "");
}

/** Escapes text at the start of a line that would otherwise start a list, heading, quote or table. */
function escapeLineStart(line: string): string {
  if (TABLE_SEP.test(line)) return line.replace("-", "\\-");
  return line
    .replace(/^([-+](?=\s|$)|>)/, "\\$1")
    .replace(/^(#{1,6})(?=\s|$)/, "\\$1")
    .replace(/^(\d{1,9})([.)])(?=\s|$)/, "$1\\$2")
    .replace(/^-(?=[ \t]*-[ \t]*-)/, "\\-");
}

/** Paragraph text. A break is two trailing spaces; next to an empty line it has to be <br>. */
function textBlock(block: Node): string {
  const lines = inline(block).split("\n");
  return lines
    .map((line, i) => {
      const starts = i === 0 || (line && lines[i - 1]);
      const text = starts ? escapeLineStart(line) : line;
      if (i === lines.length - 1) return text;
      return text + (line && lines[i + 1] ? "  \n" : "<br>");
    })
    .join("");
}

const singleLine = (block: Node) => inline(block).replace(/\n/g, "<br>");

const image = (node: Node) => `![${String(node.attrs.alt ?? "").replace(/[[\]\n]/g, "")}](${encodeUrl(String(node.attrs.src ?? ""))})`;

function code(node: Node): string {
  const text = node.textContent;
  const longest = Math.max(2, ...Array.from(text.matchAll(/^[ \t]*(`{3,})/gm), (m) => m[1].length));
  const fence = "`".repeat(longest + 1);
  return `${fence}${node.attrs.language ?? ""}\n${text}\n${fence}`;
}

function table(node: Node): string {
  const rows: string[][] = [];
  const aligns: string[] = [];
  node.forEach((row, _, r) => {
    const cells: string[] = [];
    row.forEach((cell) => {
      const parts: string[] = [];
      cell.forEach((b) => {
        parts.push(b.type.name === "image" ? image(b) : b.isTextblock ? singleLine(b) : escapeText(b.textContent, false));
      });
      if (r === 0) aligns.push(...Array<string>(cell.attrs.colspan ?? 1).fill(cell.attrs.align ?? ""));
      cells.push(parts.filter(Boolean).join("<br>").replace(/\|/g, "\\|"));
      for (let extra = (cell.attrs.colspan ?? 1) - 1; extra > 0; extra--) cells.push("");
    });
    rows.push(cells);
  });
  const width = Math.max(...rows.map((r) => r.length));
  const line = (cells: string[]) => `| ${Array.from({ length: width }, (_, i) => cells[i] ?? "").join(" | ")} |`;
  const rule = Array.from({ length: width }, (_, i) =>
    aligns[i] === "center" ? ":---:" : aligns[i] === "right" ? "---:" : aligns[i] === "left" ? ":---" : "---",
  );
  return [line(rows[0]), line(rule), ...rows.slice(1).map(line)].join("\n");
}

const isList = (node: Node) => ["bulletList", "orderedList", "taskList"].includes(node.type.name);

function list(node: Node): string {
  const items: string[] = [];
  node.forEach((item, _, i) => {
    const prefix =
      node.type.name === "taskList"
        ? `- [${item.attrs.checked ? "x" : " "}] `
        : node.type.name === "orderedList"
          ? `${(node.attrs.start ?? 1) + i}. `
          : "- ";
    let content = "";
    item.forEach((child, _, n) => {
      const md = block(child);
      if (n === 0) content = md;
      // Nested lists follow directly; other blocks need a blank line to stay separate.
      else if (md) content += (isList(child) ? "\n" : "\n\n") + md;
    });
    items.push((prefix + content.replace(/\n(?=[^\n])/g, "\n  ")).replace(/^(.*?)[ \t]+$/, "$1"));
  });
  return items.join("\n");
}

function block(node: Node): string {
  switch (node.type.name) {
    case "heading": {
      const text = singleLine(node).replace(/(^|\s)(#+)$/, "$1\\$2");
      return text && `${"#".repeat(node.attrs.level)} ${text}`;
    }
    case "blockquote":
      return blocks(node)
        .split("\n")
        .map((l) => (l ? `> ${l}` : ">"))
        .join("\n");
    case "codeBlock":
      return code(node);
    case "image":
      return image(node);
    case "horizontalRule":
      return "---";
    case "table":
      return table(node);
    case "bulletList":
    case "orderedList":
    case "taskList":
      return list(node);
    default:
      return node.isTextblock ? textBlock(node) : escapeText(node.textContent, false);
  }
}

function blocks(parent: Node): string {
  const out: string[] = [];
  parent.forEach((node) => {
    const md = block(node);
    if (md) out.push(md);
  });
  return out.join("\n\n");
}

export function docToMarkdown(doc: Node): string {
  return blocks(doc).trim();
}
