import type { CSSProperties } from "react";
import { formatDate, relativeTime } from "../lib/format";
import type { Note } from "../types";
import { EditIcon, PinIcon, TrashIcon } from "./Icons";
import { ExportMenu } from "./ExportMenu";
import { MarkdownView } from "./MarkdownView";
import { TagBadge } from "./TagBadge";

interface Props {
  note: Note;
  onEdit: () => void;
  onTogglePin: () => void;
  onDelete: () => void;
  onTagClick: (tagId: string) => void;
  onToggleTask: (lineIndex: number) => void;
  /** Plays the exit animation (card is about to be removed). */
  leaving?: boolean;
  style?: CSSProperties;
}

export function NoteCard({ note, onEdit, onTogglePin, onDelete, onTagClick, onToggleTask, leaving, style }: Props) {
  const edited = note.updatedAt !== note.createdAt;
  return (
    <article
      style={style}
      className={`group relative flex flex-col rounded-2xl focus-within:z-10 hover:z-10 border bg-ink-50 p-4 shadow-[0_1px_2px_color-mix(in_srgb,var(--color-ink-900)_6%,transparent)] transition-[transform,box-shadow,border-color] duration-200 ease-out hover:-translate-y-0.5 hover:shadow-[0_14px_32px_-16px_color-mix(in_srgb,var(--color-ink-900)_45%,transparent)] dark:bg-ink-850 ${
        note.isPinned
          ? "border-accent-300/80 dark:border-accent-500/40"
          : "border-ink-200/80 hover:border-ink-300 dark:border-ink-700/70 dark:hover:border-ink-600"
      } ${leaving ? "anim-card-out" : "anim-card-in"}`}
    >
      {note.isPinned && (
        <span aria-hidden className="absolute inset-x-5 top-0 h-0.5 bg-gradient-to-r from-accent-500/0 via-accent-500 to-accent-500/0" />
      )}
      {note.title.trim() && (
        <h3 onClick={onEdit} className="mb-1 cursor-pointer truncate text-[15px] font-semibold text-ink-900 dark:text-ink-50" title={note.title}>
          {note.title}
        </h3>
      )}
      <div
        onClick={onEdit}
        title="Click to edit"
        className="-m-1 mb-2 max-h-56 flex-1 cursor-pointer overflow-hidden rounded p-1 text-ink-800 dark:text-ink-100"
      >
        <MarkdownView text={note.content} compact onToggleTask={onToggleTask} />
      </div>

      {note.tags.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-1">
          {note.tags.map((t) => (
            <TagBadge key={t.id} tag={t} onClick={() => onTagClick(t.id)} title={`Filter by ${t.name}`} />
          ))}
        </div>
      )}

      <footer className="flex items-center justify-between gap-2 border-t border-ink-100 pt-2 dark:border-ink-700/60">
        <div className="min-w-0 text-[11px] text-ink-500 dark:text-ink-400">
          <span title={`Created ${formatDate(note.createdAt)}`}>{formatDate(note.createdAt)}</span>
          {edited && (
            <span title={`Edited ${formatDate(note.updatedAt)}`}> · edited {relativeTime(note.updatedAt)}</span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={onTogglePin}
            aria-label={note.isPinned ? "Unpin note" : "Pin note"}
            aria-pressed={note.isPinned}
            title={note.isPinned ? "Unpin" : "Pin"}
            className={`icon-btn ${note.isPinned ? "text-accent-500" : "opacity-60 group-hover:opacity-100"}`}
          >
            <PinIcon key={String(note.isPinned)} className={note.isPinned ? "anim-pop" : undefined} fill={note.isPinned ? "currentColor" : "none"} />
          </button>
          <ExportMenu variant="icon" label="Export note" getNotes={() => [note]} className="opacity-60 group-hover:opacity-100 focus-within:opacity-100" />
          <button type="button" onClick={onEdit} aria-label="Edit note" title="Edit" className="icon-btn opacity-60 group-hover:opacity-100">
            <EditIcon />
          </button>
          <button
            type="button"
            onClick={onDelete}
            aria-label="Move note to Trash"
            title="Move to Trash"
            className="icon-btn opacity-60 group-hover:opacity-100 hover:text-red-600"
          >
            <TrashIcon />
          </button>
        </div>
      </footer>
    </article>
  );
}
