/**
 * Format-neutral document model shared by the editor, the on-screen renderer (MarkdownView)
 * and the PDF / Word exporters. Parses the Markdown the editor writes (see ../serialize.ts):
 * headings, lists, checklists, quotes, code, tables, images, links and inline styles.
 */
import { formatFullDate } from "../format";
import { noteName } from "../markdown";
import type { Note } from "../../types";

export interface Run {
  /** May contain "\n": a line break inside the block (Shift+Enter). */
  text: string;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  code?: boolean;
  /** Hyperlink target (http/https/mailto are opened; others render as text). */
  link?: string;
  /** Inline image (an image mid-sentence). */
  image?: string;
}

export type Align = "left" | "center" | "right";

/** A non-list block can belong to a list item: `depth` is how many list levels it sits inside. */
interface InList {
  depth?: number;
}

export type Block =
  | ({ type: "heading"; level: 1 | 2 | 3; runs: Run[] } & InList)
  | ({ type: "paragraph"; runs: Run[] } & InList)
  | { type: "bullet"; indent: number; runs: Run[] }
  | { type: "numbered"; indent: number; number: number; listId: number; runs: Run[] }
  | { type: "task"; indent: number; done: boolean; line: number; runs: Run[] }
  | ({ type: "quote"; blocks: Block[] } & InList)
  | ({ type: "code"; lines: string[]; lang?: string } & InList)
  | ({ type: "image"; src: string; alt: string } & InList)
  | ({ type: "table"; align: Align[]; header: Run[][]; rows: Run[][][] } & InList)
  | ({ type: "hr" } & InList)
  | { type: "blank" };

export type ListBlock = Extract<Block, { type: "bullet" | "numbered" | "task" }>;
export const isListBlock = (b: Block): b is ListBlock => b.type === "bullet" || b.type === "numbered" || b.type === "task";

/** How deep a block is nested in lists: an item's own level, or the depth of a block inside an item. */
export const nesting = (b: Block): number => (isListBlock(b) ? b.indent : b.type === "blank" ? 0 : (b.depth ?? 0));

export interface ExportNote {
  title: string;
  created: string;
  edited: string | null;
  pinned: boolean;
  tags: { name: string; color: string }[];
  blocks: Block[];
}

// ---- inline --------------------------------------------------------------

/** Text up to an unescaped `stop` character. */
const body = (stop: string) => String.raw`(?:\\[\s\S]|[^\\${stop}])+?`;

/** Bare web/mail address. Ends at a backslash, which always starts an escape. */
export const AUTO_URL = String.raw`\b(?:https?:\/\/|mailto:)[^\s<>()\\]*[^\s<>()\\.,;:!?'"*_~]`;

/** Delimited styles, shared with the serializer so it only writes what parses back. */
export const BOLD = String.raw`\*\*${body("*")}\*\*`;
export const STRIKE = `~~${body("~")}~~`;
export const ITALIC = String.raw`(?<!\w)_(?=[^_\s])${body("_")}_(?!\w)`;

const inlinePattern = (autolink: boolean) =>
  new RegExp(
    [
      "(?<esc>\\\\[\\\\`*_{}\\[\\]()#+\\-.!|~<>])",
      "(?<code>(?<tick>`+)(?<cbody>[^`\\n]|[^`\\n][^\\n]*?[^`\\n])\\k<tick>(?!`))",
      "(?<br><br ?\\/?>)",
      "(?<img>!\\[(?<ialt>[^\\]\\n]*)\\]\\((?<isrc>[^)\\s]+)\\))",
      "(?<link>\\[(?<ltext>(?:\\\\[\\s\\S]|[^\\]\\\\])+)\\]\\((?<lurl>[^)\\s]+)\\))",
      ...(autolink ? [`(?<auto>${AUTO_URL})`] : []),
      `(?<bold>${BOLD}|__${body("_")}__)`,
      `(?<strike>${STRIKE})`,
      String.raw`(?<it1>(?<![\w*])\*(?=[^*\s])${body("*")}\*(?![\w*]))`,
      `(?<it2>${ITALIC})`,
      // Written where the delimiters above can't be used, e.g. italics inside a word.
      String.raw`(?<html><(?<tag>em|strong|s)>(?<hbody>(?:\\[\s\S]|(?!<\/\k<tag>>)[^\\])+)<\/\k<tag>>)`,
    ].join("|"),
  );
const INLINE = inlinePattern(true);
const INLINE_IN_LINK = inlinePattern(false); // a link's text never contains another link

