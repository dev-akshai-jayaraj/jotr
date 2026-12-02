import { Extension, type AnyExtension, type Extensions } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";
import { ListItem, TaskItem, TaskList } from "@tiptap/extension-list";
import { TableCell, TableHeader, TableKit } from "@tiptap/extension-table";
import Image from "@tiptap/extension-image";
import StarterKit from "@tiptap/starter-kit";
import { resolveImageSrc } from "../images";

/** Table cells remember their column alignment (Markdown `:---:` / `---:`). */
const alignAttr = {
  align: {
    default: null as string | null,
    parseHTML: (el: HTMLElement) => el.style.textAlign || el.getAttribute("align") || null,
    renderHTML: (attrs: { align?: string | null }) => (attrs.align ? { style: `text-align: ${attrs.align}` } : {}),
  },
};
/** Markdown table cells hold a single line, so lists, quotes and headings can't be saved in them. */
const cellContent = "(paragraph | image)+";
const AlignedCell = TableCell.extend({ content: cellContent, addAttributes() { return { ...this.parent?.(), ...alignAttr }; } });
const AlignedHeader = TableHeader.extend({ content: cellContent, addAttributes() { return { ...this.parent?.(), ...alignAttr }; } });

/** A list item can start with a quote ("- > text"). */
const itemContent = "(paragraph | blockquote) block*";

/** Images keep their `qnimg://` reference in the document but display through the app's image server. */
const NoteImage = Image.extend({
  addNodeView() {
    return ({ node }) => {
      const wrap = document.createElement("span");
      wrap.className = "qn-img";
      const img = document.createElement("img");
      img.alt = node.attrs.alt ?? "";
      img.draggable = false;
      const url = resolveImageSrc(node.attrs.src ?? "");
      const fail = () => {
        wrap.textContent = `🖼 ${node.attrs.alt || "Image unavailable"}`;
        wrap.className = "qn-img qn-img-missing";
      };
      if (url) {
        img.src = url;
        img.onerror = fail;
        wrap.appendChild(img);
      } else fail();
      return { dom: wrap };
    };
  },
}).configure({ inline: false, allowBase64: false });

/**
 * In Markdown a table's first row, and only that row, is the header. Keeps the editor
 * the same after rows are added, deleted or pasted, so nothing changes on reopening.
 */
const TableHeaderRow = Extension.create({
  name: "tableHeaderRow",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        appendTransaction(transactions, _old, state) {
          if (!transactions.some((t) => t.docChanged)) return null;
          const tr = state.tr;
          const { tableHeader, tableCell } = state.schema.nodes;
          state.doc.descendants((table, pos) => {
            if (table.type.name !== "table") return !table.isTextblock;
            table.forEach((row, rowOffset, r) =>
              row.forEach((cell, offset) => {
                const type = r === 0 ? tableHeader : tableCell;
                if (cell.type !== type) tr.setNodeMarkup(pos + 2 + rowOffset + offset, type, cell.attrs);
              }),
            );
            return false;
          });
          return tr.docChanged ? tr : null;
        },
      }),
    ];
  },
});

/** Built-in shortcuts on Ctrl+Alt+letter/digit block AltGr characters; commands.ts has the replacements. */
const NoteKit = StarterKit.extend({
  addExtensions() {
    return (this.parent?.() ?? []).map((ext: AnyExtension) =>
      ["heading", "paragraph", "codeBlock"].includes(ext.name)
        ? ext.extend({
            addKeyboardShortcuts() {
              return Object.fromEntries(Object.entries(this.parent?.() ?? {}).filter(([keys]) => !keys.startsWith("Mod-Alt-")));
            },
          })
        : ext,
    );
  },
});

/** Everything that decides what a note can contain. Must stay in step with serialize.ts. */
export const noteSchemaExtensions = (): Extensions => [
  NoteKit.configure({
    heading: { levels: [1, 2, 3] },
    underline: false, // Markdown has no underline
    listItem: false,
    link: { openOnClick: false, autolink: true, linkOnPaste: true, HTMLAttributes: { rel: null, target: null } },
  }),
  ListItem.extend({ content: itemContent }),
  TaskList,
  TaskItem.extend({ content: itemContent }).configure({ nested: true }),
  TableKit.configure({ table: { resizable: false }, tableCell: false, tableHeader: false }),
  AlignedCell,
  AlignedHeader,
  TableHeaderRow,
  NoteImage,
];
