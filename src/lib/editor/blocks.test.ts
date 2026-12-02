// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { afterEach, describe, expect, it } from "vitest";
import { docToMarkdown } from "../serialize";
import { FORMAT, TABLE, commandShortcuts } from "./commands";
import { clearFormatting, cycleHeading, setHeading, toggleCodeBlock, toggleList, toggleQuote } from "./blocks";
import { noteSchemaExtensions } from "./schema";

const editors: Editor[] = [];
afterEach(() => editors.splice(0).forEach((e) => e.destroy()));

const opened: string[] = [];
const ui = { openLink: () => void opened.push("link"), pickImage: () => void opened.push("image") };

/** Presses a key as the browser would report it. Returns whether the editor handled it. */
function press(editor: Editor, key: string, keyCode: number, mods: KeyboardEventInit): boolean {
  const event = new KeyboardEvent("keydown", { key, keyCode, bubbles: true, cancelable: true, ...mods });
  return Boolean(editor.view.someProp("handleKeyDown", (f) => f(editor.view, event)));
}

/** Opens HTML where `[` and `]` mark the selection (a single `|` marks the cursor). */
function open(html: string): Editor {
  const editor = new Editor({ element: document.createElement("div"), extensions: [...noteSchemaExtensions(), commandShortcuts(() => ui, () => ({}))], content: html });
  editors.push(editor);
  const find = (mark: string) => {
    let at = -1;
    editor.state.doc.descendants((n, pos) => {
      if (at < 0 && n.isText && n.text!.includes(mark)) at = pos + n.text!.indexOf(mark);
    });
    if (at >= 0) editor.view.dispatch(editor.state.tr.delete(at, at + 1).setMeta("addToHistory", false));
    return at;
  };
  const cursor = find("|");
  const from = cursor >= 0 ? cursor : find("[");
  const to = cursor >= 0 ? cursor : find("]");
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from, to)));
  return editor;
}

const markdown = (editor: Editor) => docToMarkdown(editor.state.doc);
const selected = (editor: Editor) => {
  const { from, to } = editor.state.selection;
  return editor.state.doc.textBetween(from, to, "/", "/");
};
const tasks = (...items: string[]) =>
  `<ul data-type="taskList">${items.map((i) => `<li data-type="taskItem" data-checked="false">${i}</li>`).join("")}</ul>`;

describe("checklist from several selected lines", () => {
  it("makes every Shift+Enter line and paragraph a checkbox", () => {
    const e = open("<p>[one<br>two</p><p>three<br>four]</p>");
    expect(toggleList(e, "taskList")).toBe(true);
    expect(markdown(e)).toBe("- [ ] one\n- [ ] two\n- [ ] three\n- [ ] four");
    expect(selected(e)).toBe("one/two/three/four");
  });

  it("adds the missing checkboxes to a half-converted list (the reported bug)", () => {
    const e = open(tasks("<p>[one<br>two</p>", "<p>three</p><p>four]</p>"));
    toggleList(e, "taskList");
    expect(markdown(e)).toBe("- [ ] one\n- [ ] two\n- [ ] three\n- [ ] four");
  });

  it("handles a mix of text, headings, bullets and existing checkboxes", () => {
    const e = open(`<h2>[a</h2><ul><li><p>b</p></li></ul><p>c</p><ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>d]</p></li></ul>`);
    toggleList(e, "taskList");
    expect(markdown(e)).toBe("- [ ] a\n- [ ] b\n- [ ] c\n- [x] d");
  });

  it("keeps nesting, and lines that aren't selected", () => {
    const e = open("<p>before<br>[x</p><ul><li><p>a</p><ul><li><p>b]</p></li></ul></li><li><p>c</p></li></ul>");
    toggleList(e, "taskList");
    expect(markdown(e)).toBe("before\n\n- [ ] x\n- [ ] a\n  - [ ] b\n\n- c".replace("\n\n- c", "\n\n- c"));
  });

  it("skips blank lines, unless the line is all there is", () => {
    const e = open("<p>[a</p><p></p><p>b]</p>");
    toggleList(e, "taskList");
    expect(e.getJSON().content!.map((n) => n.type).slice(0, 3)).toEqual(["taskList", "paragraph", "taskList"]);
    const blank = open("<p>|</p>");
    expect(toggleList(blank, "taskList")).toBe(true);
    expect(blank.isActive("taskItem")).toBe(true);
  });

  it("leaves out a line the selection only touches", () => {
    const e = open("<p>[a</p><p>]b</p>");
    toggleList(e, "bulletList");
    expect(markdown(e)).toBe("- a\n\nb");
  });

  it("converts only the line with the cursor", () => {
    const e = open("<p>one<br>tw|o<br>three</p>");
    toggleList(e, "bulletList");
    expect(markdown(e)).toBe("one\n\n- two\n\nthree");
    e.commands.insertContent("X");
    expect(markdown(e)).toBe("one\n\n- twXo\n\nthree");
  });

  it("joins lists next to it", () => {
    const e = open("<ol><li><p>a</p></li></ol><p>|b</p><ol><li><p>c</p></li></ol>");
    toggleList(e, "orderedList");
    expect(markdown(e)).toBe("1. a\n2. b\n3. c");
  });

  it("turns off again, keeping the rest of the list", () => {
    const e = open(tasks("<p>a</p>", "<p>[b</p>", "<p>c]</p>", "<p>d</p>"));
    toggleList(e, "taskList");
    expect(markdown(e)).toBe("- [ ] a\n\nb\n\nc\n\n- [ ] d");
  });

  it("works inside a quote and not inside a table or code", () => {
    const e = open("<blockquote><p>[a<br>b]</p></blockquote>");
    toggleList(e, "taskList");
    expect(markdown(e)).toBe("> - [ ] a\n> - [ ] b");
    expect(toggleList(open("<table><tr><td><p>[a]</p></td></tr></table>"), "taskList")).toBe(false);
    expect(toggleList(open("<pre><code>[a]</code></pre>"), "taskList")).toBe(false);
  });

  it("works with everything selected, and can be undone in one step", () => {
    const e = open("<p>[a<br>b]</p><p>c</p>");
    e.commands.selectAll();
    toggleList(e, "taskList");
    expect(markdown(e)).toBe("- [ ] a\n- [ ] b\n- [ ] c");
    e.commands.undo();
    expect(markdown(e)).toBe("a  \nb\n\nc");
  });
});

