import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Note } from "../types";
import { AUTOSAVE_DELAY, NoteSession, type Editable } from "./noteSession";

const CONFLICT = "conflict";
const MISSING = "missing";

/** A tiny database with the same rules as the real one. Saves wait until `finish()`. */
class FakeDb {
  note: Note;
  saves: string[] = [];
  waiting: (() => void)[] = [];
  manual = false;
  fail: string | null = null;

  constructor(content: string) {
    this.note = { id: "n", title: "", content, isPinned: false, createdAt: "v0", updatedAt: "v0", deletedAt: null, tags: [] };
  }
  /** A change made in the other window. */
  edit(content: string) {
    this.note = { ...this.note, content, updatedAt: `${this.note.updatedAt}+` };
  }
  load = async () => {
    if (this.note.deletedAt) throw MISSING;
    return this.note;
  };
  save = async (_id: string, value: Editable, expected: string | undefined) => {
    this.saves.push(value.content);
    if (this.manual) await new Promise<void>((r) => this.waiting.push(r));
    if (this.fail) throw this.fail;
    if (this.note.deletedAt) throw MISSING;
    if (expected !== undefined && expected !== this.note.updatedAt) throw CONFLICT;
    this.note = {
      ...this.note,
      title: value.title.trim(),
      content: value.content.trim(),
      updatedAt: `${this.note.updatedAt}.`,
      tags: value.tagIds.map((id) => ({ id, name: id, color: "#000000", createdAt: "" })),
    };
    return this.note;
  };
  async finish() {
    this.waiting.shift()!();
    await vi.advanceTimersByTimeAsync(0);
  }
}

let db: FakeDb;
let autosave: boolean;
let session: NoteSession;
const type = (content: string) => session.change((v) => ({ ...v, content }));
const pause = () => vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY);

beforeEach(() => {
  vi.useFakeTimers();
  db = new FakeDb("one");
  autosave = true;
  session = new NoteSession(
    db.note,
    { load: db.load, save: db.save, isConflict: (e) => e === CONFLICT, isMissing: (e) => e === MISSING, message: String },
    () => autosave,
  );
});

describe("auto-save", () => {
  it("saves once, after a pause in typing", async () => {
    type("a");
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY - 1);
    type("ab");
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY - 1);
    expect(db.saves).toEqual([]);
    await pause();
    expect(db.saves).toEqual(["ab"]);
    expect(session.getState()).toMatchObject({ dirty: false, saving: false, problem: null });
  });

  it("does nothing when it's off, or when there's nothing to save", async () => {
    autosave = false;
    type("a");
    await pause();
    expect(db.saves).toEqual([]);
    autosave = true;
    type("one");
    await pause();
    expect(db.saves).toEqual([]);
  });

  it("keeps and saves text typed during a save", async () => {
    db.manual = true;
    type("a");
    await pause();
    type("ab");
    await pause(); // the next save is due while the first is still running
    expect(db.saves).toEqual(["a"]);
    await db.finish();
    expect(session.getState().value.content).toBe("ab");
    await db.finish();
    expect(db.saves).toEqual(["a", "ab"]);
    expect(db.note.content).toBe("ab");
    expect(session.getState().dirty).toBe(false);
  });

  it("never runs two saves at once, however many callers there are", async () => {
    db.manual = true;
    type("a");
    const results = Promise.all([session.flush(), session.flush(), session.flush()]);
    await vi.advanceTimersByTimeAsync(0);
    expect(db.waiting).toHaveLength(1);
    await db.finish();
    expect(await results).toEqual([true, true, true]);
    expect(db.saves).toEqual(["a"]);
  });

  it("doesn't take away a space typed at the end of the name", async () => {
    session.change((v) => ({ ...v, title: "My " }));
    await pause();
    expect(db.note.title).toBe("My");
    expect(session.getState()).toMatchObject({ value: { title: "My " }, dirty: false });
  });

  it("keeps the text after a failure, and tries again", async () => {
    db.fail = "disk full";
    type("a");
    await pause();
    expect(session.getState()).toMatchObject({ value: { content: "a" }, dirty: true, problem: { kind: "error", message: "disk full" } });
    expect(await session.flush()).toBe(false);
    db.fail = null;
    type("ab");
    expect(session.getState().problem).toBeNull();
    await pause();
    expect(db.note.content).toBe("ab");
  });

  it("never replaces a note with nothing", async () => {
    type("  ");
    expect(await session.flush()).toBe(false);
    expect(session.getState().problem).toEqual({ kind: "empty" });
    expect(db.note.content).toBe("one");
  });

  it("stops once closed, e.g. in Trash", async () => {
    type("a");
    session.close();
    await pause();
    expect(await session.flush()).toBe(true);
    expect(db.saves).toEqual([]);
    session.reopen(); // moving it to Trash failed
    await pause();
    expect(db.saves).toEqual(["a"]);
  });
});

