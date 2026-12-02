// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { noteSchemaExtensions } from "./editor/schema";
import { parseBlocks, toExportNote } from "./export/model";
import { noteTitle } from "./markdown";
import { htmlToMarkdown } from "./paste";
import { markdownToHtml } from "./richtext";
import { docToMarkdown } from "./serialize";

// Images are displayed through Tauri, which the tests don't run in.
beforeAll(() => {
  Object.assign(window, { __TAURI_INTERNALS__: { convertFileSrc: (path: string) => `http://qnimg.localhost/${path}` } });
});

const editors: Editor[] = [];
afterEach(() => editors.splice(0).forEach((e) => e.destroy()));

function open(html: string): Editor {
  const editor = new Editor({ extensions: noteSchemaExtensions(), content: html, parseOptions: { preserveWhitespace: true } });
  editors.push(editor);
  return editor;
}

/** Document as JSON, without the empty paragraph the editor keeps at the end. */
function docOf(editor: Editor) {
  const content = [...(editor.getJSON().content ?? [])];
  while (content.length && content[content.length - 1].type === "paragraph" && !content[content.length - 1].content) content.pop();
  return content;
}

/** Saves and reopens: the document must be unchanged. Returns the saved Markdown. */
function roundTrip(html: string): string {
  const before = open(html);
  const md = docToMarkdown(before.state.doc);
  const after = open(markdownToHtml(md));
  expect(docOf(after), `saved as: ${JSON.stringify(md)}`).toEqual(docOf(before));
  expect(docToMarkdown(after.state.doc)).toBe(md);
  return md;
}

