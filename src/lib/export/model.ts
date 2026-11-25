/**
 * Format-neutral document model shared by the on-screen renderer (MarkdownView)
 * and the PDF / Word exporters. Parses the lightweight Markdown the editor writes:
 * headings, lists, checklists, quotes, code, tables, images, links and inline styles.
 */
import { formatFullDate } from "../format";
import { noteName } from "../markdown";
import type { Note } from "../../types";

export interface Run {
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

export type Block =
  | { type: "heading"; level: 1 | 2 | 3; runs: Run[] }
  | { type: "paragraph"; runs: Run[] }
  | { type: "bullet"; indent: number; runs: Run[] }
  | { type: "numbered"; indent: number; number: number; listId: number; runs: Run[] }
  | { type: "task"; indent: number; done: boolean; line: number; runs: Run[] }
  | { type: "quote"; runs: Run[] }
  | { type: "code"; lines: string[] }
  | { type: "image"; src: string; alt: string }
  | { type: "table"; align: Align[]; header: Run[][]; rows: Run[][][] }
  | { type: "hr" }
  | { type: "blank" };

export interface ExportNote {
  title: string;
  created: string;
  edited: string | null;
  pinned: boolean;
  tags: { name: string; color: string }[];
  blocks: Block[];
}

const INLINE = new RegExp(
  [
    String.raw`(?<esc>\\[\\` + "`" + String.raw`*_{}\[\]()#+\-.!|~<>])`,
    "(?<code>`[^`\\n]+`)",
    "(?<img>!\\[(?<ialt>[^\\]\\n]*)\\]\\((?<isrc>[^)\\s]+)\\))",
    "(?<link>\\[(?<ltext>[^\\]\\n]+)\\]\\((?<lurl>[^)\\s]+)\\))",
    "(?<auto>\\b(?:https?:\\/\\/|mailto:)[^\\s<>()]*[^\\s<>().,;:!?'\"*_~])",
    "(?<bold>\\*\\*[^*\\n]+?\\*\\*|__[^_\\n]+?__)",
    "(?<strike>~~[^~\\n]+?~~)",
    "(?<it1>(?<![\\w*])\\*[^*\\s][^*\\n]*?\\*(?![\\w*]))",
    "(?<it2>(?<![\\w])_[^_\\s][^_\\n]*?_(?![\\w]))",
  ].join("|"),
);

export function parseInline(text: string, base: Omit<Run, "text"> = {}): Run[] {
  const out: Run[] = [];
  let rest = text;
  while (rest) {
    const m = INLINE.exec(rest);
    if (!m || !m.groups) {
      out.push({ ...base, text: rest });
      break;
    }
    if (m.index > 0) out.push({ ...base, text: rest.slice(0, m.index) });
    const g = m.groups;
    const tok = m[0];
    if (g.esc) {
      // Backslash escape: the character is literal text. Merge with the previous plain run.
      const prev = out[out.length - 1];
      const same = prev && !prev.code && !prev.image && JSON.stringify({ ...prev, text: "" }) === JSON.stringify({ ...base, text: "" });
      if (same) prev.text += tok[1];
      else out.push({ ...base, text: tok[1] });
    } else if (g.code) out.push({ ...base, code: true, text: tok.slice(1, -1) });
    else if (g.img) out.push({ ...base, text: g.ialt || "image", image: g.isrc });
    else if (g.link) out.push(...parseInline(g.ltext, { ...base, link: g.lurl }));
    else if (g.auto) out.push({ ...base, text: g.auto, link: g.auto });
    else if (g.bold) out.push(...parseInline(tok.slice(2, -2), { ...base, bold: true }));
    else if (g.strike) out.push(...parseInline(tok.slice(2, -2), { ...base, strike: true }));
    else out.push(...parseInline(tok.slice(1, -1), { ...base, italic: true }));
    rest = rest.slice(m.index + tok.length);
  }
  return out;
}

const indentOf = (ws: string) => Math.min(4, Math.floor(ws.replace(/\t/g, "  ").length / 2));

const TABLE_SEP = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;
const HR = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const IMAGE_LINE =/^\s*!\[([^\]\n]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)\s*$/;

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
  let inCode = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "\\" && s[i + 1] === "|") {
      cur += "|"; // GFM: an escaped pipe is a literal pipe, even inside code
      i++;
    } else if (ch === "`") {
      inCode = !inCode;
      cur += ch;
    } else if (ch === "|" && !inCode) {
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
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let listId = 0;
  let lastNumbered = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let m: RegExpExecArray | null;
    let isNumbered = false;

    if (line.trimStart().startsWith("```")) {
      const code: string[] = [];
      let j = i + 1;
      while (j < lines.length && !lines[j].trimStart().startsWith("```")) code.push(lines[j++]);
      blocks.push({ type: "code", lines: code });
      i = j;
    } else if (line.includes("|") && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1])) {
      const header = splitRow(line);
      const align: Align[] = splitRow(lines[i + 1]).map((c) =>
        c.startsWith(":") && c.endsWith(":") ? "center" : c.endsWith(":") ? "right" : "left",
      );
      const rows: Run[][][] = [];
      let j = i + 2;
      while (j < lines.length && lines[j].includes("|") && lines[j].trim()) {
        const cells = splitRow(lines[j]);
        rows.push(header.map((_, k) => parseInline(cells[k] ?? "")));
        j++;
      }
      blocks.push({ type: "table", align: header.map((_, k) => align[k] ?? "left"), header: header.map((c) => parseInline(c)), rows });
      i = j - 1;
    } else if ((m = IMAGE_LINE.exec(line))) {
      blocks.push({ type: "image", alt: m[1], src: m[2] });
    } else if (HR.test(line)) {
      blocks.push({ type: "hr" });
    } else if ((m = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line))) {
      blocks.push({ type: "heading", level: Math.min(3, m[1].length) as 1 | 2 | 3, runs: parseInline(m[2]) });
    } else if ((m = /^(\s*)[-*+]\s+\[([ xX])\]\s?(.*)$/.exec(line))) {
      blocks.push({ type: "task", indent: indentOf(m[1]), done: m[2] !== " ", line: i, runs: parseInline(m[3]) });
    } else if ((m = /^(\s*)[-*+]\s+(.*)$/.exec(line))) {
      blocks.push({ type: "bullet", indent: indentOf(m[1]), runs: parseInline(m[2]) });
    } else if ((m = /^(\s*)(\d+)[.)]\s+(.*)$/.exec(line))) {
      if (!lastNumbered) listId++;
      isNumbered = true;
      blocks.push({ type: "numbered", indent: indentOf(m[1]), number: Number(m[2]), listId, runs: parseInline(m[3]) });
    } else if ((m = /^\s*> ?(.*)$/.exec(line))) {
      // A bare ">" only separates paragraphs inside a quote.
      if (m[1].trim()) blocks.push({ type: "quote", runs: parseInline(m[1]) });
    } else if (!line.trim()) {
      if (blocks.length && blocks[blocks.length - 1].type !== "blank") blocks.push({ type: "blank" });
      isNumbered = lastNumbered; // blank lines inside a (loose) numbered list don't end it
    } else {
      blocks.push({ type: "paragraph", runs: parseInline(line) });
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
    else if (b.type === "table") [...b.header, ...b.rows.flat()].forEach(fromRuns);
    else if ("runs" in b) fromRuns(b.runs);
  }
  return [...out];
}

export function toExportNote(note: Note): ExportNote {
  const name = noteName(note);
  let blocks = parseBlocks(note.content);
  // If the name was derived from the first line, don't print that line twice.
  if (!note.title.trim() && blocks.length && (blocks[0].type === "heading" || blocks[0].type === "paragraph")) {
    blocks = blocks.slice(1);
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