const HTML_STYLE = { em: { italic: true }, strong: { bold: true }, s: { strike: true } } as const;

/** Removes the padding that keeps backticks in the code apart from its delimiters. */
const codeText = (s: string) => (s.length > 2 && s.startsWith(" ") && s.endsWith(" ") && s.trim() ? s.slice(1, -1) : s);

export function parseInline(text: string, base: Omit<Run, "text"> = {}): Run[] {
  const out: Run[] = [];
  const pattern = base.link ? INLINE_IN_LINK : INLINE;
  const baseKey = JSON.stringify({ ...base, text: "" });
  /** Adds plain text, merging it with the previous run when the style is the same. */
  const plain = (s: string) => {
    const prev = out[out.length - 1];
    if (prev && JSON.stringify({ ...prev, text: "" }) === baseKey) prev.text += s;
    else out.push({ ...base, text: s });
  };
  let rest = text;
  while (rest) {
    const m = pattern.exec(rest);
    if (!m || !m.groups) {
      plain(rest);
      break;
    }
    if (m.index > 0) plain(rest.slice(0, m.index));
    const g = m.groups;
    const tok = m[0];
    if (g.esc) plain(tok[1]); // backslash escape: the character is literal text
    else if (g.br) plain("\n");
    else if (g.code) out.push({ ...base, code: true, text: codeText(g.cbody) });
    else if (g.img) out.push({ ...base, text: g.ialt || "image", image: g.isrc });
    else if (g.link) out.push(...parseInline(g.ltext, { ...base, link: g.lurl }));
    else if (g.auto) out.push({ ...base, text: g.auto, link: g.auto });
    else if (g.bold) out.push(...parseInline(tok.slice(2, -2), { ...base, bold: true }));
    else if (g.strike) out.push(...parseInline(tok.slice(2, -2), { ...base, strike: true }));
    else if (g.html) out.push(...parseInline(g.hbody, { ...base, ...HTML_STYLE[g.tag as keyof typeof HTML_STYLE] }));
    else out.push(...parseInline(tok.slice(1, -1), { ...base, italic: true }));
    rest = rest.slice(m.index + tok.length);
  }
  return out;
}

// ---- blocks --------------------------------------------------------------

/** Deepest list level (0-based). Word supports nine levels. */
export const MAX_INDENT = 8;

const columns = (line: string) => /^[ \t]*/.exec(line)![0].replace(/\t/g, "  ").length;
const indentOf = (line: string) => Math.min(MAX_INDENT, Math.floor(columns(line) / 2));

/** Removes up to `n` columns of leading whitespace. */
function dedent(line: string, n: number): string {
  let i = 0;
  for (let col = 0; i < line.length && col < n; i++) {
    if (line[i] === " ") col++;
    else if (line[i] === "\t") col += 2;
    else break;
  }
  return line.slice(i);
}

export const TABLE_SEP = /^[ \t]*\|?[ \t]*:?-{3,}:?[ \t]*(\|[ \t]*:?-{3,}:?[ \t]*)*\|?[ \t]*$/;
const HR = /^ {0,3}([-*_])([ \t]*\1){2,}[ \t]*$/;
const IMAGE_LINE = /^[ \t]*!\[([^\]\n]*)\]\(([^)\s]+)(?:[ \t]+"[^"]*")?\)[ \t]*$/;
const FENCE = /^[ \t]*(`{3,})([^`]*)$/;
const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
const TASK = /^[ \t]*[-*+][ \t]+\[([ xX])\](?!\()[ \t]?(.*)$/;
const BULLET = /^[ \t]*(?:[-*+][ \t]+(.*)|-)$/;
const NUMBERED = /^[ \t]*(\d{1,9})(?:[.)][ \t]+(.*)|\.)$/;
const QUOTE = /^[ \t]*> ?(.*)$/;

const isItem = (line: string) => !HR.test(line) && (BULLET.test(line) || NUMBERED.test(line));
const startsTable = (line: string, next: string | undefined) => line.includes("|") && next !== undefined && TABLE_SEP.test(next);
const startsBlock = (line: string, next: string | undefined) =>
  FENCE.test(line) || HR.test(line) || HEADING.test(line) || isItem(line) || QUOTE.test(line) || IMAGE_LINE.test(line) || startsTable(line, next);

/**
 * Splits a table row into cells on pipes that are neither escaped (`\|`)
 * nor inside an inline code span (`` `a | b` ``).
 */
