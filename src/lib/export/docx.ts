import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  HeadingLevel,
  LevelFormat,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  ExternalHyperlink,
  ImageRun,
  type IParagraphOptions,
  type ParagraphChild,
} from "docx";
import { isSafeLink } from "../images";
import { fit, type ImageMap } from "./images";
import { MAX_INDENT, nesting, type Align, type Block, type ExportNote, type Run } from "./model";

const PLUM = "3D263C";
const MUTED = "74545F";
const RULE = "E3CCBC";
const ACCENT = "9A30A6";
const CODE_BG = "F3E6DA";
const MONO = "Consolas";
const MAX_IMG_W = 600; // px; fits the page width at 2 cm margins

let images: ImageMap = new Map();

function runs(list: Run[], extra: { color?: string; strike?: boolean; italics?: boolean } = {}): ParagraphChild[] {
  return list.flatMap((r): ParagraphChild[] => {
    if (r.image) {
      return [new TextRun({ text: `[image${r.text && r.text !== "image" ? `: ${r.text}` : ""}]`, italics: true, color: MUTED })];
    }
    const link = r.link && isSafeLink(r.link) ? r.link : undefined;
    // One text run per line; the later ones start with a line break.
    const lines = r.text.split("\n").map((text, i) => new TextRun({
      text,
      break: i ? 1 : undefined,
      bold: r.bold,
      italics: r.italic || extra.italics,
      strike: r.strike || extra.strike,
      color: r.strike ? MUTED : link ? ACCENT : extra.color,
      underline: link ? {} : undefined,
      font: r.code ? MONO : undefined,
      size: r.code ? 19 : undefined,
      shading: r.code ? { type: ShadingType.CLEAR, color: "auto", fill: CODE_BG } : undefined,
    }));
    return link ? [new ExternalHyperlink({ link, children: lines })] : lines;
  });
}

const ALIGN: Record<Align, (typeof AlignmentType)[keyof typeof AlignmentType]> = {
  left: AlignmentType.LEFT,
  center: AlignmentType.CENTER,
  right: AlignmentType.RIGHT,
};

const cellBorder = { style: BorderStyle.SINGLE, size: 4, color: RULE };

function table(b: Extract<Block, { type: "table" }>, left: number): Table {
  const row = (cells: Run[][], header: boolean) =>
    new TableRow({
      tableHeader: header,
      children: cells.map(
        (cell, c) =>
          new TableCell({
            shading: header ? { type: ShadingType.CLEAR, color: "auto", fill: CODE_BG } : undefined,
            margins: { top: 60, bottom: 60, left: 110, right: 110 },
            children: [
              new Paragraph({
                alignment: ALIGN[b.align[c]],
                spacing: { after: 0 },
                children: header ? runs(cell.map((r) => ({ ...r, bold: true }))) : runs(cell),
              }),
            ],
          }),
      ),
    });
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    indent: left ? { size: left, type: WidthType.DXA } : undefined,
    borders: {
      top: cellBorder,
      bottom: cellBorder,
      left: cellBorder,
      right: cellBorder,
      insideHorizontal: cellBorder,
      insideVertical: cellBorder,
    },
    rows: [row(b.header, true), ...b.rows.map((r) => row(r, false))],
  });
}

const indent = (level: number, hanging = 360) => ({ left: 720 + level * 360, hanging });

const LEVEL = 360;
const quoteBorder = { left: { style: BorderStyle.SINGLE, size: 18, color: RULE, space: 10 } };

/** `outer`: left offset from enclosing quotes; `quoted`: draw the quote bar and use its text style. */
function block(b: Block, outer = 0, quoted = false): (Paragraph | Table)[] {
  const text = quoted ? { color: MUTED, italics: true } : {};
  // A block inside a list item lines up with the item's text.
  const left = outer + (nesting(b) ? LEVEL + nesting(b) * LEVEL : 0);
  const place = { indent: left ? { left } : undefined, border: quoted ? quoteBorder : undefined };
  // List items inside a quote are shifted along with it.
  const listPlace = (level: number) => (outer ? { indent: { left: outer + 720 + level * LEVEL, hanging: 360 }, border: quoteBorder } : {});

  switch (b.type) {
    case "heading":
      return [
        new Paragraph({
          ...place,
          heading: b.level === 1 ? HeadingLevel.HEADING_2 : b.level === 2 ? HeadingLevel.HEADING_3 : HeadingLevel.HEADING_4,
          children: runs(b.runs, text),
        }),
      ];
    case "paragraph":
      return [new Paragraph({ ...place, children: runs(b.runs, text) })];
    case "bullet":
      return [new Paragraph({ ...listPlace(b.indent), numbering: { reference: "bullets", level: b.indent }, children: runs(b.runs, text) })];
    case "numbered":
      // `instance` restarts numbering for each separate list in the note.
      return [
        new Paragraph({ ...listPlace(b.indent), numbering: { reference: "numbers", level: b.indent, instance: b.listId }, children: runs(b.runs, text) }),
      ];
    case "task":
      return [
        new Paragraph({
          indent: indent(b.indent),
          ...listPlace(b.indent),
          children: [
            new TextRun({ text: b.done ? "☒" : "☐", font: "Segoe UI Symbol", color: b.done ? ACCENT : MUTED }),
            new TextRun({ text: "\t" }),
            ...runs(b.runs, b.done ? { ...text, color: MUTED, strike: true } : text),
          ],
          tabStops: [{ type: "left", position: outer + 720 + b.indent * 360 }],
        }),
      ];
    case "quote":
      return b.blocks.flatMap((q) => block(q, left + LEVEL, true));
    case "code":
      return b.lines.map(
        (line, i) =>
          new Paragraph({
            ...place,
            shading: { type: ShadingType.CLEAR, color: "auto", fill: CODE_BG },
            spacing: { before: i === 0 ? 80 : 0, after: i === b.lines.length - 1 ? 160 : 0, line: 260 },
            children: [new TextRun({ text: line || " ", font: MONO, size: 19 })],
          }),
      );
    case "image": {
      const img = images.get(b.src);
      if (!img) {
        return [new Paragraph({ ...place, children: [new TextRun({ text: `[Image${b.alt ? `: ${b.alt}` : ""} — not available]`, italics: true, color: MUTED })] })];
      }
      const size = fit(img.width, img.height, MAX_IMG_W, 800);
      return [
        new Paragraph({
          ...place,
          spacing: { before: 80, after: 160 },
          children: [new ImageRun({ type: img.type, data: img.bytes, transformation: size, altText: { name: b.alt || "image", description: b.alt || "image", title: b.alt || "image" } })],
        }),
      ];
    }
    case "table":
      // A spacer paragraph keeps consecutive tables from merging.
      return [table(b, left), new Paragraph({ spacing: { after: 120 }, children: [] })];
    case "hr":
      return [new Paragraph({ ...place, border: { ...place.border, bottom: { style: BorderStyle.SINGLE, size: 6, color: RULE, space: 4 } }, spacing: { after: 160 }, children: [] })];
    case "blank":
      // Small fixed gap (an empty full-size paragraph would double the spacing around headings and lists).
      return [new Paragraph({ spacing: { before: 0, after: 0, line: 160 }, children: [new TextRun({ text: "", size: 8 })] })];
  }
}

