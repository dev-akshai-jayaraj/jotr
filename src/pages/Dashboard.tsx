import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Editor } from "@tiptap/core";
import { RichEditor } from "../components/RichEditor";
import { RichToolbar, type RichToolbarHandle } from "../components/RichToolbar";
import { noteName, noteTitle, toggleTaskAt } from "../lib/markdown";
import { toEditable } from "../lib/noteSession";
import { AlertIcon, NotesIcon, PinIcon, PlusIcon, SettingsIcon, TagIcon, TrashIcon } from "../components/Icons";
import { showToast } from "../components/Overlays";
import { SessionProblem } from "../components/SessionProblem";
import { AppTour } from "../components/AppTour";
import { JotrMark } from "../components/JotrMark";
import { ExportMenu } from "../components/ExportMenu";
import { ConfirmDialog, Modal } from "../components/Modal";
import { NoteCard } from "../components/NoteCard";
import { SearchBar } from "../components/SearchBar";
import { TagSelector } from "../components/TagSelector";
import { useNoteSession } from "../hooks/useNoteSession";
import { useRefreshOnShow } from "../hooks/useRefreshOnShow";
import { useSettings } from "../hooks/useSettings";
import { useTags } from "../hooks/useTags";
import { useTauriEvent } from "../hooks/useTauriEvent";
import { displayShortcut, hexToRgba } from "../lib/format";
import { noteService } from "../services/noteService";
import { errorMessage, settingsService, windowService } from "../services/settingsService";
import type { DashboardView, Note, SortOrder } from "../types";
import { SettingsPage } from "./Settings";
import { TagManager } from "./TagManager";
import { TrashPage } from "./Trash";

const NAV: { id: DashboardView; label: string; icon: typeof NotesIcon }[] = [
  { id: "notes", label: "Notes", icon: NotesIcon },
  { id: "tags", label: "Tags", icon: TagIcon },
  { id: "trash", label: "Trash", icon: TrashIcon },
  { id: "settings", label: "Settings", icon: SettingsIcon },
];

