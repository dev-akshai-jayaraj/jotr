import { formatFullDate } from "../format";
import { noteName } from "../markdown";
import type { Note } from "../../types";

/** Replaced by the backend with the `<file>_images` folder name once the save location is known. */
export const IMAGES_DIR_TOKEN = "{{QN_IMAGES_DIR}}";

const yaml = (s: string) => JSON.stringify(s); // JSON strings are valid YAML double-quoted scalars

/** Rewrites `qnimg://` references to the exported images folder and collects their file names. */
function relinkImages(text: string, collected: Set<string>): string {
  return text.replace(/(!\[[^\]\n]*\]\()qnimg:\/\/([^)\s]+)\)/g, (_, head: string, name: string) => {
    collected.add(name);
    return `${head}${IMAGES_DIR_TOKEN}/${name})`;
  });
}

/** Pushes headings down so they nest under each note's own heading (outside code fences). */
function demoteHeadings(text: string, by: number): string {
  let fenced = false;
  return text
    .split("\n")
    .map((line) => {
      if (line.trimStart().startsWith("```")) fenced = !fenced;
      if (fenced) return line;
      return line.replace(/^(#{1,6})(\s)/, (_, h: string, sp: string) => "#".repeat(Math.min(6, h.length + by)) + sp);
    })
    .join("\n");
}

function metaLine(n: Note): string {
  const parts = [`Created ${formatFullDate(n.createdAt)}`];
  if (n.updatedAt !== n.createdAt) parts.push(`Edited ${formatFullDate(n.updatedAt)}`);
  if (n.tags.length) parts.push(`Tags: ${n.tags.map((t) => t.name).join(", ")}`);
  if (n.isPinned) parts.push("Pinned");
  return `*${parts.join(" · ")}*`;
}

/**
 * One note: YAML front matter (title, dates, tags) followed by the note as written.
 * Several notes: one document with a `##` section per note.
 */
export function buildMarkdown(notes: Note[]): { text: string; images: string[] } {
  const images = new Set<string>();
  let text: string;

  if (notes.length === 1) {
    const n = notes[0];
    const front = [
      "---",
      `title: ${yaml(noteName(n))}`,
      `created: ${n.createdAt}`,
      `updated: ${n.updatedAt}`,
      ...(n.tags.length ? [`tags: [${n.tags.map((t) => yaml(t.name)).join(", ")}]`] : []),
      ...(n.isPinned ? ["pinned: true"] : []),
      "---",
      "",
    ].join("\n");
    const heading = n.title.trim() ? `# ${n.title.trim()}\n\n` : "";
    text = `${front}\n${heading}${relinkImages(n.content.trim(), images)}\n`;
  } else {
    const header = `# Jotr notes\n\n*${notes.length} notes · exported ${new Date().toLocaleDateString(undefined, { dateStyle: "long" })}*\n`;
    const sections = notes.map((n) => {
      const body = relinkImages(demoteHeadings(n.content.trim(), 2), images);
      return `## ${noteName(n)}\n\n${metaLine(n)}\n\n${body}\n`;
    });
    text = `${header}\n${sections.join("\n---\n\n")}`;
  }
  return { text, images: [...images] };
}
