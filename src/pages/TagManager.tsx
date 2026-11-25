import { useState, type FormEvent } from "react";
import { ColorPicker } from "../components/ColorPicker";
import { EditIcon, PlusIcon, TrashIcon } from "../components/Icons";
import { ConfirmDialog } from "../components/Modal";
import { TagBadge } from "../components/TagBadge";
import { useTags } from "../hooks/useTags";
import { isValidHex, PRESET_COLORS } from "../lib/format";
import { errorMessage } from "../services/settingsService";
import { tagService } from "../services/tagService";
import type { TagWithCount } from "../types";

function TagForm({
  initialName = "",
  initialColor = PRESET_COLORS[0],
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initialName?: string;
  initialColor?: string;
  submitLabel: string;
  onSubmit: (name: string, color: string) => Promise<void>;
  onCancel?: () => void;
}) {
  const [name, setName] = useState(initialName);
  const [color, setColor] = useState(initialColor);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError("Tag name cannot be empty.");
    if (!isValidHex(color)) return setError("Pick a valid color like #3B82F6.");
    setBusy(true);
    try {
      await onSubmit(name.trim(), color);
      setError(null);
      if (!onCancel) {
        setName("");
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} onKeyDown={(e) => e.key === "Escape" && onCancel?.()} className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Tag name"
          aria-label="Tag name"
          maxLength={32}
          autoFocus={Boolean(onCancel)}
          className="input w-56"
        />
        <TagBadge tag={{ id: "preview", name: name.trim() || "Preview", color: isValidHex(color) ? color : "#64748B", createdAt: "" }} />
      </div>
      <ColorPicker value={color} onChange={setColor} />
      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" className="btn-primary" disabled={busy}>
          {!onCancel && <PlusIcon width={14} height={14} />} {submitLabel}
        </button>
        {onCancel && (
          <button type="button" className="btn-secondary" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

export function TagManager() {
  const { tags, error, loaded } = useTags();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<TagWithCount | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const confirmDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await tagService.remove(deleting.id);
      setDeleting(null);
      setDeleteError(null);
    } catch (e) {
      setDeleteError(errorMessage(e));
      setDeleting(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-8 py-7">
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Tags</h1>
      <p className="mb-6 text-sm text-ink-500">Organize notes with colored tags. Deleting a tag never deletes notes.</p>

      <section className="card mb-6">
        <h2 className="mb-3 text-sm font-semibold">New tag</h2>
        <TagForm submitLabel="Add tag" onSubmit={async (name, color) => void (await tagService.create(name, color))} />
      </section>

      {(error || deleteError) && (
        <p role="alert" className="mb-4 text-sm text-red-600 dark:text-red-400">
          {error || deleteError}
        </p>
      )}

      <section className="card divide-y divide-ink-100 p-0! dark:divide-ink-800">
        {loaded && tags.length === 0 && <p className="p-6 text-center text-sm text-ink-500">No tags yet. Add one above.</p>}
        {tags.map((tag) => (
          <div key={tag.id} className="anim-card-in px-4 py-3 transition-colors duration-150 hover:bg-ink-100/50 dark:hover:bg-ink-800/40">
            {editingId === tag.id ? (
              <TagForm
                initialName={tag.name}
                initialColor={tag.color}
                submitLabel="Save"
                onSubmit={async (name, color) => {
                  await tagService.update(tag.id, name, color);
                  setEditingId(null);
                }}
                onCancel={() => setEditingId(null)}
              />
            ) : (
              <div className="flex items-center gap-3">
                <TagBadge tag={tag} />
                <span className="font-mono text-xs text-ink-400">{tag.color}</span>
                <span className="ml-auto text-xs text-ink-500">
                  {tag.noteCount} note{tag.noteCount === 1 ? "" : "s"}
                </span>
                <button type="button" className="icon-btn" aria-label={`Edit ${tag.name}`} title="Edit" onClick={() => setEditingId(tag.id)}>
                  <EditIcon />
                </button>
                <button
                  type="button"
                  className="icon-btn hover:text-red-600"
                  aria-label={`Delete ${tag.name}`}
                  title="Delete"
                  onClick={() => setDeleting(tag)}
                >
                  <TrashIcon />
                </button>
              </div>
            )}
          </div>
        ))}
      </section>

      <ConfirmDialog
        open={deleting !== null}
        title={`Delete "${deleting?.name}"?`}
        message={
          deleting && deleting.noteCount > 0
            ? `The tag will be removed from ${deleting.noteCount} note${deleting.noteCount === 1 ? "" : "s"}. The notes themselves are kept.`
            : "This tag isn't used by any notes."
        }
        confirmLabel="Delete tag"
        danger
        busy={busy}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}
