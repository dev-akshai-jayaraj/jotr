import { invoke } from "@tauri-apps/api/core";

/** A misspelled word. `replacement` is set when Windows would correct it by itself. */
export interface SpellIssue {
  start: number;
  length: number;
  replacement: string | null;
}

export interface SpellStatus {
  languages: string[];
  /** Language in use; null if spell checking isn't available. */
  language: string | null;
}

export interface IgnoredWords {
  /** Ignored in every note. */
  all: string[];
  /** Ignored in the requested note. */
  note: string[];
}

export const spellService = {
  status: () => invoke<SpellStatus>("spell_status"),
  check: (texts: string[]) => invoke<SpellIssue[][]>("spell_check", { texts }),
  suggest: (word: string) => invoke<string[]>("spell_suggest", { word }),
  ignored: (noteId: string | null) => invoke<IgnoredWords>("list_ignored_words", { noteId }),
  /** Ignores a word in one note, or in every note (null). */
  ignore: (word: string, noteId: string | null) => invoke<void>("add_ignored_word", { word, noteId }),
  stopIgnoring: (word: string, noteId: string | null) => invoke<void>("remove_ignored_word", { word, noteId }),
};
