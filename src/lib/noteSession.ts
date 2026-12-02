/**
 * Editing one saved note: keeps the user's text, saves it in the background and
 * notices when the note changes or disappears elsewhere.
 *
 *  - Typing is never blocked or undone by a save: only the text that was sent counts
 *    as saved, so anything typed meanwhile is saved next.
 *  - Saves run one at a time.
 *  - Each save names the version it was based on. If the note changed in the other
 *    window, nothing is overwritten until the user picks a version.
 */
import type { Note } from "../types";

export interface Editable {
  title: string;
  content: string;
  tagIds: string[];
}

export const toEditable = (n: Note): Editable => ({ title: n.title, content: n.content, tagIds: n.tags.map((t) => t.id) });

/** Compares the way notes are stored: without spaces around the text, tags in any order. */
const same = (a: Editable, b: Editable) =>
  a.title.trim() === b.title.trim() && a.content.trim() === b.content.trim() && [...a.tagIds].sort().join() === [...b.tagIds].sort().join();

export type Problem =
  | { kind: "empty" }
  /** The note was changed elsewhere while this one has unsaved changes. */
  | { kind: "conflict" }
  /** The note was deleted elsewhere. */
  | { kind: "gone" }
  | { kind: "error"; message: string };

export interface SessionState {
  value: Editable;
  /** The stored note as last seen. */
  note: Note;
  dirty: boolean;
  saving: boolean;
  problem: Problem | null;
  /** The text differs from what it was when the note was opened. */
  changed: boolean;
}

export interface SessionBackend {
  load: (id: string) => Promise<Note>;
  /** `expected` is the version (`updatedAt`) to replace; undefined replaces any version. */
  save: (id: string, value: Editable, expected: string | undefined) => Promise<Note>;
  isConflict: (error: unknown) => boolean;
  isMissing: (error: unknown) => boolean;
  message: (error: unknown) => string;
}

export const AUTOSAVE_DELAY = 1000;

export class NoteSession {
  readonly id: string;
  private state: SessionState;
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<boolean> | null = null;
  private closed = false;
  /** What the database holds, in the form it was sent. */
  private saved: Editable;
  /** For "Revert changes". */
  private original: Editable;

  constructor(
    note: Note,
    private backend: SessionBackend,
    private autosave: () => boolean,
  ) {
    this.id = note.id;
    this.saved = this.original = toEditable(note);
    this.state = { value: this.saved, note, dirty: false, saving: false, problem: null, changed: false };
  }

  // For useSyncExternalStore.
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  getState = () => this.state;

  private set(patch: Partial<SessionState>) {
    const next = { ...this.state, ...patch };
    next.dirty = !same(next.value, this.saved);
    next.changed = !same(next.value, this.original);
    this.state = next;
    this.listeners.forEach((l) => l());
  }

  private cancelTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** Saves after a pause in typing (if auto-save is on). */
  schedule() {
    this.cancelTimer();
    const kind = this.state.problem?.kind;
    if (this.closed || !this.autosave() || !this.state.dirty || kind === "conflict" || kind === "gone") return;
    this.timer = setTimeout(() => void this.flush(), AUTOSAVE_DELAY);
  }

  change(update: (value: Editable) => Editable) {
    // Typing clears a message about an earlier failure; a conflict needs a decision.
    const kind = this.state.problem?.kind;
    this.set({ value: update(this.state.value), problem: kind === "conflict" || kind === "gone" ? this.state.problem : null });
    this.schedule();
  }

  /** Saves everything now. True once nothing is left to save. */
  async flush(): Promise<boolean> {
    this.cancelTimer();
    for (;;) {
      if (this.running) await this.running;
      if (this.closed || !this.state.dirty) return true;
      const kind = this.state.problem?.kind;
      if (kind === "conflict" || kind === "gone") return false;
      if (this.running) continue; // another caller was first
      if (!(await this.saveOnce(this.state.note.updatedAt))) return false;
    }
  }

  private saveOnce(expected: string | undefined): Promise<boolean> {
    const value = this.state.value;
    if (!value.content.trim()) {
      this.set({ problem: { kind: "empty" } });
      return Promise.resolve(false);
    }
    const run = async () => {
      try {
        const note = await this.backend.save(this.id, value, expected);
        this.saved = value;
        this.set({ note, saving: false, problem: null });
        return true;
      } catch (e) {
        const problem: Problem = this.backend.isConflict(e)
          ? { kind: "conflict" }
          : this.backend.isMissing(e)
            ? { kind: "gone" }
            : { kind: "error", message: this.backend.message(e) };
        this.set({ saving: false, problem });
        return false;
      } finally {
        this.running = null;
      }
    };
    this.set({ saving: true });
    return (this.running = run());
  }

  /** Looks for changes made elsewhere. Call when notes have changed. */
  async refresh(): Promise<void> {
    for (;;) {
      if (this.running) await this.running;
      if (this.closed) return;
      const before = this.state.note;
      let note: Note | null;
      try {
        note = await this.backend.load(this.id);
      } catch (e) {
        if (!this.backend.isMissing(e)) return; // try again on the next change
        note = null;
      }
      if (this.closed) return;
      // A save happened while loading, so this answer may be out of date.
      if (this.running || this.state.note !== before) continue;
      if (!note || note.deletedAt) this.set({ problem: { kind: "gone" } });
      else this.receive(note);
      return;
    }
  }

  private receive(note: Note) {
    const { value, dirty, problem, note: known } = this.state;
    const incoming = toEditable(note);
    if (note.updatedAt === known.updatedAt) {
      // Same text, but a tag may have been deleted: drop it here too.
      const removed = this.saved.tagIds.filter((id) => !incoming.tagIds.includes(id));
      const prune = (v: Editable) => ({ ...v, tagIds: v.tagIds.filter((id) => !removed.includes(id)) });
      if (removed.length) {
        this.saved = prune(this.saved);
        this.original = prune(this.original);
      }
      this.set({ note, value: removed.length ? prune(value) : value, problem: problem?.kind === "gone" ? null : problem });
    } else if (dirty && !same(value, incoming)) {
      this.cancelTimer();
      this.set({ problem: { kind: "conflict" } });
    } else this.adopt(note);
  }

  /** Shows the stored note, replacing the text here. */
  private adopt(note: Note) {
    this.cancelTimer();
    this.saved = this.original = toEditable(note);
    this.set({ note, value: this.saved, problem: null });
  }

  /** Conflict: drop the changes made here and show the stored note. */
  async useLatest(): Promise<void> {
    try {
      this.adopt(await this.backend.load(this.id));
    } catch (e) {
      this.set({ problem: this.backend.isMissing(e) ? { kind: "gone" } : { kind: "error", message: this.backend.message(e) } });
    }
  }

  /** Conflict: replace the stored note with the text here. */
  async keepMine(): Promise<boolean> {
    if (this.running) await this.running;
    return (await this.saveOnce(undefined)) && this.flush();
  }

  /** Goes back to the note as it was when it was opened. */
  revert() {
    this.change(() => this.original);
  }

  /** Stops saving and looking for changes, e.g. while the note is moved to Trash. */
  close() {
    this.closed = true;
    this.cancelTimer();
  }

  /** Continues after close(), e.g. because the note couldn't be moved. */
  reopen() {
    this.closed = false;
    this.schedule();
  }
}