describe("saving and reopening keeps", () => {
  it.each([
    ["bold, italic, strike, code", "<p>a <strong>b</strong> <em>c</em> <s>d</s> <code>e</code></p>", "a **b** _c_ ~~d~~ `e`"],
    ["bold across Shift+Enter lines", "<p><strong>one<br>two</strong></p>", "**one  \ntwo**"],
    ["italics inside a word", "<p>h<em>ell</em>o</p>", "h<em>ell</em>o"],
    ["bold text with a literal *", "<p>a <strong>2*3</strong></p>", "a **2\\*3**"],
    ["overlapping styles", "<p><strong>a<em>b</em></strong><em>c</em></p>", null],
    ["styles next to each other", "<p><strong>a</strong><em>b</em><s>c</s>d</p>", null],
    ["repeated line breaks", "<p>a<br><br>b</p>", "a<br><br>b"],
    ["several spaces", "<p>a    b</p>", "a    b"],
    ["text that looks like Markdown", "<p># a<br>- b<br>1. c<br>&gt; d<br>---<br>+ e<br>| f<br>|---|</p>", null],
    ["text that looks like inline HTML", "<p>a &lt;em&gt;b&lt;/em&gt; &lt;br&gt; c</p>", null],
    ["backslashes and symbols", "<p>C:\\new\\*x* ~~y~~ _z_ [a](b) `c` !</p>", null],
    ["code with backticks and edge spaces", "<p><code>a`b</code> <code>`</code> x<code> y </code></p>", null],

    ["a link with brackets in its text", '<p><a href="https://a.com/x_y">a [b] https://c.com/d_e</a></p>', null],
    ["an exclamation mark before a link", '<p>Hi!<a href="https://a.com">x</a></p>', null],
    ["styles inside a link", '<p><a href="https://a.com/_x_">a <em>b</em></a></p>', null],
    ["a heading ending in #", "<h2>Learn C#</h2><h3>Use #</h3>", null],
    ["a heading with a line break", "<h1>one<br>two</h1>", "# one<br>two"],
    ["a checklist item with two lines", '<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>one<br>two</p></li><li data-type="taskItem"><p>three</p></li></ul>', "- [x] one  \n  two\n- [ ] three"],
    ["a checklist item with two paragraphs", '<ul data-type="taskList"><li data-type="taskItem"><p>one</p><p>two</p></li></ul>', "- [ ] one\n\n  two"],
    ["nested mixed lists", '<ul><li><p>a</p><ol start="3"><li><p>b</p><ul data-type="taskList"><li data-type="taskItem"><p>c</p></li></ul></li><li><p>d</p></li></ol></li><li><p>e</p></li></ul>', null],
    ["seven list levels", "<ul><li><p>1</p>".repeat(7) + "</li></ul>".repeat(7), null],
    ["empty list items", "<ul><li><p></p></li><li><p>b</p></li></ul><ol><li><p></p></li></ol>", null],
    ["a bullet that is a link called x", '<ul><li><p><a href="https://a.com">x</a></p></li></ul>', null],
    ["blocks inside a list item", '<ul><li><p>a</p><blockquote><p>q</p></blockquote><pre><code class="language-js">x\n\n\n  y</code></pre><p>z</p></li></ul>', null],
    ["a list item that is a quote", "<ul><li><blockquote><p>q</p><p>r</p></blockquote></li><li><p>b</p></li></ul>", "- > q\n  >\n  > r\n- b"],
    ["a quote with lists, code and headings", "<blockquote><h2>h</h2><ul><li><p>a</p></li></ul><pre><code>x\n\ny</code></pre><blockquote><p>n</p></blockquote></blockquote>", null],
    ["two quotes in a row", "<blockquote><p>a</p></blockquote><blockquote><p>b</p></blockquote>", null],
    ["two lists in a row", "<ul><li><p>a</p></li></ul><ul><li><p>b</p></li></ul>", null],
    ["a code block's language, blank lines and fences", '<pre><code class="language-js">a\n\n\n```\n  b  \n</code></pre>', null],
    ["table styles, breaks, pipes, code and images", '<table><tr><th style="text-align: center"><p>a|b</p></th><th><p>h</p></th></tr><tr><td style="text-align: center"><p><code>x|`y</code><br>\\ `</p></td><td><p>t</p><img src="qnimg://1.png" alt="pic"></td></tr></table>', null],
    ["images", '<p>a</p><img src="qnimg://1.png" alt="my pic"><p>b</p>', "a\n\n![my pic](qnimg://1.png)\n\nb"],
  ])("%s", (_name, html, expected) => {
    const md = roundTrip(html);
    if (expected !== null) expect(md).toBe(expected);
  });

  it("a bare web address, as a link", () => {
    const editor = open(markdownToHtml("see https://a.com/x_y_z now"));
    expect(editor.getHTML()).toContain('href="https://a.com/x_y_z"');
    expect(roundTrip(editor.getHTML())).toBe("see [https://a.com/x\\_y\\_z](https://a.com/x_y_z) now");
    // Without a link, the address itself is saved unescaped.
    expect(docToMarkdown(open("<p>see https://a.com/x_y_z now</p>").state.doc)).toBe("see https://a.com/x_y_z now");
  });

  it("random documents", () => {
    // Deterministic pseudo-random documents built from awkward fragments.
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const pick = <T,>(list: T[]) => list[rnd(list.length)];
    const words = ["a", "foo_bar", "2*3", "~", "~~", "`", "\\", "#", "-", "1.", ">", "|", "!", "[x]", "(y)", "<br>", "<em>", "é", "end.", "_", "**", " ", " and "];
    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const tags = ["strong", "em", "s"];
    const inline = (): string => {
      let out = "";
      for (let n = 1 + rnd(6); n > 0; n--) {
        let part = esc(pick(words) + (rnd(2) ? pick(words) : ""));
        if (rnd(8) === 0) part = `<code>x${part}x</code>`;
        else {
          for (const t of tags) if (rnd(3) === 0) part = `<${t}>${part}</${t}>`;
          if (rnd(10) === 0) part = `<a href="https://a.com/b_c">k${part}k</a>`;
        }
        out += part + (rnd(6) === 0 ? "<br>" : "");
      }
      return `w${out}w`; // edge spaces and breaks are dropped by design
    };
    const block = (depth: number): string => {
      switch (rnd(depth > 2 ? 3 : 8)) {
        case 0: return `<h${1 + rnd(3)}>${inline()}</h1>`;
        case 1: return "<pre><code>a  \n\n- b\n```</code></pre>";
        case 3: return `<blockquote>${block(depth + 1)}<p>${inline()}</p></blockquote>`;
        case 4: return `<ul><li><p>${inline()}</p>${rnd(2) ? block(depth + 1) : ""}</li><li><p>${inline()}</p></li></ul>`;
        case 5: return `<ol start="${1 + rnd(5)}"><li><p>${inline()}</p>${rnd(2) ? block(depth + 1) : ""}</li></ol>`;
        case 6: return `<ul data-type="taskList"><li data-type="taskItem" data-checked="${rnd(2) === 0}"><p>${inline()}</p>${rnd(2) ? block(depth + 1) : ""}</li></ul>`;
        case 7: return `<table><tr><th><p>${inline()}</p></th></tr><tr><td><p>${inline()}</p></td></tr></table>`;
        default: return `<p>${inline()}</p>`;
      }
    };
    /** Text with its styles. Where a style ends in spaces may move, so spaces are ignored. */
    const signature = (editor: Editor) => {
      const out: string[] = [];
      editor.state.doc.descendants((node) => {
        if (!node.isText) out.push(`<${node.type.name} ${JSON.stringify(node.attrs)}>`);
        else for (const ch of node.text!) if (ch.trim()) out.push(ch + node.marks.map((m) => m.type.name).sort().join());
      });
      while (out[out.length - 1] === "<paragraph {}>") out.pop();
      return out;
    };
    for (let n = 0; n < 1500; n++) {
      const html = block(0) + (rnd(2) ? block(0) : "");
      const before = open(html);
      const md = docToMarkdown(before.state.doc);
      const after = open(markdownToHtml(md));
      expect(signature(after), `#${n}\nhtml: ${html}\nmd: ${md}`).toEqual(signature(before));
      editors.splice(0).forEach((e) => e.destroy());
    }
  }, 120_000);
});