describe("quote", () => {
  it.each([
    ["part of a paragraph", "<p>alpha [beta] gamma</p>", "alpha\n\n> beta\n\ngamma", "beta"],
    ["the start of a paragraph", "<p>[alpha] beta</p>", "> alpha\n\nbeta", "alpha"],
    ["the end of a paragraph", "<p>alpha [beta]</p>", "alpha\n\n> beta", "beta"],
    ["a selection with spaces around it", "<p>alpha[ beta ]gamma</p>", "alpha\n\n> beta\n\ngamma", null],
    ["one of three Shift+Enter lines", "<p>one<br>[two]<br>three</p>", "one\n\n> two\n\nthree", "two"],
    ["parts of two paragraphs", "<p>a [b</p><p>c] d</p>", "a\n\n> b\n>\n> c\n\nd", "b/c"],
    ["a paragraph but not the one it touches", "<p>[a</p><p>]b</p>", "> a\n\nb", null],
    ["styled text", "<p>x <strong>y [z]</strong></p>", "x **y**\n\n> **z**", "z"],
    ["the paragraph with the cursor", "<p>al|pha</p><p>b</p>", "> alpha\n\nb", ""],
    ["part of a bullet", "<ul><li><p>alpha [beta] gamma</p></li></ul>", "- alpha\n\n  > beta\n\n  gamma", "beta"],
    ["a whole bullet", "<ul><li><p>[alpha]</p></li><li><p>b</p></li></ul>", "- > alpha\n- b", "alpha"],
    ["a checklist item", tasks("<p>x [y]</p>"), "- [ ] x\n\n  > y", "y"],
    ["some items of a list", "<ol><li><p>a</p></li><li><p>[b</p></li><li><p>c]</p></li><li><p>d</p></li></ol>", "1. a\n\n> 2. b\n> 3. c\n\n4. d", "b/c"],
  ])("%s", (_name, html, md, selection) => {
    const e = open(html);
    expect(toggleQuote(e)).toBe(true);
    expect(markdown(e)).toBe(md);
    if (selection !== null) expect(selected(e)).toBe(selection);
    e.state.doc.check();
  });

  it("turns off, also around a list", () => {
    const e = open("<blockquote><p>a</p><p>|b</p></blockquote>");
    toggleQuote(e);
    expect(markdown(e)).toBe("> a\n\nb");
    const list = open("<blockquote><ul><li><p>|b</p></li></ul></blockquote>");
    toggleQuote(list);
    expect(markdown(list)).toBe("- b");
  });

  it("isn't available in tables", () => {
    expect(toggleQuote(open("<table><tr><td><p>[a]</p></td></tr></table>"))).toBe(false);
  });
});

describe("headings, code and clearing", () => {
  it("changes only the selected line", () => {
    const e = open("<p>one<br>[two]<br>three</p>");
    setHeading(e, 1);
    expect(markdown(e)).toBe("one\n\n# two\n\nthree");
    setHeading(e, 1);
    expect(markdown(e)).toBe("one\n\ntwo\n\nthree");
  });

  it("cycles through the levels", () => {
    const e = open("<p>a|</p>");
    const seen = [1, 2, 3, 4].map(() => (cycleHeading(e), markdown(e)));
    expect(seen).toEqual(["# a", "## a", "### a", "a"]);
  });

  it("puts all selected lines in one code block", () => {
    const e = open("<p>[a<br>b</p><p></p><p>c]</p><p>d</p>");
    toggleCodeBlock(e);
    expect(markdown(e)).toBe("```\na\nb\n\nc\n```\n\nd");
  });

  it("clears styles but keeps links", () => {
    const e = open('<h1>[<strong>a</strong> <a href="https://a.com"><em>b</em></a> c]</h1>');
    clearFormatting(e);
    expect(markdown(e)).toBe("a [b](https://a.com) c");
  });
});