export function splitRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
  const cells: string[] = [];
  let cur = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "\\" && s[i + 1] === "|") {
      cur += "|"; // GFM: an escaped pipe is a literal pipe, even inside code
      i++;
    } else if (ch === "\\" && i + 1 < s.length) {
      cur += ch + s[++i]; // any other escape (an escaped backtick doesn't open code)
    } else if (ch === "`") {
      const tick = /^`+/.exec(s.slice(i))![0];
      const close = new RegExp("(?<!`)" + tick + "(?!`)").exec(s.slice(i + tick.length));
      const span = close ? s.slice(i, i + tick.length + close.index + tick.length) : tick;
      cur += span.replace(/\\\|/g, "|");
      i += span.length - 1;
    } else if (ch === "|") {
      cells.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

export function parseBlocks(text: string): Block[] {
  // Windows (CRLF) and old Mac (CR) line endings would otherwise defeat every line pattern.
  return parseLines(text.replace(/\r\n?/g, "\n").split("\n"), 0, { listId: 0 });
}

/** `offset` is the position of `source[0]` in the whole note (checklist items report their line). */
function parseLines(source: string[], offset: number, ids: { listId: number }): Block[] {
  const lines = [...source];
  const blocks: Block[] = [];
  let lastNumbered: boolean = false;
  /** Level of the list item that following indented lines belong to; -1 = not in a list. */
  let open = -1;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];

    if (!raw.trim()) {
      // Blank lines between the blocks of one list item are only separators.
      let n = i + 1;
      while (n < lines.length && !lines[n].trim()) n++;
      const insideItem = open >= 0 && n < lines.length && columns(lines[n]) >= 2 && !isItem(lines[n]);
      if (!insideItem && blocks.length && blocks[blocks.length - 1].type !== "blank") blocks.push({ type: "blank" });
      continue; // blank lines don't end a (loose) numbered list either
    }

    const item = isItem(raw);
    const depth = item || open < 0 ? 0 : Math.min(Math.floor(columns(raw) / 2), open + 1);
    if (!item && !depth) open = -1;
    const inList = depth ? { depth } : {};
    /** Line `n` without the indentation of the list item it belongs to. */
    const at = (n: number): string | undefined => (n < lines.length ? dedent(lines[n], depth * 2) : undefined);
    const line = dedent(raw, depth * 2);

    /** A text block's content: a line ending in two spaces continues on the next line. */
    const textFrom = (first: string): Run[] => {
      const parts = [first];
      while (/ {2}$/.test(parts[parts.length - 1]) && lines[i + 1]?.trim()) {
        const next = lines[i + 1].trimStart();
        if (startsBlock(next, lines[i + 2]?.trimStart())) break;
        parts.push(next);
        i++;
      }
      return parseInline(parts.map((p) => p.replace(/^[ \t]+|[ \t]+$/g, "")).join("\n"));
    };

    let m: RegExpExecArray | null;
    let isNumbered: boolean = depth > 0 && lastNumbered; // a block inside an item doesn't end its list

    if ((m = FENCE.exec(line))) {
      const close = new RegExp("^[ \\t]*`{" + m[1].length + ",}[ \\t]*$");
      const lang = m[2].trim().split(/\s/)[0];
      const code: string[] = [];
      let j = i + 1;
      while (j < lines.length && !close.test(at(j)!)) code.push(at(j++)!);
      blocks.push({ type: "code", lines: code, ...(lang ? { lang } : {}), ...inList });
      i = j;
    } else if (startsTable(line, at(i + 1))) {
      const header = splitRow(line);
      const align: Align[] = splitRow(at(i + 1)!).map((c) =>
        c.startsWith(":") && c.endsWith(":") ? "center" : c.endsWith(":") ? "right" : "left",
      );
      const rows: Run[][][] = [];
      let j = i + 2;
      while (j < lines.length && lines[j].includes("|") && columns(lines[j]) >= depth * 2) {
        const cells = splitRow(lines[j]);
        rows.push(header.map((_, k) => parseInline(cells[k] ?? "")));
        j++;
      }
      blocks.push({ type: "table", align: header.map((_, k) => align[k] ?? "left"), header: header.map((c) => parseInline(c)), rows, ...inList });
      i = j - 1;
    } else if ((m = IMAGE_LINE.exec(line))) {
      blocks.push({ type: "image", alt: m[1], src: m[2], ...inList });
    } else if (HR.test(line)) {
      blocks.push({ type: "hr", ...inList });
    } else if ((m = HEADING.exec(line))) {
      blocks.push({ type: "heading", level: Math.min(3, m[1].length) as 1 | 2 | 3, runs: parseInline(m[2]), ...inList });
    } else if (item) {
      const indent = indentOf(raw);
      const noteLine = offset + i;
      const task = TASK.exec(raw);
      const numbered = NUMBERED.exec(raw);
      const content = (task ? task[2] : numbered ? numbered[2] : BULLET.exec(raw)![1]) ?? "";
      // "- > text": the quote is the item's first block, so it is parsed as the item's next line.
      const quoteFirst = QUOTE.test(content);
      const runs = quoteFirst ? [] : textFrom(content);
      if (task) blocks.push({ type: "task", indent, done: task[1] !== " ", line: noteLine, runs });
      else if (numbered) {
        if (!lastNumbered) ids.listId++;
        isNumbered = true;
        blocks.push({ type: "numbered", indent, number: Number(numbered[1]), listId: ids.listId, runs });
      } else blocks.push({ type: "bullet", indent, runs });
      open = indent;
      if (quoteFirst) lines[i--] = " ".repeat((indent + 1) * 2) + content;
    } else if (QUOTE.test(line)) {
      const inner: string[] = [];
      let j = i;
      while (j < lines.length && columns(lines[j]) >= depth * 2 && (m = QUOTE.exec(at(j)!))) {
        inner.push(m[1]);
        j++;
      }
      // Inside a quote, a bare ">" only separates blocks (it's kept between two lists so they don't merge).
      const quoted = parseLines(inner, offset + i, ids).filter(
        (b, n, all) => b.type !== "blank" || (n > 0 && isListBlock(all[n - 1]) && isListBlock(all[n + 1])),
      );
      if (quoted.length) blocks.push({ type: "quote", blocks: quoted, ...inList });
      i = j - 1;
    } else {
      blocks.push({ type: "paragraph", runs: textFrom(line), ...inList });
    }
    lastNumbered = isNumbered;
  }
  while (blocks.length && blocks[blocks.length - 1].type === "blank") blocks.pop();
  return blocks;
}