function noteParagraphs(n: ExportNote, multi: boolean, first: boolean): (Paragraph | Table)[] {
  const titleOpts: IParagraphOptions = {
    heading: multi ? HeadingLevel.HEADING_1 : HeadingLevel.TITLE,
    pageBreakBefore: false,
    spacing: multi && !first ? { before: 480 } : undefined,
    children: [new TextRun(n.title)],
  };
  const meta = `Created ${n.created}${n.edited ? "   ·   Edited " + n.edited : ""}${n.pinned ? "   ·   Pinned" : ""}`;
  const out: (Paragraph | Table)[] = [
    new Paragraph(titleOpts),
    new Paragraph({ spacing: { after: 80 }, children: [new TextRun({ text: meta, color: MUTED, size: 18 })] }),
  ];
  if (n.tags.length) {
    out.push(
      new Paragraph({
        spacing: { after: 80 },
        children: n.tags.flatMap((t, i) => [
          ...(i ? [new TextRun({ text: "    " })] : []),
          new TextRun({ text: "● ", color: t.color.replace("#", ""), size: 18 }),
          new TextRun({ text: t.name, bold: true, size: 18 }),
        ]),
      }),
    );
  }
  // Rule under the header.
  out.push(new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: RULE, space: 4 } }, spacing: { after: 200 }, children: [] }));
  out.push(...n.blocks.flatMap((b) => block(b)));
  return out;
}

const levels = Array.from({ length: MAX_INDENT + 1 }, (_, i) => i);

const bulletLevels = levels.map((level) => ({
  level,
  format: LevelFormat.BULLET,
  text: ["•", "◦", "▪"][level % 3],
  alignment: AlignmentType.LEFT,
  style: { paragraph: { indent: indent(level) } },
}));

const numberLevels = levels.map((level) => ({
  level,
  format: [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN][level % 3],
  text: `%${level + 1}.`,
  alignment: AlignmentType.LEFT,
  style: { paragraph: { indent: indent(level) } },
}));

export async function buildDocx(notes: ExportNote[], loaded: ImageMap = new Map()): Promise<Uint8Array> {
  images = loaded;
  const multi = notes.length > 1;
  const children: (Paragraph | Table)[] = [];
  if (multi) {
    children.push(
      new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun("Jotr")] }),
      new Paragraph({
        spacing: { after: 360 },
        children: [
          new TextRun({
            text: `${notes.length} notes · exported ${new Date().toLocaleDateString(undefined, { dateStyle: "long" })}`,
            color: MUTED,
            size: 18,
          }),
        ],
      }),
    );
  }
  notes.forEach((n, i) => children.push(...noteParagraphs(n, multi, i === 0)));

  const doc = new Document({
    creator: "Jotr",
    title: multi ? "Jotr notes" : notes[0]?.title,
    styles: {
      default: {
        document: { run: { font: "Calibri", size: 22, color: PLUM }, paragraph: { spacing: { after: 80, line: 288 } } },
        title: { run: { font: "Calibri", size: 44, bold: true, color: PLUM }, paragraph: { spacing: { after: 60 } } },
        heading1: { run: { font: "Calibri", size: 32, bold: true, color: PLUM }, paragraph: { spacing: { before: 240, after: 40 } } },
        heading2: { run: { font: "Calibri", size: 28, bold: true, color: PLUM }, paragraph: { spacing: { before: 200, after: 80 } } },
        heading3: { run: { font: "Calibri", size: 24, bold: true, color: PLUM }, paragraph: { spacing: { before: 160, after: 60 } } },
        heading4: { run: { font: "Calibri", size: 22, bold: true, color: PLUM }, paragraph: { spacing: { before: 120, after: 40 } } },
      },
    },
    numbering: {
      config: [
        { reference: "bullets", levels: bulletLevels },
        { reference: "numbers", levels: numberLevels },
      ],
    },
    sections: [
      {
        properties: { page: { margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [new TextRun({ children: [PageNumber.CURRENT, " / ", PageNumber.TOTAL_PAGES], color: MUTED, size: 16 })],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  return new Uint8Array(await blob.arrayBuffer());
}