describe("tables", () => {
  const table = (selectedCell: "h" | "a" | "c") =>
    `<table><tr><th><p>h${selectedCell === "h" ? "|" : ""}</p></th></tr><tr><td><p>a${selectedCell === "a" ? "|" : ""}</p></td></tr><tr><td><p>c</p></td></tr></table>`;

  it("adds rows and columns in the chosen direction", () => {
    const e = open(table("a"));
    press(e, "ArrowUp", 38, { ctrlKey: true, altKey: true });
    expect(markdown(e)).toBe("| h |\n| --- |\n|  |\n| a |\n| c |");
    press(e, "ArrowRight", 39, { ctrlKey: true, altKey: true });
    expect(markdown(e)).toBe("| h |  |\n| --- | --- |\n|  |  |\n| a |  |\n| c |  |");
    press(e, "Backspace", 8, { ctrlKey: true, shiftKey: true });
    expect(markdown(e)).toBe("| h |  |\n| --- | --- |\n|  |  |\n| c |  |");
    press(e, "Backspace", 8, { ctrlKey: true, altKey: true });
    expect(markdown(e)).toBe("|  |\n| --- |\n|  |\n|  |");
    press(e, "Backspace", 8, { ctrlKey: true, altKey: true, shiftKey: true });
    expect(markdown(e)).toBe("");
  });

  it("never puts a row above the header", () => {
    const e = open(table("h"));
    expect(TABLE.rowAbove.run(e, ui)).toBe(true); // handled, so the key does nothing else
    expect(markdown(e)).toBe("| h |\n| --- |\n| a |\n| c |");
  });

  it("shows the new header as soon as the old one is deleted, and undoes in one step", () => {
    const e = open(table("h"));
    TABLE.deleteRow.run(e, ui);
    expect(e.getHTML()).toContain("<th><p>a</p></th>");
    e.commands.undo();
    expect(markdown(e)).toBe("| h |\n| --- |\n| a |\n| c |");
    expect(e.getHTML()).toContain("<td><p>a</p></td>");
  });

  it("undoes one command at a time, however fast they follow each other", () => {
    const e = open(table("a"));
    const before = markdown(e);
    TABLE.columnRight.run(e, ui);
    const wider = markdown(e);
    TABLE.deleteTable.run(e, ui);
    e.commands.undo();
    expect(markdown(e)).toBe(wider);
    e.commands.undo();
    expect(markdown(e)).toBe(before);
  });

  it("leaves table keys alone outside a table", () => {
    expect(press(open("<p>a|</p>"), "ArrowUp", 38, { ctrlKey: true, altKey: true })).toBe(false);
  });
});

describe("shortcuts", () => {
  it("are all different", () => {
    const keys = [...Object.values(FORMAT), ...Object.values(TABLE)].map((c) => c.keys);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it.each([
    ["1", 49, { ctrlKey: true }, "# a"],
    ["*", 56, { ctrlKey: true, shiftKey: true }, "- a"],
    ["(", 57, { ctrlKey: true, shiftKey: true }, "- [ ] a"],
    [">", 190, { ctrlKey: true, shiftKey: true }, "> a"],
    ["K", 75, { ctrlKey: true, shiftKey: true }, "```\na\n```"],
    ["X", 88, { ctrlKey: true, shiftKey: true }, "~~a~~"],
    ["B", 66, { ctrlKey: true }, "**a**"], // Caps Lock on
  ])("%s", (key, code, mods, md) => {
    const e = open("<p>[a]</p>");
    expect(press(e, key, code, mods)).toBe(true);
    expect(markdown(e)).toBe(md);
  });

  it("don't block AltGr characters", () => {
    for (const [key, code] of [["1", 49], ["²", 50], ["c", 67], ["0", 48]] as const) {
      const e = open("<p>[a]</p>");
      expect(press(e, key, code, { ctrlKey: true, altKey: true })).toBe(false);
      expect(markdown(e)).toBe("a");
    }
  });

  it("open the link box and image picker, and Ctrl+Enter adds no line break", () => {
    const e = open("<p>a|b</p>");
    press(e, "k", 75, { ctrlKey: true });
    press(e, "P", 80, { ctrlKey: true, shiftKey: true });
    expect(opened).toEqual(["link", "image"]);
    press(e, "Enter", 13, { ctrlKey: true });
    expect(markdown(e)).toBe("ab");
  });
});