/** Every image source used by these blocks (block images and inline images). */
export function collectImageSources(blocks: Block[]): string[] {
  const out = new Set<string>();
  const fromRuns = (runs: Run[]) => runs.forEach((r) => r.image && out.add(r.image));
  for (const b of blocks) {
    if (b.type === "image") out.add(b.src);
    else if (b.type === "quote") collectImageSources(b.blocks).forEach((s) => out.add(s));
    else if (b.type === "table") [...b.header, ...b.rows.flat()].forEach(fromRuns);
    else if ("runs" in b) fromRuns(b.runs);
  }
  return [...out];
}

/** The runs after the first line break, or none if there is only one line. */
function afterFirstLine(runs: Run[]): Run[] {
  const i = runs.findIndex((r) => r.text.includes("\n"));
  if (i < 0) return [];
  const tail = runs[i].text.slice(runs[i].text.indexOf("\n") + 1);
  return [...(tail ? [{ ...runs[i], text: tail }] : []), ...runs.slice(i + 1)];
}

export function toExportNote(note: Note): ExportNote {
  const name = noteName(note);
  let blocks = parseBlocks(note.content);
  // If the name was derived from the first line, don't print that line twice.
  const first = blocks[0];
  if (!note.title.trim() && first && (first.type === "heading" || first.type === "paragraph")) {
    const runs = afterFirstLine(first.runs);
    blocks = runs.length ? [{ ...first, runs }, ...blocks.slice(1)] : blocks.slice(1);
    if (blocks[0]?.type === "blank") blocks = blocks.slice(1);
  }
  return {
    title: name,
    created: formatFullDate(note.createdAt),
    edited: note.updatedAt !== note.createdAt ? formatFullDate(note.updatedAt) : null,
    pinned: note.isPinned,
    tags: note.tags.map((t) => ({ name: t.name, color: t.color })),
    blocks,
  };
}

/** File name suggestion: the note's name for one note, otherwise a dated collection name. */
export function suggestFileName(notes: Note[]): string {
  const base = notes.length === 1 ? noteName(notes[0]) : `Jotr notes ${new Date().toISOString().slice(0, 10)}`;
  return base.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "").replace(/\s+/g, " ").trim().slice(0, 80) || "Jotr notes";
}
