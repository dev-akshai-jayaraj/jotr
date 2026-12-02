import { invoke } from "@tauri-apps/api/core";
import type { Editable } from "../lib/noteSession";
import type { Note, NoteFilter } from "../types";

/** Exact text of AppError::Conflict (src-tauri/src/error.rs). */
const CONFLICT = "This note was changed in another window.";
export const isConflict = (e: unknown) => e === CONFLICT;
/** AppError::NotFound. */
export const isMissing = (e: unknown) => typeof e === "string" && e.startsWith("The note was not found.");

export const noteService = {
  list: (filter: NoteFilter) => invoke<Note[]>("list_notes", { filter }),
  get: (id: string) => invoke<Note>("get_note", { id }),
  create: (note: Editable, ignoredWords: string[] = []) => invoke<Note>("create_note", { ...note, ignoredWords }),
  /** `expected`: the `updatedAt` of the version being changed. Fails with a conflict if it's no longer the latest. */
  update: (id: string, note: Editable, expected?: string) => invoke<Note>("update_note", { id, ...note, expected }),
  setPinned: (id: string, pinned: boolean) => invoke<void>("set_note_pinned", { id, pinned }),
  trash: (id: string) => invoke<void>("trash_note", { id }),
  listTrash: () => invoke<Note[]>("list_trash"),
  restore: (id: string) => invoke<void>("restore_note", { id }),
  deleteForever: (id: string) => invoke<void>("delete_note_forever", { id }),
  emptyTrash: () => invoke<void>("empty_trash"),
};
