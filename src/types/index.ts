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
  updatedAt: string;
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
  /** First-run tour finished or skipped. */
  onboarded: boolean;
  /** Colour profile id (see lib/palettes.ts). */
  palette: string;
}

export interface BackupInfo {
  name: string;
  sizeBytes: number;
  createdAt: string;
}

export type DashboardView = "notes" | "tags" | "settings";
