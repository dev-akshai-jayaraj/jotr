import { useCallback, useEffect, useState } from "react";
import { AlertIcon, TrashIcon } from "../components/Icons";
import { MarkdownView } from "../components/MarkdownView";
import { ConfirmDialog } from "../components/Modal";
import { showToast } from "../components/Overlays";
import { TagBadge } from "../components/TagBadge";
import { useRefreshOnShow } from "../hooks/useRefreshOnShow";
import { useTauriEvent } from "../hooks/useTauriEvent";
import { formatDate, relativeTime } from "../lib/format";
import { noteName } from "../lib/markdown";
import { noteService } from "../services/noteService";
import { errorMessage } from "../services/settingsService";
import type { Note } from "../types";

/** Deleted notes. They stay here until they're restored or deleted for good. */
export function TrashPage() {
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Waiting for confirmation: one note, or everything. */
  const [deleting, setDeleting] = useState<Note | "all" | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setNotes(await noteService.listTrash());
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);
  useEffect(() => void load(), [load]);
  useTauriEvent("notes-changed", () => void load());
  useRefreshOnShow(() => void load());

  const run = async (action: () => Promise<void>, message: string) => {
    setBusy(true);
    try {
      await action();
      showToast(message);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      setDeleting(null);
    }
  };

  const confirmDelete = () => {
    if (deleting === "all") void run(noteService.emptyTrash, "Trash emptied");
    else if (deleting) void run(() => noteService.deleteForever(deleting.id), "Note deleted");
  };

  return (
    <div className="mx-auto max-w-3xl px-8 py-7">
      <div className="mb-5 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Trash</h1>
          <p className="mt-1 text-sm text-ink-500">Deleted notes stay here until you restore them or delete them for good.</p>
        </div>
        {notes && notes.length > 0 && (
          <button type="button" className="btn-secondary shrink-0" disabled={busy} onClick={() => setDeleting("all")}>
            Empty Trash
          </button>
        )}
      </div>

      {error && (
        <p role="alert" className="mb-4 flex items-center gap-2 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
          <AlertIcon className="shrink-0" /> {error}
        </p>
      )}

      {notes?.length === 0 && (
        <div className="anim-view-in py-20 text-center text-ink-500">
          <TrashIcon width={28} height={28} className="mx-auto mb-3 opacity-60" />
          <p className="font-medium">Trash is empty</p>
        </div>
      )}

      <ul className="space-y-3">
        {notes?.map((n) => (
          <li key={n.id} className="card p-4!">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold">{noteName(n)}</h2>
                <p className="text-xs text-ink-500" title={n.deletedAt ? formatDate(n.deletedAt) : undefined}>
                  Deleted {n.deletedAt && relativeTime(n.deletedAt)}
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                <button type="button" className="btn-secondary" disabled={busy} onClick={() => void run(() => noteService.restore(n.id), "Note restored")}>
                  Restore
                </button>
                <button type="button" className="btn-ghost text-red-600! dark:text-red-400!" disabled={busy} onClick={() => setDeleting(n)}>
                  Delete
                </button>
              </div>
            </div>
            <div className="mt-2 max-h-40 overflow-hidden">
              <MarkdownView text={n.content} compact />
            </div>
            {n.tags.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1">
                {n.tags.map((t) => (
                  <TagBadge key={t.id} tag={t} />
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>

      <ConfirmDialog
        open={deleting !== null}
        title={deleting === "all" ? "Empty Trash?" : "Delete this note for good?"}
        message={
          deleting === "all"
            ? `${notes?.length === 1 ? "The note" : `All ${notes?.length ?? ""} notes`} in Trash will be permanently deleted. This can't be undone.`
            : "The note will be permanently deleted. This can't be undone."
        }
        confirmLabel={deleting === "all" ? "Empty Trash" : "Delete for good"}
        danger
        busy={busy}
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}
