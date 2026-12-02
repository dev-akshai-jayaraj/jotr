export interface Tag {
  id: string;
  name: string;
  color: string;
  createdAt: string;
}

export interface TagWithCount extends Tag {
  noteCount: number;
}

export interface Note {
  id: string;
  /** User-given name; empty = derived from the first line. */
  title: string;
  content: string;
  isPinned: boolean;
  createdAt: string;
  /** Changes with every edit, so it also identifies a version of the note. */
  updatedAt: string;
  /** Set while the note is in Trash. */
  deletedAt: string | null;
  tags: Tag[];
}

export type SortOrder = "newest" | "oldest" | "updated";

export interface NoteFilter {
  query: string;
  tagIds: string[];
  matchAll: boolean;
  sort: SortOrder;
}

export type Theme = "system" | "light" | "dark";
export type CaptureBehavior = "close" | "clear";

export interface Settings {
  shortcut: string;
  activeShortcut: string | null;
  shortcutError: string | null;
  usingFallback: boolean;
  autostart: boolean;
  theme: Theme;
  captureBehavior: CaptureBehavior;
  dataDir: string;
  /** Not the installed app: a development build, or one using another notes folder. */
  development: boolean;
  /** First-run tour finished or skipped. */
  onboarded: boolean;
  /** Colour profile id (see lib/palettes.ts). */
  palette: string;
  autosave: boolean;
  spellcheck: boolean;
  autocorrect: boolean;
  /** "auto" or a language tag such as "en-GB". */
  spellLanguage: string;
}

/** On/off settings (SWITCHES in services/settings.rs). */
export type Switch = "autosave" | "spellcheck" | "autocorrect";

export interface BackupInfo {
  name: string;
  sizeBytes: number;
  createdAt: string;
}

export type DashboardView = "notes" | "tags" | "trash" | "settings";
