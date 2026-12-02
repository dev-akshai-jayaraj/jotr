import pdfMake from "pdfmake/build/pdfmake";
import vfs from "pdfmake/build/vfs_fonts";
import type { Column, Content, ContentText, TDocumentDefinitions } from "pdfmake/interfaces";
import { isSafeLink } from "../images";
import { registerFonts, splitByScript, type FontFiles, type FontPlan } from "./fonts";
import { fit, type ImageMap } from "./images";
import { isListBlock, nesting, type Block, type ExportNote, type Run } from "./model";

pdfMake.addVirtualFileSystem(vfs);

const PLUM = "#3D263C";
const MUTED = "#74545F";
const RULE = "#E3CCBC";
const ACCENT = "#9A30A6";
const CODE_BG = "#F3E6DA";
const PAGE_W = 515; // A4 width minus margins, in points
const PX_TO_PT = 0.75;

let plan: FontPlan = { base: "Roboto" };

/** Plain text split into pieces that each use a font able to draw them. */
function txt(text: string, style: Omit<ContentText, "text"> = {}): ContentText[] {
  return splitByScript(text, plan).map((p) => ({ ...style, text: p.text, ...(p.font ? { font: p.font } : {}) }));
}

function runs(list: Run[]): ContentText[] {
  return list.flatMap((r) => {
    if (r.image) return txt(`[image${r.text && r.text !== "image" ? `: ${r.text}` : ""}]`, { italics: true, color: MUTED });
    const link = r.link && isSafeLink(r.link) ? r.link : undefined;
    const style: Omit<ContentText, "text"> = {
      bold: r.bold,
      italics: r.italic,
      decoration: r.strike ? "lineThrough" : link ? "underline" : undefined,
      color: r.strike ? MUTED : link ? ACCENT : undefined,
      background: r.code ? CODE_BG : undefined,
      fontSize: r.code ? 9.5 : undefined,
      link,
    };
    if (r.code && plan.mono) return [{ ...style, text: r.text, font: plan.mono }];
    return txt(r.text, style);
  });
}

let images: ImageMap = new Map();

const INDENT = 16;

function checkbox(done: boolean): Column {
  const box = { type: "rect" as const, x: 0, y: 2.5, w: 8, h: 8, r: 1.5, lineWidth: 0.8, lineColor: done ? ACCENT : MUTED };
  return {
    width: 14,
    stack: [
      {
        canvas: done
          ? [
              { ...box, color: ACCENT },
              { type: "polyline", lineWidth: 1.2, lineColor: "#FFFFFF", points: [{ x: 1.8, y: 6.6 }, { x: 3.6, y: 8.4 }, { x: 6.4, y: 4.6 }] },
            ]
          : [box],
      },
    ],
  };
}

/** `width` is the space available for rules and images, which can't size themselves. */
function block(b: Block, width = PAGE_W): Content {
  const inset = nesting(b) * INDENT;
  // A block inside a list item lines up with the item's text.
  if (!isListBlock(b) && inset) return { stack: [content(b, width - inset)], margin: [inset, 0, 0, 0] };
  return content(b, width);
}

function content(b: Block, width: number): Content {
  switch (b.type) {
    case "heading":
      return { text: runs(b.runs), style: `h${b.level}` };
    case "paragraph":
      return { text: runs(b.runs), style: "body" };
    case "bullet":
      return {
        columns: [{ width: 12, text: "•", color: MUTED }, { width: "*", text: runs(b.runs) }],
        columnGap: 2,
        margin: [b.indent * INDENT, 0, 0, 3],
      };
    case "numbered":
      return {
        columns: [{ width: 18, text: `${b.number}.`, color: MUTED }, { width: "*", text: runs(b.runs) }],
        columnGap: 0,
        margin: [b.indent * INDENT, 0, 0, 3],
      };
    case "task":
      return {
        columns: [
          checkbox(b.done),
          { width: "*", text: runs(b.runs), color: b.done ? MUTED : undefined, decoration: b.done ? "lineThrough" : undefined },
        ],
        columnGap: 2,
        margin: [b.indent * INDENT, 0, 0, 3],
      };
    case "quote":
      return {
        table: { widths: ["*"], body: [[{ stack: b.blocks.map((q) => block(q, width - 24)), italics: true, color: MUTED, margin: [8, 2, 0, 0] }]] },
        layout: {
          hLineWidth: () => 0,
          vLineWidth: (i: number) => (i === 0 ? 2 : 0),
          vLineColor: () => RULE,
        },
        margin: [0, 2, 0, 6],
      };
    case "code":
      return {
        table: { widths: ["*"], body: [[{ text: b.lines.join("\n"), fontSize: 9, font: plan.mono, preserveLeadingSpaces: true, margin: [6, 4, 6, 4] }]] },
        layout: { hLineWidth: () => 0, vLineWidth: () => 0, fillColor: () => CODE_BG },
        margin: [0, 2, 0, 8],
      };
    case "image": {
      const img = images.get(b.src);
      if (!img) return { text: txt(`[Image${b.alt ? `: ${b.alt}` : ""} — not available]`), italics: true, color: MUTED, margin: [0, 2, 0, 6] };
      const size = fit(img.width * PX_TO_PT, img.height * PX_TO_PT, width, 560);
      return { image: img.dataUrl, width: size.width, height: size.height, margin: [0, 4, 0, 8] };
    }
    case "table": {
      const cell = (r: Run[], c: number, header: boolean) => ({
        text: runs(r),
        bold: header,
        alignment: b.align[c],
        fillColor: header ? CODE_BG : undefined,
      });
      return {
        table: {
          headerRows: 1,
          widths: b.header.map(() => "*"),
          body: [b.header.map((c, i) => cell(c, i, true)), ...b.rows.map((row) => row.map((c, i) => cell(c, i, false)))],
        },
        layout: {
          hLineWidth: () => 0.6,
          vLineWidth: () => 0.6,
          hLineColor: () => RULE,
          vLineColor: () => RULE,
          paddingLeft: () => 6,
          paddingRight: () => 6,
          paddingTop: () => 4,
          paddingBottom: () => 4,
        },
        margin: [0, 4, 0, 10],
      };
    }
    case "hr":
      return { canvas: [{ type: "line", x1: 0, y1: 0, x2: width, y2: 0, lineWidth: 0.75, lineColor: RULE }], margin: [0, 8, 0, 10] };
    case "blank":
      // A small fixed gap; headings, lists and tables already carry their own spacing.
      return { text: " ", fontSize: 4, lineHeight: 1 };
  }
}