describe("changes in the other window", () => {
  it("are shown when nothing was changed here", async () => {
    db.edit("two");
    await session.refresh();
    expect(session.getState()).toMatchObject({ value: { content: "two" }, dirty: false, changed: false, problem: null });
  });

  it.each(["refresh", "flush"] as const)("never get overwritten without asking (found by %s)", async (how) => {
    type("mine");
    db.edit("theirs");
    await session[how]();
    expect(session.getState()).toMatchObject({ value: { content: "mine" }, problem: { kind: "conflict" } });
    type("mine!");
    await pause();
    expect(session.getState().problem).toEqual({ kind: "conflict" });
    expect(await session.flush()).toBe(false);
    expect(db.note.content).toBe("theirs");
  });

  it("can be replaced or used, as the user chooses", async () => {
    type("mine");
    db.edit("theirs");
    await session.flush();
    expect(await session.keepMine()).toBe(true);
    expect(db.note.content).toBe("mine");
    type("mine again");
    db.edit("theirs again");
    await session.flush();
    await session.useLatest();
    expect(session.getState()).toMatchObject({ value: { content: "theirs again" }, dirty: false, problem: null });
    type("more");
    await pause();
    expect(db.note.content).toBe("more");
  });

  it("aren't confused with our own saves", async () => {
    db.manual = true;
    type("a");
    const saved = session.flush();
    const refreshed = session.refresh(); // our own save announces a change
    type("ab");
    await db.finish();
    expect(session.getState()).toMatchObject({ value: { content: "ab" }, problem: null });
    await db.finish();
    expect(await saved).toBe(true);
    await refreshed;
    expect(session.getState()).toMatchObject({ value: { content: "ab" }, dirty: false, problem: null });
  });

  it("ignore an answer that a save has made out of date", async () => {
    const old = db.note;
    let answer!: (n: Note) => void;
    const load = vi.spyOn(session["backend"], "load").mockImplementationOnce(() => new Promise((r) => (answer = r)));
    const refreshed = session.refresh();
    type("a");
    await session.flush();
    answer(old);
    await refreshed;
    expect(load).toHaveBeenCalledTimes(2);
    expect(session.getState()).toMatchObject({ value: { content: "a" }, problem: null });
  });

  it("keep the text if the note was deleted", async () => {
    type("mine");
    db.note = { ...db.note, deletedAt: "now" };
    await session.refresh();
    expect(session.getState()).toMatchObject({ value: { content: "mine" }, dirty: true, problem: { kind: "gone" } });
    await pause();
    expect(db.saves).toEqual([]);
  });

  it("remove a deleted tag without saving or reverting it back", async () => {
    session.change((v) => ({ ...v, tagIds: ["x", "y"] }));
    await pause();
    db.note = { ...db.note, tags: db.note.tags.filter((t) => t.id !== "x") };
    await session.refresh();
    expect(session.getState()).toMatchObject({ value: { tagIds: ["y"] }, dirty: false, problem: null });
  });
});

it("reverts to the note as it was opened, and saves that", async () => {
  type("a");
  await pause();
  type("ab");
  await pause();
  expect(session.getState().changed).toBe(true);
  session.revert();
  expect(session.getState()).toMatchObject({ value: { content: "one" }, changed: false });
  await pause();
  expect(db.note.content).toBe("one");
});