export function Dashboard() {
  const [view, setView] = useState<DashboardView>("notes");
  /** Changes on every tab click, so even the current tab loads its data again. */
  const [visit, setVisit] = useState(0);
  const open = (v: DashboardView) => {
    setView(v);
    setVisit((n) => n + 1);
  };
  const { settings, setSettings } = useSettings();

  useTauriEvent<DashboardView>("dashboard:navigate", (v) => {
    if (NAV.some((n) => n.id === v)) open(v);
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        void windowService.openCapture();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // First-run tour. Hidden locally right away so a failed save can't trap the user in it.
  const [tourHidden, setTourHidden] = useState(false);
  useEffect(() => {
    if (settings && !settings.onboarded) setTourHidden(false); // replay requested
  }, [settings?.onboarded]); // eslint-disable-line react-hooks/exhaustive-deps
  const finishTour = async (tryIt: boolean, autostart: boolean | null) => {
    setTourHidden(true);
    open("notes");
    if (autostart !== null && settings && autostart !== settings.autostart) {
      try {
        setSettings(await settingsService.setAutostart(autostart));
      } catch {
        /* still adjustable in Settings */
      }
    }
    try {
      setSettings(await settingsService.setOnboarded(true));
    } catch {
      /* the tour will simply show again next launch */
    }
    if (tryIt) void windowService.openCapture();
  };

  return (
    <div className="flex h-screen text-ink-900 dark:text-ink-100">
      <nav aria-label="Main" className="on-plum relative flex w-56 shrink-0 flex-col px-3 py-5 shadow-[4px_0_24px_-12px_color-mix(in_srgb,var(--color-ink-900)_50%,transparent)]">
        <div className="mb-7 flex items-center gap-2.5 px-2">
          <JotrMark size={28} className="shrink-0 drop-shadow-sm" />
          <span className="text-[15px] font-semibold tracking-tight">Jotr</span>
        </div>
        {settings?.development && (
          <p
            className="-mt-4 mb-5 rounded-md bg-amber-400 px-2 py-1 text-[11px] leading-snug font-semibold text-ink-950"
            title={settings.dataDir}
          >
            Development build. Its notes are kept apart from the installed Jotr.
          </p>
        )}
        <button type="button" className="btn-primary mb-5 w-full justify-center py-2" title="New note (Ctrl+N)" onClick={() => void windowService.openCapture()}>
          <PlusIcon width={14} height={14} /> New note
        </button>
        <ul className="relative">
          {/* Sliding selection indicator */}
          <span
            aria-hidden
            className="absolute inset-x-0 top-0 h-9 rounded-lg bg-white/12 transition-transform duration-300 ease-[var(--ease-out-soft)]"
            style={{ transform: `translateY(${NAV.findIndex((n) => n.id === view) * 38}px)` }}
          >
            <span className="absolute top-2 bottom-2 left-0 w-[3px] rounded-full bg-accent-500" />
          </span>
          {NAV.map(({ id, label, icon: Icon }) => (
            <li key={id} className="mb-0.5">
              <button
                type="button"
                onClick={() => open(id)}
                aria-current={view === id ? "page" : undefined}
                className={`focus-ring relative flex h-9 w-full items-center gap-2.5 rounded-lg px-3 text-sm transition-colors duration-200 ${
                  view === id ? "font-medium text-ivory" : "text-ivory/60 hover:bg-white/5 hover:text-ivory"
                }`}
              >
                <Icon /> {label}
              </button>
            </li>
          ))}
        </ul>
        <div className="muted mt-auto px-2 text-[11px] leading-relaxed">
          Capture anywhere with <br />
          <kbd className="kbd">{displayShortcut(settings?.activeShortcut)}</kbd>
          {settings?.shortcutError && (
            <button type="button" className="link mt-1 flex items-center gap-1 text-accent-300!" onClick={() => open("settings")}>
              <AlertIcon width={12} height={12} /> Shortcut issue
            </button>
          )}
        </div>
      </nav>

      <main className="min-w-0 flex-1 overflow-y-auto">
        <div key={`${view}-${visit}`} className="anim-view-in">
          {view === "notes" && <NotesView />}
          {view === "tags" && <TagManager />}
          {view === "trash" && <TrashPage />}
          {view === "settings" && <SettingsPage />}
        </div>
      </main>

      {settings && !settings.onboarded && !tourHidden && <AppTour settings={settings} onFinish={(t, a) => void finishTour(t, a)} />}
    </div>
  );
}

function NotesView() {
  const { tags } = useTags();
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [filterTags, setFilterTags] = useState<string[]>([]);
  const [matchAll, setMatchAll] = useState(false);
  const [sort, setSort] = useState<SortOrder>("newest");
  const [notes, setNotes] = useState<Note[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Note | null>(null);
  const [deleting, setDeleting] = useState<Note | null>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<Set<string>>(new Set());

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 150);
    return () => clearTimeout(t);
  }, [query]);

  // Forget filters for tags that no longer exist.
  useEffect(() => {
    setFilterTags((ids) => {
      const valid = ids.filter((id) => tags.some((t) => t.id === id));
      return valid.length === ids.length ? ids : valid;
    });
  }, [tags]);

  const lastLoad = useRef(0);
  const load = useCallback(async () => {
    const id = ++lastLoad.current;
    try {
      const [filtered, all] = await Promise.all([
        noteService.list({ query: debounced, tagIds: filterTags, matchAll, sort }),
        debounced || filterTags.length ? noteService.list({ query: "", tagIds: [], matchAll: false, sort }) : null,
      ]);
      if (id !== lastLoad.current) return; // a newer request replaces this one
      setNotes(filtered);
      setTotal(all ? all.length : filtered.length);
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [debounced, filterTags, matchAll, sort]);

  useEffect(() => {
    void load();
  }, [load]);
  useTauriEvent("notes-changed", () => void load());
  useRefreshOnShow(() => void load());

  const pinned = useMemo(() => notes.filter((n) => n.isPinned), [notes]);
  const others = useMemo(() => notes.filter((n) => !n.isPinned), [notes]);
  const filtering = Boolean(debounced.trim()) || filterTags.length > 0;

  const togglePin = async (note: Note) => {
    try {
      await noteService.setPinned(note.id, !note.isPinned);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    const { id } = deleting;
    const name = noteName(deleting).slice(0, 40);
    setBusy(true);
    setDeleting(null);
    // Play the exit animation, then delete. Restore the card if deletion fails.
    setRemoving((s) => new Set(s).add(id));
    await new Promise((r) => setTimeout(r, 190));
    try {
      await noteService.trash(id);
      showToast(`Moved “${name}” to Trash`, {
        action: { label: "Undo", run: () => void noteService.restore(id).catch((e) => setError(errorMessage(e))) },
      });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setRemoving((s) => {
        const next = new Set(s);
        next.delete(id);
        return next;
      });
      setBusy(false);
    }
  };

  const toggleFilterTag = (id: string) =>
    setFilterTags((ids) => (ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]));

  const renderGrid = (list: Note[]) => (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4">
      {list.map((n, i) => (
        <NoteCard
          key={n.id}
          note={n}
          leaving={removing.has(n.id)}
          style={{ animationDelay: `${Math.min(i, 10) * 35}ms` }}
          onEdit={() => setEditing(n)}
          onTogglePin={() => void togglePin(n)}
          onDelete={() => setDeleting(n)}
          onTagClick={(id) => !filterTags.includes(id) && toggleFilterTag(id)}
          onToggleTask={(line) =>
            void noteService
              .update(n.id, { ...toEditable(n), content: toggleTaskAt(n.content, line) }, n.updatedAt)
              .catch((e) => setError(errorMessage(e)))
          }
        />
      ))}
    </div>
  );

  return (
    <div className="mx-auto max-w-6xl px-8 pb-8">
      <div className="sticky top-0 z-20 -mx-8 mb-5 border-b border-ink-200/70 bg-ivory/80 px-8 pt-5 pb-3 backdrop-blur-md backdrop-saturate-150 dark:border-ink-800 dark:bg-ink-900/80">
        <div className="mb-3 flex items-baseline justify-between">
          <h1 className="text-2xl font-semibold tracking-tight">Notes</h1>
          {total !== null && total > 0 && (
            <span className="text-xs text-ink-500 tabular-nums">
              {filtering ? `${notes.length} of ${total}` : `${total} note${total === 1 ? "" : "s"}`}
            </span>
          )}
        </div>
        <div className="mb-3 flex items-center gap-3">
          <SearchBar value={query} onChange={setQuery} />
          <label className="flex items-center gap-2 text-sm text-ink-600 dark:text-ink-400">
            Sort
            <select value={sort} onChange={(e) => setSort(e.target.value as SortOrder)} className="input py-1.5">
              <option value="newest">Newest</option>
              <option value="oldest">Oldest</option>
              <option value="updated">Recently updated</option>
            </select>
          </label>
          <ExportMenu
            hotkey
            getNotes={() => notes}
            disabled={notes.length === 0}
            label={filtering ? `Export ${notes.length}` : "Export all"}
          />
        </div>
        {tags.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs text-ink-500">Filter:</span>
            {tags.map((t) => {
              const on = filterTags.includes(t.id);
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleFilterTag(t.id)}
                  className={`focus-ring inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs transition duration-150 active:scale-95 ${
                    on ? "font-medium shadow-sm" : "border-ink-200 text-ink-600 hover:border-ink-300 hover:bg-ink-50 dark:border-ink-700 dark:text-ink-400 dark:hover:bg-ink-800"
                  }`}
                  style={on ? { backgroundColor: hexToRgba(t.color, 0.18), borderColor: t.color } : undefined}
                >
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: t.color }} />
                  {t.name}
                  <span className="text-ink-400">{t.noteCount}</span>
                </button>
              );
            })}
            {filterTags.length > 1 && (
              <label className="ml-2 flex items-center gap-1 text-xs text-ink-600 dark:text-ink-400">
                <input type="checkbox" checked={matchAll} onChange={(e) => setMatchAll(e.target.checked)} />
                Match all
              </label>
            )}
            {filterTags.length > 0 && (
              <button type="button" className="link ml-2 text-xs" onClick={() => setFilterTags([])}>
                Clear
              </button>
            )}
          </div>
        )}
      </div>

      {error && (
        <div role="alert" className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          <span className="flex items-center gap-2">
            <AlertIcon /> {error}
          </span>
          <button type="button" className="btn-secondary" onClick={() => void load()}>
            Retry
          </button>
        </div>
      )}

      {loading && notes.length === 0 && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4" aria-label="Loading notes">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="card space-y-2.5 p-4!">
              <div className="skeleton h-4 w-2/3" />
              <div className="skeleton h-3 w-full" />
              <div className="skeleton h-3 w-5/6" />
              <div className="skeleton mt-4 h-3 w-1/3" />
            </div>
          ))}
        </div>
      )}

      {!loading && notes.length === 0 && !error && (
        <EmptyState filtering={filtering} hasAnyNotes={(total ?? 0) > 0} onClear={() => { setQuery(""); setFilterTags([]); }} />
      )}

      {pinned.length > 0 && (
        <section className="mb-6">
          <h2 className="mb-2 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-ink-500 uppercase">
            <PinIcon width={12} height={12} /> Pinned
          </h2>
          {renderGrid(pinned)}
        </section>
      )}
      {others.length > 0 && (
        <section>
          {pinned.length > 0 && <h2 className="mb-2 text-xs font-semibold tracking-wide text-ink-500 uppercase">Others</h2>}
          {renderGrid(others)}
        </section>
      )}
      <EditNoteModal note={editing} onClose={() => setEditing(null)} />
      <ConfirmDialog
        open={deleting !== null}
        title="Move this note to Trash?"
        message="You can restore it from Trash."
        confirmLabel="Move to Trash"
        danger
        busy={busy}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}

