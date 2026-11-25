/**
 * PDF fonts. pdfmake's built-in Roboto only covers Latin text, so when available
 * we embed Windows fonts: Segoe UI (body), Nirmala UI (Indic scripts),
 * Segoe UI Symbol (symbols / emoji) and Consolas (code).
 * Text runs are split by script so each piece uses a font that has its glyphs.
 */

/** file name → bytes */
export type FontFiles = Record<string, Uint8Array>;

export const FONT_FILES = [
  "segoeui.ttf",
  "segoeuib.ttf",
  "segoeuii.ttf",
  "segoeuiz.ttf",
  "seguisym.ttf",
  "Nirmala.ttc",
  "consola.ttf",
  "consolab.ttf",
] as const;

export interface FontPlan {
  base: string;
  indic?: string;
  symbol?: string;
  mono?: string;
}

type FontDef = Record<"normal" | "bold" | "italics" | "bolditalics", string | [string, string]>;

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Registers whatever fonts were found with pdfmake and returns which family to use for what. */
export function registerFonts(
  // pdfmake's typings don't model [file, postscriptName] font-collection entries, so accept its fonts loosely.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  pdfMake: { addVirtualFileSystem(vfs: Record<string, string>): void; addFonts(fonts: any): void },
  files: FontFiles,
): FontPlan {
  const has = (n: string) => !!files[n];
  const vfs: Record<string, string> = {};
  for (const [name, bytes] of Object.entries(files)) vfs[name] = toBase64(bytes);
  pdfMake.addVirtualFileSystem(vfs);

  const fonts: Record<string, FontDef> = {};
  const plan: FontPlan = { base: "Roboto" };
  if (["segoeui.ttf", "segoeuib.ttf", "segoeuii.ttf", "segoeuiz.ttf"].every(has)) {
    fonts.SegoeUI = { normal: "segoeui.ttf", bold: "segoeuib.ttf", italics: "segoeuii.ttf", bolditalics: "segoeuiz.ttf" };
    plan.base = "SegoeUI";
  }
  if (has("Nirmala.ttc")) {
    const reg: [string, string] = ["Nirmala.ttc", "NirmalaUI"];
    const bold: [string, string] = ["Nirmala.ttc", "NirmalaUI-Bold"];
    fonts.Nirmala = { normal: reg, bold, italics: reg, bolditalics: bold };
    plan.indic = "Nirmala";
  }
  if (has("seguisym.ttf")) {
    fonts.SegoeSymbol = { normal: "seguisym.ttf", bold: "seguisym.ttf", italics: "seguisym.ttf", bolditalics: "seguisym.ttf" };
    plan.symbol = "SegoeSymbol";
  }
  if (has("consola.ttf")) {
    const b = has("consolab.ttf") ? "consolab.ttf" : "consola.ttf";
    fonts.Consolas = { normal: "consola.ttf", bold: b, italics: "consola.ttf", bolditalics: b };
    plan.mono = "Consolas";
  }
  pdfMake.addFonts(fonts);
  return plan;
}

const INDIC = /[ऀ-෿᳐-᳿꣠-ꣿ]/;
const SYMBOL = /[←-⇿⌀-⏿①-➿⤀-⯿]|\p{Extended_Pictographic}/u;
const NEUTRAL = /[\s\d.,;:!?'"()[\]{}\-–—/\\]/;

/** Splits text into pieces, each tagged with the font family that can draw it (undefined = base font). */
export function splitByScript(text: string, plan: FontPlan): { text: string; font?: string }[] {
  const out: { text: string; font?: string }[] = [];
  let cur: string | undefined;
  let buf = "";
  for (const ch of Array.from(text)) {
    let font: string | undefined = cur;
    if (!NEUTRAL.test(ch)) {
      font = INDIC.test(ch) && plan.indic ? plan.indic : SYMBOL.test(ch) && plan.symbol ? plan.symbol : undefined;
    }
    if (font !== cur && buf) {
      out.push({ text: buf, font: cur });
      buf = "";
    }
    cur = font;
    buf += ch;
  }
  if (buf) out.push({ text: buf, font: cur });
  return out;
}