describe("older notes", () => {
  it("shows a list item's second line inside the item", () => {
    expect(open(markdownToHtml("- [ ] one\n  two\n- [ ] three")).getJSON().content![0]).toMatchObject({
      type: "taskList",
      content: [{ content: [{ type: "paragraph" }, { type: "paragraph" }] }, { content: [{ type: "paragraph" }] }],
    });
  });
  it("keeps plain lines as separate paragraphs", () => {
    expect(parseBlocks("one\ntwo").map((b) => b.type)).toEqual(["paragraph", "paragraph"]);
  });
  it("keeps a trailing backslash and unescaped symbols", () => {
    expect(parseBlocks("C:\\temp\\\n2*3*4 and snake_case_name")).toMatchObject([
      { runs: [{ text: "C:\\temp\\" }] },
      { runs: [{ text: "2*3*4 and snake_case_name" }] },
    ]);
  });
  it("reports the line of a checklist item inside a quote", () => {
    expect(parseBlocks("a\n\n> x\n> - [ ] t")).toMatchObject([{}, {}, { type: "quote", blocks: [{}, { type: "task", line: 3 }] }]);
  });
});

it("names a note after its first line only", () => {
  expect(noteTitle("# one<br>two")).toBe("one");
  const note = { id: "", title: "", content: "one  \ntwo", isPinned: false, createdAt: "", updatedAt: "", deletedAt: null, tags: [] };
  expect(toExportNote(note).blocks).toMatchObject([{ type: "paragraph", runs: [{ text: "two" }] }]);
});

describe("pasting", () => {
  it.each([
    ["<p>h<em>ell</em>o <b>a<br>b</b></p>", "h<em>ell</em>o **a  \nb**"],
    ['<p><a href="https://en.wikipedia.org/wiki/A_(b)">A</a></p>', "[A](https://en.wikipedia.org/wiki/A_%28b%29)"],
    ["<table><tr><th>h</th></tr><tr><td><p>a</p><p>b</p></td></tr></table>", "| h |\n| --- |\n| a<br>b |"],
  ])("%s", async (html, md) => expect(await htmlToMarkdown(html)).toBe(md));
});