function EmptyState({ filtering, hasAnyNotes, onClear }: { filtering: boolean; hasAnyNotes: boolean; onClear: () => void }) {
  const { settings } = useSettings();
  if (filtering && hasAnyNotes) {
    return (
      <div className="anim-view-in py-20 text-center">
        <p className="font-medium">No matching notes</p>
        <p className="mt-1 text-sm text-ink-500">Try a different search or tag filter.</p>
        <button type="button" className="btn-secondary mt-4" onClick={onClear}>
          Clear filters
        </button>
      </div>
    );
  }
  return (
    <div className="anim-view-in py-20 text-center">
      <div className="anim-float relative mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-ink-900 text-ivory shadow-[0_16px_32px_-14px_color-mix(in_srgb,var(--color-ink-900)_70%,transparent)] dark:bg-ink-800">
        <NotesIcon width={28} height={28} />
        <span className="absolute -top-1 -right-1 h-3.5 w-3.5 rounded-full bg-accent-500 ring-4 ring-ivory dark:ring-ink-900" />
      </div>
      <p className="text-lg font-semibold tracking-tight">No notes yet</p>
      <p className="mt-1 text-sm text-ink-500">
        Press <kbd className="kbd">{displayShortcut(settings?.activeShortcut)}</kbd> anywhere to capture your first note.
      </p>
      <button type="button" className="btn-primary mt-4" onClick={() => void windowService.openCapture()}>
        <PlusIcon width={14} height={14} /> New note
      </button>
    </div>
  );
}

