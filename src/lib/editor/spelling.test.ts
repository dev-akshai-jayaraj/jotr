// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { docToMarkdown } from "../serialize";
import { noteSchemaExtensions } from "./schema";
import { checkableText, misspellingAt, replaceWord, setSpellOptions, Spelling, wordKey, type SpellOptions } from "./spelling";
import { TYPOS } from "./typos";

const WRONG = ["teh", "dont", "wrold", "xyzzq", "TEH", "Teh"];
let editor: Editor;
let checked: string[];
/** How long the checker takes to answer. */
let delay: number;

/** Finds the words in WRONG, like the Windows checker would. */
const check = vi.fn(async (texts: string[]) => {
  checked.push(...texts);
  if (delay) await new Promise((r) => setTimeout(r, delay));
  return texts.map((t) =>
    [...t.matchAll(/\p{L}+(?:'\p{L}+)*/gu)]
      .filter((m) => WRONG.includes(m[0]))
      .map((m) => ({ start: m.index, length: m[0].length, replacement: null })),
  );
});

const options = (patch: Partial<SpellOptions> = {}): SpellOptions => ({
  enabled: true,
  autocorrect: true,
  language: "en-GB",
  ignored: new Set(),
  ...patch,
});

async function open(html: string, patch: Partial<SpellOptions> = {}) {
  editor = new Editor({
    element: document.body.appendChild(document.createElement("div")),
    extensions: [...noteSchemaExtensions(), Spelling.configure({ check })],
    content: html,
  });
  setSpellOptions(editor, options(patch));
  await settle();
  editor.commands.setTextSelection(editor.state.doc.content.size - 1);
}
const settle = () => vi.advanceTimersByTimeAsync(1000);
const underlined = () => [...editor.view.dom.querySelectorAll(".qn-misspelled")].map((e) => e.textContent);
const markdown = () => docToMarkdown(editor.state.doc);
/** Types at the cursor, one character at a time. */
const type = (text: string) => {
  for (const ch of text) editor.view.dispatch(editor.state.tr.insertText(ch));
};

beforeEach(() => {
  vi.useFakeTimers();
  checked = [];
  delay = 0;
});
afterEach(() => editor?.destroy());

describe("underlines", () => {
  it("mark mistakes, without changing the note", async () => {
    await open("<p>hello <strong>wro</strong>ld</p><ul><li><p>one<br>xyzzq</p></li></ul>");
    expect(underlined().join("")).toBe("wroldxyzzq");
    expect(markdown()).toBe("hello **wro**ld\n\n- one  \n  xyzzq");
    expect(editor.getHTML()).not.toContain("qn-misspelled");
  });

  it("skip code, links, addresses, names with capitals and ignored words", async () => {
    await open(
      '<p>TEH <code>teh</code> <a href="https://a.com">teh</a> https://teh.com teh@a.com C:\\teh\\x teh_x teh1 a/teh/b xyzzq</p><pre><code>teh</code></pre>',
      { ignored: new Set(["xyzzq"]) },
    );
    expect(underlined()).toEqual([]);
  });

  it("wait until the word is finished", async () => {
    await open("<p></p>", { autocorrect: false });
    editor.commands.setTextSelection(1);
    type("wrold");
    await settle();
    expect(underlined()).toEqual([]);
    type(" ");
    await settle();
    expect(underlined()).toEqual(["wrold"]);
  });

  it("stay on the right word while typing before it, and never use an old answer", async () => {
    await open("<p>a wrold</p>", { autocorrect: false });
    delay = 5000;
    editor.commands.setTextSelection(1);
    type("b ");
    expect(underlined()).toEqual(["wrold"]);
    await vi.advanceTimersByTimeAsync(500); // a check of "b a wrold" is under way
    editor.commands.setContent("<p>something else entirely</p>");
    await vi.advanceTimersByTimeAsync(20000);
    expect(underlined()).toEqual([]);
  });

  it("only check paragraphs that changed", async () => {
    await open("<p>first</p><p>second</p>");
    expect(checked).toEqual(["first", "second"]);
    type("x");
    await settle();
    expect(checked).toEqual(["first", "second", "secondx"]);
  });

  it("follow the settings", async () => {
    await open("<p>wrold </p>", { enabled: false });
    expect(checked).toEqual([]);
    setSpellOptions(editor, options());
    await settle();
    expect(underlined()).toEqual(["wrold"]);
    setSpellOptions(editor, options({ ignored: new Set(["wrold"]) }));
    expect(underlined()).toEqual([]);
    const before = checked.length;
    setSpellOptions(editor, options({ language: "de-DE" }));
    await settle();
    expect(checked.length).toBe(before + 1);
  });

  it("survive a checker that fails", async () => {
    check.mockRejectedValueOnce("not available");
    await open("<p>wrold x</p>");
    expect(underlined()).toEqual([]);
    type("y");
    await settle();
    expect(underlined()).toEqual(["wrold"]);
  });
});

it("keeps positions and stays fast on very long text", async () => {
  await open("<p>a<br>b <code>cd</code></p>");
  expect(checkableText(editor.state.doc.child(0))).toBe("a b 00");
  editor.commands.setContent(`<p>${"x/".repeat(50_000)}</p><p>${"y".repeat(100_000)}</p>`);
  vi.useRealTimers();
  const start = performance.now();
  checkableText(editor.state.doc.child(0));
  checkableText(editor.state.doc.child(1));
  expect(performance.now() - start).toBeLessThan(500);
});

describe("suggestions", () => {
  it("replace the word and keep its formatting", async () => {
    await open("<p>a <strong>wrold</strong> b</p>");
    const word = misspellingAt(editor, 5)!;
    expect(word).toEqual({ from: 3, to: 8, word: "wrold", ignored: false });
    expect(replaceWord(editor, word, "world")).toBe(true);
    expect(markdown()).toBe("a **world** b");
    expect(replaceWord(editor, word, "again"), "the word has changed since").toBe(false);
  });

  it("are available for any underlined word, also right after an edit", async () => {
    await open("<p>wrold xyzzq x</p>");
    replaceWord(editor, misspellingAt(editor, 2)!, "a world");
    expect(misspellingAt(editor, 11)).toEqual({ from: 9, to: 14, word: "xyzzq", ignored: false });
  });

  it("know ignored words, so they can be un-ignored", async () => {
    await open("<p>wrold</p>", { ignored: new Set(["wrold"]) });
    expect(misspellingAt(editor, 2)).toMatchObject({ word: "wrold", ignored: true });
    expect(misspellingAt(editor, 50)).toBeNull();
  });
});

describe("auto-correct", () => {
  const start = async (patch: Partial<SpellOptions> = {}) => {
    await open("<p></p>", patch);
    editor.commands.setTextSelection(1);
  };

  it.each([
    ["teh cat", "the cat"],
    ["Teh cat", "The cat"],
    ["say teh. Yes", "say the. Yes"],
    ["'teh' x", "'the' x"],
    ["I dont know", "I don't know"],
    ["TEH cat", "TEH cat"],
    ["teh", "teh"],
    ["dont.com ", "[dont.com](http://dont.com)"],
    ["wrold cup", "wrold cup"], // misspelled, but not certain
  ])("%s → %s", async (typed, expected) => {
    await start();
    type(typed);
    await settle();
    expect(markdown()).toBe(expected);
  });

  it("works with Enter", async () => {
    await start();
    type("teh");
    editor.commands.splitBlock();
    await settle();
    type("x");
    expect(markdown()).toBe("the\n\nx");
  });

  it("doesn't move the cursor or touch text typed while checking", async () => {
    delay = 300;
    await start();
    type("teh ");
    type("quick");
    await vi.advanceTimersByTimeAsync(100);
    editor.view.dispatch(editor.state.tr.insertText("So ", 1));
    await settle();
    type("!");
    expect(markdown()).toBe("So the quick!");
  });

  it("leaves the word alone if it was changed while checking", async () => {
    delay = 300;
    await start();
    type("teh x");
    editor.view.dispatch(editor.state.tr.insertText("m", 4));
    await settle();
    expect(markdown()).toBe("tehm x");
  });

  it("is undone on its own by Ctrl+Z, and not repeated", async () => {
    await start();
    type("one teh ");
    await settle();
    type("two");
    expect(markdown()).toBe("one the two");
    editor.commands.undo();
    expect(markdown()).toBe("one the");
    editor.commands.undo();
    expect(markdown()).toBe("one teh");
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    type("teh ");
    await settle();
    expect(markdown()).toBe("one teh teh");
  });

  it("keeps the word's formatting", async () => {
    await open("<p>a <strong>teh</strong></p>");
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.atEnd(editor.state.doc)).insertText(" "));
    await settle();
    expect(markdown()).toBe("a **the**");
  });

  it.each([
    ["off", { autocorrect: false }],
    ["spell check is off", { enabled: false }],
    ["the word is ignored", { ignored: new Set(["teh"]) }],
    ["the language isn't English", { language: "de-DE" }],
  ])("does nothing when %s", async (_name, patch) => {
    await start(patch);
    type("teh ");
    await settle();
    expect(markdown()).toBe("teh");
  });

  it("ignores pasted text and code", async () => {
    await start();
    editor.view.dispatch(editor.state.tr.insertText("teh ").setMeta("paste", true));
    await settle();
    expect(markdown()).toBe("teh");
    editor.commands.setContent("<pre><code>teh</code></pre>");
    editor.commands.setTextSelection(4);
    type(" ");
    await settle();
    expect(editor.getText()).toContain("teh ");
  });
});

it("compares words the way they're stored", () => {
  expect(wordKey(" Don\u2019T ")).toBe("don't");
  for (const [typo, fixed] of TYPOS) {
    expect(typo, "typos are plain lower-case words").toMatch(/^[a-z]+$/);
    expect(fixed, `correction of ${typo}`).toMatch(/^[a-z']+$/);
    expect(TYPOS.has(fixed)).toBe(false);
  }
});
