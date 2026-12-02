/**
 * Small helpers for working with a note's stored Markdown as plain text
 * (names, snippets, checklist toggles). Formatting while editing is handled by RichEditor.
 */

/** List, checklist, numbered, heading and quote markers at the start of a line. */
const ANY_PREFIX = /^(\s*)(?:[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+|#{1,6}\s+|>\s?)/;

/** Flips "- [ ]" / "- [x]" on the given line. */
export function toggleTaskAt(text: string, lineIndex: number): string {
  const lines = text.split("\n");
  if (lineIndex < 0 || lineIndex >= lines.length) return text;
  lines[lineIndex] = lines[lineIndex].replace(/\[([ xX])\]/, (_, c: string) => (c === " " ? "[x]" : "[ ]"));
  return lines.join("\n");
}

/** Plain-text title for a note: its first non-empty line without Markdown markers. */
export function noteTitle(content: string): string {
  const line = content.split(/\r?\n|(?<!\\)<br ?\/?>/).find((l) => l.trim() && !/^\s*([-*_])(\s*\1){2,}\s*$/.test(l) && !/^\s*\|?\s*:?-{3,}/.test(l)) ?? "";
  return stripInline(line.replace(ANY_PREFIX, "")).trim() || "Untitled";
}

/** Display name: the user's name for the note, or its first line. */
export function noteName(note: { title: string; content: string }): string {
  return note.title.trim() || noteTitle(note.content);
}

export function noteSnippet(content: string): string {
  const lines = content.split(/\r?\n/).filter((l) => l.trim() && !/^\s*\|?\s*:?-{3,}/.test(l));
  return lines
    .slice(1, 3)
    .map((l) => stripInline(l.replace(ANY_PREFIX, "")).trim())
    .join(" · ");
}

function stripInline(s: string): string {
  s = s
    .replace(/(?<!\\)<br ?\/?>/g, " ")
    .replace(/(?<!\\)<\/?(?:em|strong|s)>/g, "")
    .replace(/\\([\\`*_{}[\]()#+\-.!|~<>])/g, "$1")
    .replace(/!\[([^\]\n]*)\]\([^)\s]*\)/g, (_, alt: string) => (alt ? `🖼 ${alt}` : "🖼 Image"))
    .replace(/\[([^\]\n]+)\]\([^)\s]*\)/g, "$1")
    .replace(/^\|(.+)\|$/, (_, row: string) => row.split("|").map((c) => c.trim()).filter(Boolean).join(" · "));
  return s.replace(/(\*\*|__|~~|`)/g, "").replace(/(^|\s)[*_]|[*_](\s|$)/g, "$1$2");
}
