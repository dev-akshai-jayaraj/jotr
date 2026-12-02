/**
 * Every formatting and table command with its shortcut. The toolbar, the editor's
 * keyboard handling, tooltips and the list in Settings all come from here.
 *
 * Choosing keys: letters and digits must not use Ctrl+Alt, which is AltGr on many
 * keyboards and types characters such as @. Arrow keys and Backspace are safe.
 */
import { Extension, type Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { clearFormatting, cycleHeading, inTable, setHeading, toggleCodeBlock, toggleList, toggleQuote } from "./blocks";

/** Parts of the window that some commands open. */
export interface EditorUi {
  openLink: () => void;
  pickImage: () => void;
}

export interface EditorCommand {
  label: string;
  keys: string;
  /** Returns false when it doesn't apply, e.g. a table command outside a table. */
  run: (editor: Editor, ui: EditorUi) => boolean;
}

const inFirstRow = (editor: Editor) => {
  const { $from } = editor.state.selection;
  for (let d = $from.depth; d > 0; d--) if ($from.node(d).type.name === "table") return $from.index(d) === 0;
  return false;
};

const tableCommand = (run: (editor: Editor) => boolean) => (editor: Editor) => {
  if (!inTable(editor.state)) return false;
  run(editor);
  return true;
};

const command = (label: string, keys: string, run: EditorCommand["run"]): EditorCommand => ({
  label,
  keys,
  run: (editor, ui) => {
    // Its own undo step, however quickly it follows the last change.
    editor.view.dispatch(closeHistory(editor.state.tr));
    return run(editor, ui);
  },
});

export const FORMAT = {
  bold: command("Bold", "Ctrl+B", (e) => e.commands.toggleBold()),
  italic: command("Italic", "Ctrl+I", (e) => e.commands.toggleItalic()),
  strike: command("Strikethrough", "Ctrl+Shift+X", (e) => e.commands.toggleStrike()),
  code: command("Inline code", "Ctrl+E", (e) => e.commands.toggleCode()),
  clear: command("Clear formatting", "Ctrl+\\", (e) => clearFormatting(e)),
  heading1: command("Heading 1", "Ctrl+1", (e) => setHeading(e, 1)),
  heading2: command("Heading 2", "Ctrl+2", (e) => setHeading(e, 2)),
  heading3: command("Heading 3", "Ctrl+3", (e) => setHeading(e, 3)),
  text: command("Normal text", "Ctrl+0", (e) => setHeading(e, 0)),
  heading: command("Next heading size", "Ctrl+Shift+H", (e) => cycleHeading(e)),
  bullet: command("Bulleted list", "Ctrl+Shift+8", (e) => toggleList(e, "bulletList")),
  ordered: command("Numbered list", "Ctrl+Shift+7", (e) => toggleList(e, "orderedList")),
  task: command("Checklist", "Ctrl+Shift+9", (e) => toggleList(e, "taskList")),
  quote: command("Quote", "Ctrl+Shift+.", (e) => toggleQuote(e)),
  codeBlock: command("Code block", "Ctrl+Shift+K", (e) => toggleCodeBlock(e)),
  link: command("Link", "Ctrl+K", (_, ui) => (ui.openLink(), true)),
  image: command("Insert image", "Ctrl+Shift+P", (_, ui) => (ui.pickImage(), true)),
  table: command("Insert table", "Ctrl+Shift+T", (e) => !inTable(e.state) && e.commands.insertTable({ rows: 3, cols: 2, withHeaderRow: true })),
};

export const TABLE = {
  // Markdown's first row is always the header, so nothing can go above it.
  rowAbove: command("Add row above", "Ctrl+Alt+Up", tableCommand((e) => !inFirstRow(e) && e.commands.addRowBefore())),
  rowBelow: command("Add row below", "Ctrl+Alt+Down", tableCommand((e) => e.commands.addRowAfter())),
  columnLeft: command("Add column left", "Ctrl+Alt+Left", tableCommand((e) => e.commands.addColumnBefore())),
  columnRight: command("Add column right", "Ctrl+Alt+Right", tableCommand((e) => e.commands.addColumnAfter())),
  deleteRow: command("Delete row", "Ctrl+Shift+Backspace", tableCommand((e) => e.commands.deleteRow())),
  deleteColumn: command("Delete column", "Ctrl+Alt+Backspace", tableCommand((e) => e.commands.deleteColumn())),
  deleteTable: command("Delete table", "Ctrl+Alt+Shift+Backspace", tableCommand((e) => e.commands.deleteTable())),
};

/** Shortcuts handled by the windows rather than the editor (listed in Settings). */
export const APP_SHORTCUTS: { label: string; keys: string }[] = [
  { label: "New note", keys: "Ctrl+N" },
  { label: "Save now", keys: "Ctrl+Enter" },
  { label: "Move note to Trash (popup)", keys: "Ctrl+Shift+D" },
  { label: "List of notes (popup)", keys: "Ctrl+L" },
  { label: "Older / newer note (popup)", keys: "Alt+Left / Alt+Right" },
  { label: "Toggle a tag (popup)", keys: "Alt+1–9" },
  { label: "Clear draft (popup)", keys: "Ctrl+Backspace" },
  { label: "Export", keys: "Ctrl+Shift+E" },
  { label: "Search (dashboard)", keys: "Ctrl+F" },
  { label: "Spelling suggestions and image options", keys: "Shift+F10" },
];

export const hint = (c: EditorCommand) => `${c.label} (${c.keys})`;

/** "Ctrl+Alt+Up" → "Mod-Alt-ArrowUp", the form the editor's keymap uses. */
const keymapName = (keys: string) =>
  keys
    .split("+")
    .map((k) => (k === "Ctrl" ? "Mod" : ["Up", "Down", "Left", "Right"].includes(k) ? `Arrow${k}` : k.length === 1 ? k.toLowerCase() : k))
    .join("-");

/** `ui` is read at key press, so it can change between renders. */
export const commandShortcuts = (ui: () => EditorUi, extra: () => Record<string, () => boolean>) =>
  Extension.create({
    name: "qnShortcuts",
    addKeyboardShortcuts() {
      const { editor } = this;
      const commands = [...Object.values(FORMAT), ...Object.values(TABLE)];
      return {
        ...Object.fromEntries(commands.map((c) => [keymapName(c.keys), () => c.run(editor, ui())])),
        "Mod-Shift-b": () => FORMAT.quote.run(editor, ui()),
        // Ctrl+Enter saves (handled by the window); without this it would also add a line break.
        "Mod-Enter": () => true,
        ...extra(),
      };
    },
  });
