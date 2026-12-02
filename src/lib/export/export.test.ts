// @vitest-environment node
import { inflateRawSync } from "node:zlib";
import { expect, it } from "vitest";
import { buildDocx } from "./docx";
import { toExportNote } from "./model";
import { buildPdf } from "./pdf";

/** Every kind of block, including the nested ones. */
const content = [
  "First line  \nsecond **line  \nthird**",
  "- [ ] one  \n  two\n\n  para in item\n\n  > quote in item\n- > quoted item\n- [x] done",
  "> # Heading\n> - a\n>   1. b\n>\n> ```js\n> x\n>\n> y\n> ```\n>\n> > inner\n>\n> | t |\n> | --- |\n> | u<br>v |\n>\n> ---",
  Array.from({ length: 9 }, (_, i) => `${"  ".repeat(i)}- level${i}`).join("\n"),
  "1. n\n\n   ![pic](qnimg://missing.png)\n2. m",
].join("\n\n");

const note = toExportNote({
  id: "n",
  title: "Export",
  content,
  isPinned: false,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  deletedAt: null,
  tags: [],
});

/** Reads one file from a .docx (a zip archive) using its central directory. */
function unzip(zip: Buffer, name: string): string {
  const end = zip.lastIndexOf(Buffer.from("PK\u0005\u0006"));
  let at = zip.readUInt32LE(end + 16);
  for (let i = zip.readUInt16LE(end + 10); i > 0; i--) {
    const [size, nameLen, extraLen, commentLen, start] = [
      zip.readUInt32LE(at + 20),
      zip.readUInt16LE(at + 28),
      zip.readUInt16LE(at + 30),
      zip.readUInt16LE(at + 32),
      zip.readUInt32LE(at + 42),
    ];
    if (zip.toString("utf8", at + 46, at + 46 + nameLen) === name) {
      const data = start + 30 + zip.readUInt16LE(start + 26) + zip.readUInt16LE(start + 28);
      const bytes = zip.subarray(data, data + size);
      return (zip.readUInt16LE(at + 10) ? inflateRawSync(bytes) : bytes).toString("utf8");
    }
    at += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error(`${name} is missing`);
}

it("exports nested content to Word", async () => {
  const xml = unzip(Buffer.from(await buildDocx([note])), "word/document.xml");
  for (const text of ["First line", "second ", "third", "two", "para in item", "quote in item", "quoted item", "Heading", "inner", "level8", "v"]) {
    expect(xml).toContain(`>${text}</w:t>`);
  }
  expect(xml.match(/<w:br\/>/g)!.length).toBe(4); // three line breaks in the text, one in the table
  expect(xml).not.toMatch(/&lt;br|\*\*|\\n/);
});

it("exports nested content to PDF", async () => {
  const pdf = await buildPdf([note]);
  expect(Buffer.from(pdf.subarray(0, 5)).toString()).toBe("%PDF-");
  expect(pdf.length).toBeGreaterThan(5000);
}, 30_000);
