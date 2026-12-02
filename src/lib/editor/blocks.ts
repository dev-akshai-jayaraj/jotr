/**
 * Block formatting that follows the *lines* the user selected.
 *
 * Shift+Enter lines share one paragraph, so the editor's built-in commands would turn
 * four selected lines into one or two checkboxes. These commands first separate the
 * selected lines, so each becomes its own list item / heading, and leave the rest alone.
 */
import type { Editor } from "@tiptap/core";
import { Fragment, type Node, type ResolvedPos, type Schema } from "@tiptap/pm/model";
import { Selection, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { canSplit, findWrapping, liftTarget } from "@tiptap/pm/transform";

export type ListKind = "bulletList" | "orderedList" | "taskList";

const LISTS = ["bulletList", "orderedList", "taskList"];
const ITEMS = ["listItem", "taskItem"];
const CELLS = ["tableCell", "tableHeader"];
const isListNode = (n: Node) => LISTS.includes(n.type.name);
/** Text whose lines can be reformatted (not code). */
const isText = (n: Node) => n.type.name === "paragraph" || n.type.name === "heading";

const inside = ($pos: ResolvedPos, types: string[]) => {
  for (let d = $pos.depth; d > 0; d--) if (types.includes($pos.node(d).type.name)) return true;
  return false;
};
export const inTable = (state: EditorState) => inside(state.selection.$from, CELLS) || inside(state.selection.$to, CELLS);

// ---- selected lines ------------------------------------------------------

/** Consecutive lines of a text block; each selected line is a group of its own. */
interface LineGroup {
  content: Fragment;
  selected: boolean;
  /** Document positions of the group's text. */
  from: number;
  to: number;
}

interface Range {
  from: number;
  to: number;
}

function lineGroups(node: Node, pos: number, isSelected: (line: Range, blank: boolean) => boolean): LineGroup[] {
  const groups: LineGroup[] = [];
  const add = (start: number, end: number) => {
    const line = { from: pos + 1 + start, to: pos + 1 + end };
    const content = node.content.cut(start, end);
    const selected = isSelected(line, !content.size || !node.textBetween(start, end).trim());
    const prev = groups[groups.length - 1];
    if (prev && !selected && !prev.selected) {
      prev.content = node.content.cut(prev.from - pos - 1, end);
      prev.to = line.to;
    } else groups.push({ content, selected, ...line });
  };
  let start = 0;
  node.forEach((child, offset) => {
    if (child.type.name !== "hardBreak") return;
    add(start, offset);
    start = offset + child.nodeSize;
  });
  add(start, node.content.size);
  return groups;
}

/** Decides which lines count as selected. Blank ones only do if asked for, or when nothing else is selected. */
function lineSelector(doc: Node, { from, to }: Range, withBlank = false) {
  const touches = (l: Range) => (from === to ? l.from <= from && l.to >= to : l.from < to && l.to > from);
  const between = (l: Range) => l.from <= to && l.to >= from;
  if (withBlank) return (l: Range, blank: boolean) => touches(l) || (blank && l.from > from && l.to < to);
  let found = false;
  doc.nodesBetween(from, to, (node, pos) => {
    if (!isText(node)) return !node.isTextblock;
    for (const g of lineGroups(node, pos, (l, blank) => !blank && touches(l))) found ||= g.selected;
    return false;
  });
  return found ? (l: Range, blank: boolean) => !blank && touches(l) : between;
}

/** The innermost document or quote around the selection, and which of its children are selected. */
function selectedChildren(state: EditorState) {
  const { from, to, $from } = state.selection;
  let depth = $from.sharedDepth(to);
  while (depth > 0 && $from.node(depth).type.name !== "blockquote") {
    if (CELLS.includes($from.node(depth).type.name)) return null;
    depth--;
  }
  const parent = $from.node(depth);
  const base = $from.start(depth);
  let first = -1;
  let last = -1;
  parent.forEach((child, offset, i) => {
    const start = base + offset;
    if (start <= to && start + child.nodeSize >= from && !(start === to && from < to) && !(start + child.nodeSize === from && from < to)) {
      if (first < 0) first = i;
      last = i;
    }
  });
  return first < 0 ? null : { parent, base, first, last };
}

/** Replaces children `first..last` of a parent, then selects the same text as before. */
function replaceChildren(
  editor: Editor,
  where: { parent: Node; base: number; first: number; last: number },
  nodes: Node[],
  /** New text blocks holding the selected lines, with the positions their text had. */
  selected: { node: Node; from: number; to: number }[],
): boolean {
  const { parent, base, first, last } = where;
  if (!parent.canReplace(first, last + 1, Fragment.from(nodes))) return false;
  const { state } = editor;
  let start = base;
  for (let i = 0; i < first; i++) start += parent.child(i).nodeSize;
  let end = start;
  for (let i = first; i <= last; i++) end += parent.child(i).nodeSize;

  const tr = state.tr.replaceWith(start, end, nodes);
  const positions = new Map<Node, number>();
  tr.doc.descendants((node, pos) => {
    if (selected.some((s) => s.node === node)) positions.set(node, pos);
  });
  const place = (s: { node: Node; from: number; to: number }, at: number) =>
    positions.get(s.node)! + 1 + Math.max(0, Math.min(at, s.to) - s.from);
  const { anchor, head, from, to } = state.selection;
  const newFrom = place(selected[0], from);
  const newTo = place(selected[selected.length - 1], to);
  tr.setSelection(anchor <= head ? TextSelection.create(tr.doc, newFrom, newTo) : TextSelection.create(tr.doc, newTo, newFrom));
  editor.view.dispatch(tr.scrollIntoView());
  return true;
}

// ---- lists ---------------------------------------------------------------

/** One list item, or one block that isn't an item, in document order (like the Markdown itself). */
interface Entry {
  /** The item's text, or the block. Null when an item starts with a quote (its next entry). */
  node: Node | null;
  /** Set for list items. */
  kind: ListKind | null;
  /** List level of an item, or how many items a block is nested in. */
  level: number;
  checked: boolean;
  order: number;
  selected: Range | null;
}

function flatten(node: Node, pos: number, level: number, pick: ReturnType<typeof lineSelector>, out: Entry[]) {
  const plain = { kind: null, checked: false, order: 1, selected: null };
  const paragraph = node.type.schema.nodes.paragraph;

  /** Adds a text block line by line. `item` describes the list item it starts, if any. */
  const addText = (text: Node, textPos: number, depth: number, item?: Partial<Entry>) => {
    lineGroups(text, textPos, pick).forEach((g, i) => {
      const entry: Entry = {
        ...plain,
        node: g.selected ? paragraph.create(null, g.content) : text.type.create(text.attrs, g.content),
        level: depth,
        selected: g.selected ? { from: g.from, to: g.to } : null,
      };
      out.push(i === 0 && item ? { ...entry, ...item } : entry);
    });
  };

  if (!isListNode(node)) {
    if (isText(node)) addText(node, pos, level);
    else out.push({ ...plain, node, level });
    return;
  }
  node.forEach((item, itemOffset, index) => {
    const itemPos = pos + 1 + itemOffset;
    const info = {
      kind: node.type.name as ListKind,
      level,
      checked: Boolean(item.attrs.checked),
      order: (node.attrs.start ?? 1) + index,
    };
    item.forEach((child, offset, n) => {
      const childPos = itemPos + 1 + offset;
      if (n === 0 && isText(child)) addText(child, childPos, level + 1, info);
      else {
        if (n === 0) out.push({ ...plain, ...info, node: null });
        flatten(child, childPos, level + 1, pick, out);
      }
    });
  });
}

function build(schema: Schema, entries: Entry[], level = 0): Node[] {
  const out: Node[] = [];
  let i = 0;
  while (i < entries.length) {
    const first = entries[i];
    if (!first.kind) {
      out.push(first.node!);
      i++;
      continue;
    }
    const items: Node[] = [];
    while (i < entries.length && entries[i].kind === first.kind && entries[i].level === level) {
      const entry = entries[i++];
      const children: Entry[] = [];
      while (i < entries.length && entries[i].level > level) children.push(entries[i++]);
      const content = build(schema, children, level + 1);
      if (entry.node) content.unshift(entry.node);
      else if (content[0]?.type.name !== "blockquote") content.unshift(schema.nodes.paragraph.create());
      const task = first.kind === "taskList";
      items.push(schema.nodes[task ? "taskItem" : "listItem"].create(task ? { checked: entry.checked } : null, content));
    }
    out.push(schema.nodes[first.kind].create(first.kind === "orderedList" ? { start: first.order } : null, items));
  }
  return out;
}

/** Turns every selected line into an item of this kind of list, or back into text if they all are. */
export function toggleList(editor: Editor, kind: ListKind): boolean {
  const { state } = editor;
  const where = selectedChildren(state);
  if (!where) return false;
  const pick = lineSelector(state.doc, state.selection);

  const read = () => {
    const entries: Entry[] = [];
    where.parent.forEach((child, offset, i) => {
      if (i >= where.first && i <= where.last) flatten(child, where.base + offset, 0, pick, entries);
    });
    return entries;
  };
  let entries = read();
  let chosen = entries.filter((e) => e.selected);
  if (!chosen.length) return false;
  const turnOff = chosen.every((e) => e.kind === kind);

  if (!turnOff) {
    // Continue a list of the same kind right before or after the selection.
    const { parent } = where;
    if (where.first > 0 && parent.child(where.first - 1).type.name === kind) where.first--;
    if (where.last < parent.childCount - 1 && parent.child(where.last + 1).type.name === kind) where.last++;
    entries = read();
    chosen = entries.filter((e) => e.selected);
  }
  for (const e of chosen) {
    if (turnOff) {
      e.kind = null;
      e.level = 0;
    } else {
      if (!e.kind) e.level = Math.max(0, e.level - 1); // a second line in an item becomes the next item
      if (e.kind !== kind) e.order = 1;
      e.kind = kind;
    }
  }
  // Nothing may be nested deeper than the item before it allows.
  let open = -1;
  for (const e of entries) {
    e.level = Math.min(e.level, open + 1);
    if (e.kind) open = e.level;
    else if (e.level === 0) open = -1;
    else open = e.level - 1;
  }
  return replaceChildren(
    editor,
    where,
    build(state.schema, entries),
    chosen.map((e) => ({ node: e.node!, ...e.selected! })),
  );
}

// ---- headings & code -----------------------------------------------------

/**
 * Replaces the selected lines with what `convert` returns (one node per line, or a single
 * node for all of them). Returns null if the selection isn't made of plain text blocks.
 */
function convertLines(editor: Editor, convert: (lines: LineGroup[]) => Node[], withBlank = false): boolean | null {
  const { state } = editor;
  const where = selectedChildren(state);
  if (!where) return null;
  for (let i = where.first; i <= where.last; i++) if (!isText(where.parent.child(i))) return null;
  const pick = lineSelector(state.doc, state.selection, withBlank);
  const nodes: Node[] = [];
  const selected: { node: Node; from: number; to: number }[] = [];
  let run: LineGroup[] = [];
  const flush = () => {
    if (!run.length) return;
    const made = convert(run);
    if (made.length === run.length) made.forEach((node, i) => selected.push({ node, from: run[i].from, to: run[i].to }));
    else selected.push({ node: made[0], from: run[0].from, to: run[0].from + made[0].content.size });
    nodes.push(...made);
    run = [];
  };
  where.parent.forEach((child, offset, i) => {
    if (i < where.first || i > where.last) return;
    for (const g of lineGroups(child, where.base + offset, pick)) {
      if (g.selected) run.push(g);
      else {
        flush();
        nodes.push(child.type.create(child.attrs, g.content));
      }
    }
  });
  flush();
  return selected.length ? replaceChildren(editor, where, nodes, selected) : false;
}

/** Level 1–3, or 0 for normal text. Choosing a line's current level turns it back into text. */
export function setHeading(editor: Editor, level: 0 | 1 | 2 | 3): boolean {
  if (inTable(editor.state)) return false;
  const target = level && editor.isActive("heading", { level }) ? 0 : level;
  const { heading, paragraph } = editor.schema.nodes;
  const done = convertLines(editor, (lines) =>
    lines.map((l) => (target ? heading.create({ level: target }, l.content) : paragraph.create(null, l.content))),
  );
  if (done !== null) return done;
  return target ? editor.commands.setHeading({ level: target }) : editor.commands.setParagraph();
}

/** H button / Ctrl+Shift+H: text → H1 → H2 → H3 → text. */
export function cycleHeading(editor: Editor): boolean {
  const level = editor.isActive("heading") ? Number(editor.getAttributes("heading").level) : 0;
  return setHeading(editor, ((level + 1) % 4) as 0 | 1 | 2 | 3);
}

/** Puts all the selected lines in one code block (or turns a code block back into text). */
export function toggleCodeBlock(editor: Editor): boolean {
  if (inTable(editor.state)) return false;
  if (editor.isActive("codeBlock")) return editor.commands.toggleCodeBlock();
  const { schema } = editor;
  const done = convertLines(editor, (lines) => {
    const text = lines.map((l) => l.content.textBetween(0, l.content.size)).join("\n");
    return [schema.nodes.codeBlock.create(null, text ? schema.text(text) : null)];
  }, true);
  return done ?? editor.commands.toggleCodeBlock();
}

/** Removes text styles (links are kept) and turns headings back into normal text. */
export function clearFormatting(editor: Editor): boolean {
  const { bold, italic, strike, code } = editor.schema.marks;
  editor
    .chain()
    .command(({ tr }) => {
      for (const mark of [bold, italic, strike, code]) {
        if (tr.selection.empty) tr.removeStoredMark(mark);
        else tr.removeMark(tr.selection.from, tr.selection.to, mark);
      }
      return true;
    })
    .run();
  return editor.isActive("heading") ? setHeading(editor, 0) : true;
}

// ---- quote ---------------------------------------------------------------

/**
 * Splits the text block at `pos`, dropping the break or spaces between the two halves.
 * Returns the end of the first half and the start of the second, or null if one would be empty.
 */
function splitText(tr: Transaction, pos: number): { end: number; next: number } | null {
  const $pos = tr.doc.resolve(pos);
  const block = $pos.parent;
  if (!isText(block)) return null;
  const size = block.content.size;
  const blank = (a: number, b: number) => !block.textBetween(a, b, "", " ").trim();
  let before = $pos.parentOffset;
  let after = before;
  if (blank(0, before) || blank(after, size)) return null;
  while (blank(before - 1, before)) before--;
  while (blank(after, after + 1)) after++;
  const end = $pos.start() + before;
  tr.delete(end, $pos.start() + after).split(end);
  return { end, next: end + 2 };
}

/** Splits the list that starts or ends in the selection, so only the selected items are quoted. */
function splitList(tr: Transaction, pos: number, depth: number, side: "before" | "after") {
  const $pos = tr.doc.resolve(pos);
  const list = $pos.depth > depth + 1 ? $pos.node(depth + 1) : null;
  if (!list || !isListNode(list)) return;
  const index = $pos.index(depth + 1) + (side === "after" ? 1 : 0);
  if (index === 0 || index === list.childCount) return;
  const at = side === "after" ? $pos.after(depth + 2) : $pos.before(depth + 2);
  const attrs = list.type.name === "orderedList" ? { ...list.attrs, start: (list.attrs.start ?? 1) + index } : list.attrs;
  if (canSplit(tr.doc, at, 1, [{ type: list.type, attrs }])) tr.split(at, 1, [{ type: list.type, attrs }]);
}

/** Takes the selected blocks out of the innermost quote around them. */
function unquote(editor: Editor): boolean {
  const { tr, selection } = editor.state;
  const range = selection.$from.blockRange(selection.$to, (node) => node.type.name === "blockquote");
  const target = range && liftTarget(range);
  if (!range || target == null) return false;
  editor.view.dispatch(tr.lift(range, target).scrollIntoView());
  return true;
}

/** The selection without the blocks it only touches at its edge (e.g. after Shift+Down). */
function trimToText(state: EditorState): Range {
  let { from, to } = state.selection;
  const $to = state.doc.resolve(to);
  if (from < to && $to.depth && $to.parentOffset === 0) {
    const prev = Selection.findFrom(state.doc.resolve($to.before()), -1, true);
    if (prev && prev.to >= from) to = prev.to;
  }
  const $from = state.doc.resolve(from);
  if (from < to && $from.depth && $from.parentOffset === $from.parent.content.size) {
    const next = Selection.findFrom(state.doc.resolve($from.after()), 1, true);
    if (next && next.from <= to) from = next.from;
  }
  return { from, to };
}

/** Quotes exactly the selected text: the rest of its paragraph stays outside the quote. */
export function toggleQuote(editor: Editor): boolean {
  const { state } = editor;
  if (inTable(state)) return false;
  if (editor.isActive("blockquote")) return unquote(editor);

  const tr = state.tr;
  let { from, to } = trimToText(state);
  if (state.doc.textBetween(from, to, " ", " ").trim()) {
    const tail = splitText(tr, to);
    if (tail) to = tail.end;
    const steps = tr.steps.length;
    const head = splitText(tr, from);
    if (head) {
      from = head.next;
      to = tr.mapping.slice(steps).map(to);
    }
  }

  const holdsQuotes = (node: Node) => ["doc", "blockquote", ...ITEMS].includes(node.type.name);
  const range = () => tr.doc.resolve(from).blockRange(tr.doc.resolve(to), holdsQuotes);
  const depth = range()?.depth;
  if (depth === undefined) return false;
  splitList(tr, to, depth, "after");
  const steps = tr.steps.length;
  splitList(tr, from, depth, "before");
  [from, to] = [from, to].map((pos) => tr.mapping.slice(steps).map(pos));

  const target = range();
  const wrapping = target && findWrapping(target, state.schema.nodes.blockquote);
  if (!wrapping) return false;
  tr.wrap(target, wrapping);
  [from, to] = [from, to].map((pos) => pos + wrapping.length);
  tr.setSelection(TextSelection.between(tr.doc.resolve(from), tr.doc.resolve(to)));
  editor.view.dispatch(tr.scrollIntoView());
  return true;
}
