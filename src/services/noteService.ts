import { invoke } from "@tauri-apps/api/core";
import type { Note, NoteFilter } from "../types";

export const noteService = {
  list: (filter: NoteFilter) => invoke<Note[]>("list_notes", { filter }),
  create: (title: string, content: string, tagIds: string[]) => invoke<Note>("create_note", { title, content, tagIds }),
  update: (id: string, title: string, content: string, tagIds: string[]) =>
    invoke<Note>("update_note", { id, title, content, tagIds }),
  setPinned: (id: string, pinned: boolean) => invoke<void>("set_note_pinned", { id, pinned }),
  remove: (id: string) => invoke<void>("delete_note", { id }),
};
