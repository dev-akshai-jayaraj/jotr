/**
 * Spell checking inside the editor: underlines misspelled words and, if turned on,
 * corrects common typos.
 *
 * Underlines are decorations. They are only drawn, never part of the note, so they can't
 * be saved, copied or exported. Results are stored per paragraph text, so an answer that
 * arrives after the text has changed can't mark the wrong words.
 */
import { Extension, type Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import type { SpellIssue } from "../../services/spellService";
import { TYPOS } from "./typos";

export interface SpellOptions {
  /** Underline misspelled words. */
  enabled: boolean;
  autocorrect: boolean;
  /** Language in use, e.g. "en-GB". */
  language: string;
  /** Words to accept, as `wordKey`s. */
  ignored: ReadonlySet<string>;
}

export interface Misspelling {
  from: number;
  to: number;
  word: string;
  /** The word is wrong but on an ignore list, so it isn't underlined. */
  ignored: boolean;
}

/** The form words are compared in (the same as `normalize` in ignored_words.rs). */
export const wordKey = (word: string) => word.trim().replace(/’/g, "'").toLowerCase();

const CHECK_DELAY = 400;
/** Paragraphs whose results are remembered. */
const CACHE_SIZE = 500;

// ---- what to check -------------------------------------------------------

/** Addresses, file paths, @names, and anything with digits or underscores ("and/or" is fine). */
const NOT_PROSE = /[\d_@\\]|\/.*\//;

/**
 * A text block as the spell checker sees it. Every character keeps its position, so
 * results map straight back to the document. Things that aren't prose become zeros.
 */
export function checkableText(block: Node): string {
  let text = "";
  block.forEach((node) => {
    if (!node.isText) text += " ".repeat(node.nodeSize); // a line break
    else if (node.marks.some((m) => m.type.name === "code" || m.type.name === "link")) text += "0".repeat(node.nodeSize);
    else text += node.text;
  });
  // Word by word, so a very long line can't slow this down.
  return text.replace(/\S+/g, (s) => (NOT_PROSE.test(s) ? "0".repeat(s.length) : s));
}

/** Names like "iPhone" and abbreviations like "API" aren't mistakes. */
const isSpecial = (word: string) => /\p{Lu}/u.test(word.slice(1));

const eachBlock = (doc: Node, visit: (text: string, start: number) => void) =>
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    if (!node.type.spec.code && node.content.size) visit(checkableText(node), pos + 1);
    return false;
  });

const issueWord = (text: string, i: SpellIssue) => text.slice(i.start, i.start + i.length);

/** Real mistakes in a block's results, leaving out masked text and special words. */
const relevant = (text: string, issues: SpellIssue[] = []) =>
  issues.filter((i) => !/\d/.test(issueWord(text, i)) && !isSpecial(issueWord(text, i)));

// ---- auto-correct --------------------------------------------------------

/** The correction for a word the checker flagged, or null if it isn't certain. */
export function correctionFor(word: string, issue: SpellIssue, options: SpellOptions): string | null {
  if (options.ignored.has(wordKey(word)) || isSpecial(word)) return null;
  const english = /^en\b/i.test(options.language);
  const fixed = issue.replacement ?? (english ? TYPOS.get(wordKey(word)) : undefined);
  if (!fixed) return null;
  return /^\p{Lu}/u.test(word) ? fixed[0].toUpperCase() + fixed.slice(1) : fixed;
}

/** A word that was just finished, waiting for the checker's answer. */
interface Finished {
  from: number;
  to: number;
  word: string;
}

