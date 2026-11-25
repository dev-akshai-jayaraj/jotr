import { invoke } from "@tauri-apps/api/core";
import type { Note } from "../../types";
import { FONT_FILES, type FontFiles } from "./fonts";
import { collectImageSources, suggestFileName, toExportNote } from "./model";

export type ExportKind = "pdf" | "docx" | "md";

/**
 * Builds the document and asks the user where to save it.
 * The heavy PDF/Word libraries are loaded only when an export actually runs.
 * Resolves to the saved path, or null if the user cancelled.
 */
export async function exportNotes(notes: Note[], kind: ExportKind): Promise<string | null> {
  if (!notes.length) throw new Error("There are no notes to export.");
  const fileName = suggestFileName(notes);

  if (kind === "md") {
    const { buildMarkdown } = await import("./md");
    const { text, images } = buildMarkdown(notes);
    return invoke<string | null>("save_markdown", { fileName, text, images });
  }

  const model = notes.map(toExportNote);
  const { loadImages } = await import("./images");
  const images = await loadImages([...new Set(model.flatMap((n) => collectImageSources(n.blocks)))]);
  const bytes =
    kind === "pdf"
      ? await (await import("./pdf")).buildPdf(model, images, await loadPdfFonts())
      : await (await import("./docx")).buildDocx(model, images);
  // Raw binary body; the file name and format travel as headers.
  return invoke<string | null>("save_export", bytes, {
    headers: { "x-qn-file-name": encodeURIComponent(fileName), "x-qn-kind": kind },
  });
}

let fontCache: Promise<FontFiles> | null = null;

/** Windows fonts for PDFs (cached for the session). Missing fonts are skipped; Roboto is the fallback. */
function loadPdfFonts(): Promise<FontFiles> {
  fontCache ??= (async () => {
    const files: FontFiles = {};
    await Promise.all(
      FONT_FILES.map(async (name) => {
        try {
          files[name] = new Uint8Array(await invoke<ArrayBuffer>("read_system_font", { name }));
        } catch {
          /* not installed */
        }
      }),
    );
    return files;
  })();
  return fontCache;
}

export function openExported(path: string, reveal: boolean) {
  return invoke<void>("open_export", { path, reveal });
}