function EditNoteModal({ note, onClose }: { note: Note | null; onClose: () => void }) {
  const { tags } = useTags();
  const { settings } = useSettings();
  const autosave = settings?.autosave ?? true;
  const { session, state } = useNoteSession(note, autosave);
  const [error, setError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const toolbarRef = useRef<RichToolbarHandle>(null);
  const [editor, setEditor] = useState<Editor | null>(null);

  useEffect(() => {
    setError(null);
    setConfirmDiscard(false);
  }, [note]);

  // Deleted elsewhere with nothing unsaved here. Otherwise SessionProblem asks.
  const gone = state?.problem?.kind === "gone" && !state.dirty;
  useEffect(() => {
    if (gone) onClose();
  }, [gone]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!session || !state) return null;
  const { value, dirty, saving, problem } = state;

  const saveAndClose = async () => {
    if (await session.flush()) onClose();
  };
  const discard = () => {
    session.close();
    onClose();
  };
  const tryClose = () => {
    if (!dirty) onClose();
    else if (autosave && !problem) void saveAndClose();
    else setConfirmDiscard(true);
  };
  const keepAsNew = async () => {
    try {
      await noteService.create(value);
      discard();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <Modal open title="Edit note" onClose={tryClose} width="max-w-2xl">
      <div
        onKeyDown={(e) => {
          if (e.ctrlKey && e.key === "Enter") {
            e.preventDefault();
            void saveAndClose();
          }
        }}
      >
        <input
          value={value.title}
          onChange={(e) => session.change((v) => ({ ...v, title: e.target.value }))}
          maxLength={120}
          spellCheck={settings?.spellcheck ?? true}
          placeholder={noteTitle(value.content) === "Untitled" ? "Note name (optional)" : noteTitle(value.content)}
          aria-label="Note name"
          className="input mb-3 w-full text-base font-semibold placeholder:font-normal"
        />
        <div className="rounded-lg border border-ink-200 focus-within:border-accent-400 dark:border-ink-700">
          <div className="border-b border-ink-100 px-2 py-1 dark:border-ink-800">
            <RichToolbar ref={toolbarRef} editor={editor} onError={setError} />
          </div>
          <div className="px-3 py-2">
            <RichEditor
              key={session.id}
              noteId={session.id}
              toolbar={toolbarRef}
              value={value.content}
              onChange={(content) => session.change((v) => ({ ...v, content }))}
              className="h-72"
              onImageError={setError}
              onEditor={setEditor}
            />
          </div>
        </div>
        <div className="mt-3">
          <TagSelector tags={tags} selected={value.tagIds} onChange={(tagIds) => session.change((v) => ({ ...v, tagIds }))} />
        </div>
        {problem && <SessionProblem className="mt-3" problem={problem} session={session} onKeepAsNew={() => void keepAsNew()} onClose={discard} />}
        {error && (
          <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
        {confirmDiscard ? (
          <div className="mt-4 flex items-center justify-end gap-2 rounded-lg bg-ink-100 p-2 dark:bg-ink-800">
            <span className="mr-auto pl-1 text-sm">Discard your unsaved changes?</span>
            <button type="button" className="btn-secondary" onClick={() => setConfirmDiscard(false)} autoFocus>
              Keep editing
            </button>
            <button type="button" className="btn-danger" onClick={discard}>
              Discard
            </button>
          </div>
        ) : (
          <div className="mt-4 flex items-center justify-end gap-2">
            <span className="mr-auto text-xs text-ink-500" role="status">
              {!autosave ? (
                <>
                  <kbd className="kbd">Ctrl</kbd>+<kbd className="kbd">Enter</kbd> to save
                </>
              ) : problem ? (
                "Not saved"
              ) : dirty ? (
                "Saving…"
              ) : (
                "All changes saved"
              )}
            </span>
            {state.changed && !problem && (
              <button type="button" className="btn-ghost" onClick={() => session.revert()} title="Go back to the note as it was when you opened it">
                Revert changes
              </button>
            )}
            {autosave ? (
              <button type="button" className="btn-primary" onClick={tryClose}>
                Done
              </button>
            ) : (
              <>
                <button type="button" className="btn-secondary" onClick={tryClose}>
                  Cancel
                </button>
                <button type="button" className="btn-primary" onClick={() => void saveAndClose()} disabled={saving || !dirty}>
                  {saving ? "Saving…" : "Save changes"}
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