function noteContent(n: ExportNote, titleStyle: "title" | "noteTitle"): Content[] {
  const meta = `Created ${n.created}${n.edited ? `   ·   Edited ${n.edited}` : ""}${n.pinned ? "   ·   Pinned" : ""}`;
  const out: Content[] = [{ text: txt(n.title), style: titleStyle }, { text: txt(meta), style: "meta" }];
  if (n.tags.length) {
    out.push({
      text: n.tags.flatMap((t, i) => [
        ...(i ? [{ text: "    " }] : []),
        { text: "● ", color: t.color },
        ...txt(t.name, { color: PLUM, bold: true }),
      ]),
      fontSize: 9,
      margin: [0, 0, 0, 4],
    });
  }
  out.push({ canvas: [{ type: "line", x1: 0, y1: 0, x2: 515, y2: 0, lineWidth: 0.75, lineColor: RULE }], margin: [0, 6, 0, 12] });
  out.push(...n.blocks.map((b) => block(b)));
  return out;
}

export async function buildPdf(notes: ExportNote[], loaded: ImageMap = new Map(), fonts: FontFiles = {}): Promise<Uint8Array> {
  images = loaded;
  plan = registerFonts(pdfMake, fonts);
  const content: Content[] = [];
  if (notes.length > 1) {
    content.push(
      { text: "Jotr notes", style: "title" },
      { text: `${notes.length} notes · exported ${new Date().toLocaleDateString(undefined, { dateStyle: "long" })}`, style: "meta", margin: [0, 0, 0, 18] },
    );
  }
  notes.forEach((n, i) => {
    const part = noteContent(n, notes.length > 1 ? "noteTitle" : "title");
    if (notes.length > 1 && i > 0) (part[0] as ContentText).margin = [0, 26, 0, 2];
    content.push({ stack: part, unbreakable: false });
  });

  const doc: TDocumentDefinitions = {
    pageSize: "A4",
    pageMargins: [40, 48, 40, 56],
    info: { title: notes.length === 1 ? notes[0].title : "Jotr notes", creator: "Jotr" },
    defaultStyle: { font: plan.base, fontSize: 10.5, lineHeight: 1.3, color: PLUM },
    styles: {
      title: { fontSize: 22, bold: true, margin: [0, 0, 0, 4] },
      noteTitle: { fontSize: 16, bold: true, margin: [0, 0, 0, 2] },
      meta: { fontSize: 8.5, color: MUTED, margin: [0, 0, 0, 6] },
      h1: { fontSize: 15, bold: true, margin: [0, 8, 0, 4] },
      h2: { fontSize: 13, bold: true, margin: [0, 6, 0, 3] },
      h3: { fontSize: 11.5, bold: true, margin: [0, 4, 0, 2] },
      body: { margin: [0, 0, 0, 4] },
    },
    content,
    footer: (page: number, pages: number) => ({
      columns: [
        { text: "Jotr", color: MUTED, fontSize: 8 },
        { text: `${page} / ${pages}`, alignment: "right", color: MUTED, fontSize: 8 },
      ],
      margin: [40, 20, 40, 0],
    }),
  };

  const buffer = await pdfMake.createPdf(doc).getBuffer();
  return new Uint8Array(buffer);
}