const LETTER = /[\p{L}\p{M}'’]/u;

/** The text of a range, or null if letters were added right next to it. */
function wholeWordAt(doc: Node, { from, to }: { from: number; to: number }): string | null {
  const $from = doc.resolve(from);
  const text = $from.parent.textBetween(0, $from.parent.content.size, "", "\n");
  const start = $from.parentOffset;
  const end = start + to - from;
  const joined = [text[start - 1], text[end]].some((ch) => ch && /[\p{L}\p{M}]/u.test(ch));
  return joined ? null : text.slice(start, end);
}

/** The word before a space or line break that was just typed ("teh. " finishes "teh"). */
function finishedWord(tr: Transaction, before: EditorState, after: EditorState): Finished | null {
  if (!tr.docChanged || tr.getMeta("paste") || tr.getMeta("uiEvent") || tr.getMeta("history$")) return null;
  if (tr.steps.length !== 1 || !before.selection.empty || !after.selection.empty) return null;
  const $at = before.selection.$from;
  const block = $at.parent;
  if (!block.isTextblock || block.type.spec.code) return null;
  // Something was added at the cursor: a space, or nothing in this paragraph (Enter).
  if (after.selection.from <= $at.pos || after.doc.content.size <= before.doc.content.size) return null;
  if (after.doc.textBetween($at.pos, $at.pos + 1, "", "\n").trim()) return null;

  const text = checkableText(block).slice(0, $at.parentOffset);
  const end = text.replace(/[^\p{L}\p{M}\d]+$/u, "").length;
  if (/\s/.test(text.slice(end))) return null; // the word was finished earlier
  let start = end;
  while (start > 0 && LETTER.test(text[start - 1])) start--;
  while (/['\u2019]/.test(text[start] ?? "")) start++; // an opening quote
  const word = text.slice(start, end);
  return word && text[start - 1] !== "0" ? { from: $at.start() + start, to: $at.start() + end, word } : null;
}

// ---- the plugin ----------------------------------------------------------

interface PluginState {
  decorations: DecorationSet;
  /** The user is in the middle of the word before the cursor. */
  typing: boolean;
  finished: Finished[];
  /** The last correction, to notice when it's undone. */
  corrected: (Finished & { original: string }) | null;
}

type Meta =
  | { type: "redraw" }
  | { type: "handled"; finished: Finished }
  | { type: "corrected"; finished: Finished; original: string };

const key = new PluginKey<PluginState>("spelling");

const mapRange = <T extends Finished>(range: T, tr: Transaction): T => ({
  ...range,
  from: tr.mapping.map(range.from, 1),
  to: tr.mapping.map(range.to, -1),
});

export interface SpellingStorage {
  options: SpellOptions;
  cache: Map<string, SpellIssue[]>;
  /** Words whose correction the user undid; they aren't corrected again. */
  declined: Set<string>;
}

declare module "@tiptap/core" {
  interface Storage {
    spelling: SpellingStorage;
  }
}

function draw(doc: Node, { options, cache }: SpellingStorage): DecorationSet {
  if (!options.enabled) return DecorationSet.empty;
  const marks: Decoration[] = [];
  eachBlock(doc, (text, start) => {
    for (const i of relevant(text, cache.get(text))) {
      if (!options.ignored.has(wordKey(issueWord(text, i)))) {
        marks.push(Decoration.inline(start + i.start, start + i.start + i.length, { class: "qn-misspelled" }));
      }
    }
  });
  return DecorationSet.create(doc, marks);
}

/** `check` returns the mistakes in each text. */
export const Spelling = Extension.create<{ check: (texts: string[]) => Promise<SpellIssue[][]> }, SpellingStorage>({
  name: "spelling",

  addOptions: () => ({ check: async (texts) => texts.map(() => []) }),

  addStorage: () => ({
    options: { enabled: false, autocorrect: false, language: "", ignored: new Set<string>() },
    cache: new Map(),
    declined: new Set(),
  }),

  addProseMirrorPlugins() {
    const { storage } = this;
    const { check } = this.options;

    const lookUp = async (texts: string[]) => {
      const { language } = storage.options;
      const missing = [...new Set(texts)].filter((t) => !storage.cache.has(t));
      if (!missing.length) return;
      const results = await check(missing);
      if (language !== storage.options.language) return; // the language was changed meanwhile
      missing.forEach((t, i) => storage.cache.set(t, results[i] ?? []));
    };

    /** Forgets the oldest results that aren't on screen. */
    const trimCache = (doc: Node) => {
      if (storage.cache.size <= CACHE_SIZE) return;
      const shown = new Set<string>();
      eachBlock(doc, (text) => void shown.add(text));
      for (const text of storage.cache.keys()) {
        if (storage.cache.size <= CACHE_SIZE) return;
        if (!shown.has(text)) storage.cache.delete(text);
      }
    };

    const correct = async (view: EditorView, finished: Finished) => {
      const block = view.state.doc.resolve(finished.from).parent;
      const text = checkableText(block);
      const offset = finished.from - view.state.doc.resolve(finished.from).start();
      await lookUp([text]);
      if (view.isDestroyed) return;

      // The user may have typed on: use where the word is now, and only if it's unchanged.
      const now = key.getState(view.state)?.finished.find((f) => f.word === finished.word);
      const { options } = storage;
      const tr = view.state.tr;
      if (now) tr.setMeta(key, { type: "handled", finished: now } satisfies Meta);
      const issue = relevant(text, storage.cache.get(text)).find((i) => i.start === offset && i.length === finished.word.length);
      const fixed = issue && options.enabled && options.autocorrect ? correctionFor(finished.word, issue, options) : null;
      const unchanged = now && wholeWordAt(view.state.doc, now) === now.word;
      if (!now || !fixed || !unchanged || view.composing || !view.editable || storage.declined.has(wordKey(now.word))) {
        if (now) view.dispatch(tr);
        return;
      }
      const { from, to } = now;
      tr.replaceWith(from, to, view.state.schema.text(fixed, view.state.doc.resolve(from + 1).marks()));
      tr.setMeta(key, { type: "corrected", finished: { from, to: from + fixed.length, word: fixed }, original: now.word } satisfies Meta);
      // Its own undo step: Ctrl+Z brings the word back without removing anything else.
      view.dispatch(closeHistory(tr));
      view.dispatch(closeHistory(view.state.tr));
    };

    return [
      new Plugin<PluginState>({
        key,
        state: {
          init: () => ({ decorations: DecorationSet.empty, typing: false, finished: [], corrected: null }),
          apply(tr, prev, before, after) {
            const meta = tr.getMeta(key) as Meta | undefined;
            let { typing, finished, corrected } = prev;
            let decorations = prev.decorations;
            if (tr.docChanged) {
              decorations = decorations.map(tr.mapping, tr.doc);
              finished = finished.map((f) => mapRange(f, tr)).filter((f) => f.to > f.from);
              if (corrected) {
                // Undoing a correction means the user wants the word as it was.
                if (tr.getMeta("history$")) {
                  const { from, original } = corrected;
                  const end = Math.min(from + original.length, tr.doc.content.size);
                  if (tr.doc.textBetween(from, end, "\n", "\n") === original) {
                    storage.declined.add(wordKey(original));
                    corrected = null;
                  }
                }
                if (corrected) corrected = mapRange(corrected, tr);
              }
              typing = true;
              const word = storage.options.enabled && storage.options.autocorrect ? finishedWord(tr, before, after) : null;
              if (word) finished = [...finished.filter((f) => f.word !== word.word), word].slice(-5);
            } else if (tr.selectionSet) typing = false;

            if (meta?.type === "handled") finished = finished.filter((f) => f !== meta.finished);
            if (meta?.type === "corrected") {
              corrected = { ...meta.finished, original: meta.original };
              finished = finished.filter((f) => f.word !== meta.original);
            }
            if (meta?.type === "redraw") decorations = draw(tr.doc, storage);
            return { decorations, typing, finished, corrected };
          },
        },
        props: {
          decorations(state) {
            const { decorations, typing } = key.getState(state)!;
            const { empty, head } = state.selection;
            if (!typing || !empty) return decorations;
            // Don't underline a word before it's finished.
            return decorations.remove(decorations.find(head, head).filter((d) => d.to === head));
          },
        },
        view(view) {
          let timer: ReturnType<typeof setTimeout> | null = null;
          let options = storage.options;
          const pending = new Set<string>();
          const run = async () => {
            timer = null;
            if (view.isDestroyed || !storage.options.enabled) return;
            const texts: string[] = [];
            eachBlock(view.state.doc, (text) => void texts.push(text));
            try {
              await lookUp(texts);
            } catch {
              return; // checked again after the next change
            }
            if (view.isDestroyed) return;
            trimCache(view.state.doc);
            view.dispatch(view.state.tr.setMeta(key, { type: "redraw" } satisfies Meta));
          };
          const schedule = () => {
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => void run(), CHECK_DELAY);
          };
          schedule();
          return {
            update(_view, before) {
              if (!before.doc.eq(view.state.doc) || options !== storage.options) schedule();
              options = storage.options;
              for (const f of key.getState(view.state)!.finished) {
                if (pending.has(f.word)) continue;
                pending.add(f.word);
                void correct(view, f)
                  .catch(() => {})
                  .finally(() => pending.delete(f.word));
              }
            },
            destroy() {
              if (timer) clearTimeout(timer);
            },
          };
        },
      }),
    ];
  },
});

/** Applies new settings or ignore lists: redraws now, then checks anything that's missing. */
export function setSpellOptions(editor: Editor, options: SpellOptions) {
  const { spelling } = editor.storage;
  if (spelling.options.language !== options.language) spelling.cache.clear();
  spelling.options = options;
  editor.view.dispatch(editor.state.tr.setMeta(key, { type: "redraw" } satisfies Meta));
}

/** The misspelled word at a position, including ignored ones. */
export function misspellingAt(editor: Editor, pos: number): Misspelling | null {
  const { options, cache } = editor.storage.spelling;
  if (!options.enabled) return null;
  // What's underlined counts, even if the paragraph has changed and is yet to be checked again.
  const [mark] = key.getState(editor.state)!.decorations.find(pos, pos);
  if (mark) return { from: mark.from, to: mark.to, word: editor.state.doc.textBetween(mark.from, mark.to, "\n", "\n"), ignored: false };

  let found: Misspelling | null = null;
  eachBlock(editor.state.doc, (text, start) => {
    if (found || pos < start || pos > start + text.length) return;
    const issue = relevant(text, cache.get(text)).find((i) => pos >= start + i.start && pos <= start + i.start + i.length);
    if (!issue) return;
    const word = issueWord(text, issue);
    found = { from: start + issue.start, to: start + issue.start + issue.length, word, ignored: options.ignored.has(wordKey(word)) };
  });
  return found;
}

/** Replaces a misspelled word, keeping its formatting. Does nothing if it has changed since. */
export function replaceWord(editor: Editor, { from, to, word }: Misspelling, replacement: string): boolean {
  const { state, view } = editor;
  if (to > state.doc.content.size || state.doc.textBetween(from, to, "\n", "\n") !== word) return false;
  const tr = state.tr.replaceWith(from, to, state.schema.text(replacement, state.doc.resolve(from + 1).marks()));
  tr.setSelection(TextSelection.create(tr.doc, from + replacement.length));
  view.dispatch(closeHistory(tr));
  view.focus();
  return true;
}
