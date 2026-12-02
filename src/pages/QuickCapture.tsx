import { useCallback, useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/core";
import { ExportMenu } from "../components/ExportMenu";
import { JotrMark } from "../components/JotrMark";
import { AlertIcon, CalendarIcon, CheckIcon, NotesIcon, PinIcon, PlusIcon, TrashIcon, XIcon } from "../components/Icons";
import { hideToast, showToast } from "../components/Overlays";
import { SessionProblem } from "../components/SessionProblem";
import { NoteSwitcher } from "../components/NoteSwitcher";
import { RichEditor, type RichEditorHandle } from "../components/RichEditor";
import { RichToolbar, type RichToolbarHandle } from "../components/RichToolbar";
import { TagSelector } from "../components/TagSelector";
import { useNoteSession } from "../hooks/useNoteSession";
import { useRefreshOnShow } from "../hooks/useRefreshOnShow";
import { useSettings } from "../hooks/useSettings";
import { useTags } from "../hooks/useTags";
import { useTauriEvent } from "../hooks/useTauriEvent";
import { addExitGuard } from "../lib/exitGuard";
import { displayShortcut, formatDate, formatDay, formatFullDate, relativeTime } from "../lib/format";
import { noteName, noteTitle } from "../lib/markdown";
import type { Editable } from "../lib/noteSession";
import { noteService } from "../services/noteService";
import { errorMessage, windowService } from "../services/settingsService";
import type { Note } from "../types";

const DRAFT_KEY = "qn-capture-draft";

/** A new note that isn't saved yet. It's kept in local storage, so it survives a restart. */
interface Draft extends Editable {
  /** Words the spell checker ignores; they become the note's own when it's saved. */
  ignoredWords: string[];
}

const EMPTY_DRAFT: Draft = { title: "", content: "", tagIds: [], ignoredWords: [] };

function loadDraft(): Draft {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (raw) {
      const d = JSON.parse(raw) as Partial<Draft>;
      const list = (v: unknown): string[] => (Array.isArray(v) ? v : []);
      return { title: d.title ?? "", content: d.content ?? "", tagIds: list(d.tagIds), ignoredWords: list(d.ignoredWords) };
    }
  } catch {
    /* ignore corrupt draft */
  }
  return EMPTY_DRAFT;
}

const byNewest = (a: Note, b: Note) => b.createdAt.localeCompare(a.createdAt);

type Mode = "edit" | "confirm-close" | "confirm-switch" | "confirm-clear";
type Target = string | null; // note id, or null for the new-note draft

export function QuickCapture() {
  const [draft, setDraft] = useState<Draft>(loadDraft);
  const [notes, setNotes] = useState<Note[]>([]);
  /** The saved note being shown (as it was when opened); null = the new-note draft. */
  const [opened, setOpened] = useState<Note | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const [pending, setPending] = useState<Target>(null);
  const [mode, setMode] = useState<Mode>("edit");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [slide, setSlide] = useState<"left" | "right" | null>(null);

  const editorRef = useRef<RichEditorHandle>(null);
  const toolbarRef = useRef<RichToolbarHandle>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  /** Replays the window entrance animation each time the popup is summoned. */
  const playOpen = () => {
    const el = rootRef.current;
    if (!el) return;
    el.classList.remove("anim-window-in");
    void el.offsetWidth;
    el.classList.add("anim-window-in");
  };
  const { tags } = useTags();
  const { settings } = useSettings();

  const autosave = settings?.autosave ?? true;

  const { session, state: note } = useNoteSession(opened, autosave);
  const viewId = opened?.id ?? null;
  const viewing = note?.note ?? null;
  const pos = viewId ? notes.findIndex((n) => n.id === viewId) : -1;
  const pinned = pos >= 0 ? notes[pos].isPinned : (viewing?.isPinned ?? false);
  const current: Editable = note?.value ?? draft;
  const existingDirty = note?.dirty ?? false;
  const dirty = note ? existingDirty : (draft.content + draft.title).trim().length > 0;

  /** What's on screen right now as a Note (used for export — works for unsaved text too). */
  const currentAsNote = (): Note => {
    const now = new Date().toISOString();
    return {
      id: viewing?.id ?? "draft",
      title: current.title,
      content: current.content,
      isPinned: pinned,
      createdAt: viewing?.createdAt ?? now,
      updatedAt: existingDirty ? now : (viewing?.updatedAt ?? now),
      deletedAt: null,
      tags: tags.filter((t) => current.tagIds.includes(t.id)),
    };
  };

  const updateCurrent = (fn: (c: Editable) => Editable) => {
    if (session) session.change(fn);
    else setDraft((d) => ({ ...d, ...fn(d) }));
  };

  // ---- data -------------------------------------------------------------
  const lastLoad = useRef(0);
  const loadNotes = useCallback(async () => {
    const load = ++lastLoad.current;
    try {
      const list = await noteService.list({ query: "", tagIds: [], matchAll: false, sort: "newest" });
      if (load === lastLoad.current) setNotes(list.sort(byNewest)); // a newer request replaces this one
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);
  useEffect(() => void loadNotes(), [loadNotes]);
  useTauriEvent("notes-changed", () => void loadNotes());
  useRefreshOnShow(() => void loadNotes());

  useEffect(() => {
    if (draft.content || draft.title || draft.tagIds.length || draft.ignoredWords.length) localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    else localStorage.removeItem(DRAFT_KEY);
  }, [draft]);

  // Drop selections for tags deleted elsewhere.
  useEffect(() => {
    if (!tags.length) return;
    setDraft((d) => {
      const valid = d.tagIds.filter((id) => tags.some((t) => t.id === id));
      return valid.length === d.tagIds.length ? d : { ...d, tagIds: valid };
    });
  }, [tags]);

  // The note was deleted elsewhere. Nothing unsaved here: leave it. Otherwise SessionProblem asks.
  const gone = note?.problem?.kind === "gone";
  useEffect(() => {
    if (gone && !existingDirty) setOpened(null);
  }, [gone, existingDirty]);

  // ---- focus & navigation ----------------------------------------------
  const focusEditor = useCallback(() => {
    setTimeout(() => editorRef.current?.focus("end"), 30);
  }, []);
  useEffect(focusEditor, [focusEditor]);

  const showFlash = (text: string) => {
    setFlash(text);
    setTimeout(() => setFlash(null), 1400);
  };

  const doSwitch = (target: Target) => {
    setOpened(target ? (notes.find((n) => n.id === target) ?? null) : null);
    setMode("edit");
    setError(null);
    setListOpen(false);
    focusEditor();
  };

  const navigate = (target: Target, direction?: "left" | "right") => {
    setListOpen(false);
    if (target === viewId) return;
    const go = () => {
      setSlide(direction ?? null);
      doSwitch(target);
    };
    if (!existingDirty) go();
    else if (autosave) void saveThen(go);
    else {
      setPending(target);
      setMode("confirm-switch");
    }
  };

  const older = () => {
    if (pos + 1 < notes.length) navigate(notes[pos + 1].id, "left");
    else showFlash(notes.length ? "Oldest note" : "No saved notes");
  };
  const newer = () => {
    if (pos === -1) return showFlash("Already on new note");
    navigate(pos > 0 ? notes[pos - 1].id : null, "right");
  };

  const hide = () => {
    setMode("edit");
    setListOpen(false);
    setError(null);
    void windowService.hideCapture();
  };

  // ---- save / close -----------------------------------------------------
  /** Turns the draft into a saved note. Calls that overlap share one save, so it's never saved twice. */
  const creating = useRef<Promise<boolean> | null>(null);
  const saveDraft = (): Promise<boolean> => {
    const run = async () => {
      setSaving(true);
      setError(null);
      try {
        // The editor is only cleared once the database transaction has completed.
        const created = await noteService.create({ title: draft.title, content: draft.content, tagIds: draft.tagIds }, draft.ignoredWords);
        setNotes((ns) => [created, ...ns.filter((n) => n.id !== created.id)].sort(byNewest));
        setDraft(EMPTY_DRAFT);
        localStorage.removeItem(DRAFT_KEY);
        return true;
      } catch (e) {
        setError(`Could not save: ${errorMessage(e)} Your note is still here.`);
        return false;
      } finally {
        creating.current = null;
        setSaving(false);
      }
    };
    return (creating.current ??= run());
  };

  /** Ctrl+Enter and the Save button. */
  const save = async (after?: () => void) => {
    if (saving) return;
    const isDraft = !session;
    if (isDraft && !draft.content.trim()) {
      setError("Write something before saving.");
      setMode("edit");
      focusEditor();
      return;
    }
    const saved = await (session ? session.flush() : saveDraft());
    setMode("edit");
    if (!saved) return; // the reason is on screen
    if (after) after();
    else if (isDraft && settings?.captureBehavior !== "clear") hide();
    else {
      showFlash("Saved");
      if (isDraft) focusEditor();
    }
  };

  /** Auto-save: leaves the note once everything is saved. If that fails, stays and shows why. */
  const leaving = useRef(false);
  const saveThen = async (next: () => void, withDraft = false) => {
    if (leaving.current) return;
    leaving.current = true;
    try {
      if (session && !(await session.flush())) return;
      if (withDraft && draft.content.trim() && !(await saveDraft())) return;
      next();
    } finally {
      leaving.current = false;
    }
  };

  const requestClose = () => {
    setListOpen(false);
    if (autosave) void saveThen(hide, true);
    else if (dirty) setMode("confirm-close");
    else hide();
  };

  /** Ctrl+N / Alt+N: a blank note. A draft with text is saved first. */
  const newNote = () => {
    setListOpen(false);
    if (session) return navigate(null, "right");
    if (!draft.content.trim()) return focusEditor();
    if (autosave) {
      void saveThen(() => {
        showFlash("Saved");
        focusEditor();
      }, true);
    } else {
      setPending(null);
      setMode("confirm-switch");
    }
  };

  /** Moves the note to Trash, with its latest changes, and shows the next one. */
  const moveToTrash = async () => {
    if (!session) {
      if (draft.content || draft.title || draft.tagIds.length) setMode("confirm-clear");
      return;
    }
    if (leaving.current) return;
    leaving.current = true;
    try {
      // An emptied note can't be saved, so its last saved version goes to Trash.
      if (!(await session.flush()) && session.getState().problem?.kind !== "empty") return;
      const { id } = session;
      const name = noteName(session.getState().note).slice(0, 40);
      setSaving(true);
      session.close();
      try {
        await noteService.trash(id);
      } catch (e) {
        session.reopen();
        throw e;
      }
      const next = notes[pos + 1] ?? notes[pos - 1] ?? null;
      doSwitch(next?.id ?? null);
      showToast(`Moved “${name}” to Trash`, {
        action: {
          label: "Undo",
          run: () =>
            void noteService.restore(id).then(
              () => showFlash("Restored"),
              (e) => setError(errorMessage(e)),
            ),
        },
      });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
      leaving.current = false;
    }
  };

  // Quitting waits for a draft that is being saved. Other drafts are safe in local storage.
  useEffect(() => addExitGuard(async () => (creating.current ? creating.current : true)), []);

  /** The note was deleted elsewhere: save the text here as a new note. */
  const keepAsNew = async () => {
    if (!session) return;
    try {
      const created = await noteService.create(session.getState().value);
      session.close();
      setOpened(created);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const backToEditing = () => {
    setMode("edit");
    focusEditor();
  };

  useTauriEvent("capture:opened", () => {
    playOpen();
    // Each time the popup opens it starts on the new-note draft.
    if (!existingDirty) setOpened(null);
    else if (autosave) void saveThen(() => setOpened(null));
    hideToast();
    setMode("edit");
    setListOpen(false);
    setError(null);
    void loadNotes();
    focusEditor();
  });
  useTauriEvent("capture:close-requested", () => requestClose());

  // ---- keyboard ---------------------------------------------------------
  const onKey = (e: KeyboardEvent) => {
    const key = e.key.toLowerCase();
    const isNew = (e.altKey !== e.ctrlKey) && !e.shiftKey && key === "n";
    if (listOpen && !isNew) return; // the switcher handles its own keys

    if (mode !== "edit") {
      if (e.key === "Escape") {
        e.preventDefault();
        backToEditing();
      } else if (e.ctrlKey && e.key === "Enter") {
        e.preventDefault();
        if (mode === "confirm-close") void save(hide);
        else if (mode === "confirm-switch") void save(() => doSwitch(pending));
      }
      return;
    }

    if (e.ctrlKey && e.key === "Enter") {
      e.preventDefault();
      void save();
    } else if (e.key === "Escape") {
      e.preventDefault();
      requestClose();
    } else if (e.ctrlKey && e.altKey) {
      return; // AltGr characters, and the editor's table shortcuts
    } else if (e.altKey && !e.shiftKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      e.preventDefault(); // also stops WebView back/forward navigation
      if (e.key === "ArrowLeft") older();
      else newer();
    } else if (isNew) {
      e.preventDefault();
      newNote();
    } else if (e.ctrlKey && e.shiftKey && key === "d") {
      e.preventDefault();
      void moveToTrash();
    } else if (e.ctrlKey && !e.shiftKey && key === "l") {
      e.preventDefault();
      setListOpen(true);
    } else if (e.altKey && /^Digit[1-9]$/.test(e.code)) {
      const tag = tags[Number(e.code.slice(5)) - 1];
      if (tag) {
        e.preventDefault();
        updateCurrent((c) => ({ ...c, tagIds: c.tagIds.includes(tag.id) ? c.tagIds.filter((i) => i !== tag.id) : [...c.tagIds, tag.id] }));
      }
    }
  };
  const onKeyRef = useRef(onKey);
  onKeyRef.current = onKey;
  useEffect(() => {
    const handler = (e: KeyboardEvent) => onKeyRef.current(e);
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  // ---- gestures: two-finger horizontal swipe (touchpad) and touch swipe --
  //
  // A swipe is judged as a whole gesture, not event by event:
  //  * direction is decided from the gesture's accumulated movement, so slightly
  //    diagonal swipes still count;
  //  * after a switch, the touchpad's momentum events are ignored, but a *new*
  //    swipe is recognised immediately (momentum only ever decays, so a jump in
  //    speed or a pause means fresh fingers) instead of waiting for silence;
  //  * line/page-based deltas (some drivers) are converted to pixels.
  // While swiping, the note follows the fingers and a hint shows what will happen.
  const SWIPE_PX = 70; // distance that switches the note
  const swipeRef = useRef<HTMLDivElement>(null);
  const hintOlderRef = useRef<HTMLDivElement>(null);
  const hintNewerRef = useRef<HTMLDivElement>(null);
  const gesture = useRef({ ax: 0, ay: 0, last: 0, lastMag: 0, fired: false, idle: 0 as ReturnType<typeof setTimeout> | 0 });

  /** Paints swipe progress (-1 = older side … 1 = newer side) without re-rendering. */
  const paintSwipe = (progress: number) => {
    const el = swipeRef.current;
    if (el) {
      el.style.transition = progress === 0 ? "transform 260ms var(--ease-spring), opacity 200ms ease" : "none";
      el.style.transform = progress ? `translateX(${-progress * 32}px)` : "";
      el.style.opacity = progress ? String(1 - Math.min(0.3, Math.abs(progress) * 0.3)) : "";
    }
    const o = hintOlderRef.current;
    const n = hintNewerRef.current;
    if (o) {
      o.style.opacity = String(progress < 0 ? Math.min(1, -progress * 1.3) : 0);
      o.style.transform = `translateY(-50%) scale(${progress <= -1 ? 1.06 : 1})`;
    }
    if (n) {
      n.style.opacity = String(progress > 0 ? Math.min(1, progress * 1.3) : 0);
      n.style.transform = `translateY(-50%) scale(${progress >= 1 ? 1.06 : 1})`;
    }
  };

  /** Shared by touchpad and touch: moves toward a switch, fires once past the threshold. */
  const swipeTo = (dx: number) => {
    const s = gesture.current;
    // dx < 0: fingers moved right (content follows) = back to older notes, like browser Back.
    const towardOlder = dx < 0;
    const allowed = towardOlder ? pos + 1 < notes.length : pos !== -1;
    let progress = dx / SWIPE_PX;
    if (!allowed) progress = Math.max(-0.3, Math.min(0.3, progress * 0.4)); // resistance at the ends
    paintSwipe(Math.max(-1, Math.min(1, progress)));
    if (Math.abs(dx) >= SWIPE_PX && !s.fired) {
      s.fired = true;
      if (allowed) {
        if (towardOlder) older();
        else newer();
      } else showFlash(towardOlder ? (notes.length ? "Oldest note" : "No saved notes") : "Already on new note");
      paintSwipe(0);
    }
  };

  const onWheel = (e: WheelEvent) => {
    // Pinch-zoom arrives as Ctrl+wheel: never zoom the popup.
    if (e.ctrlKey) {
      e.preventDefault();
      return;
    }
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerWidth : 1;
    const dx = e.deltaX * unit;
    const dy = e.deltaY * unit;
    // Horizontal input never belongs to the page (stops WebView2 swipe-back / overscroll).
    if (Math.abs(dx) > Math.abs(dy)) e.preventDefault();

    const s = gesture.current;
    const now = performance.now();
    const mag = Math.hypot(dx, dy);
    const sameDirection = Math.sign(dx) === Math.sign(s.ax) || dx === 0 || s.ax === 0;
    const newGesture =
      now - s.last > 140 || // pause between swipes
      (s.fired && mag > Math.max(6, s.lastMag * 1.6)) || // speed rose again: fingers are back
      (!sameDirection && Math.abs(dx) > Math.abs(dy)); // reversed direction
    if (newGesture) {
      s.ax = 0;
      s.ay = 0;
      s.fired = false;
    }
    s.last = now;
    s.lastMag = mag;
    s.ax += dx;
    s.ay += dy;

    if (s.idle) clearTimeout(s.idle);
    // Let go before the threshold: spring back.
    s.idle = setTimeout(() => {
      if (!s.fired) paintSwipe(0);
    }, 150);

    if (listOpen || mode !== "edit" || s.fired) return;
    // Mostly vertical so far: it's scrolling, not a swipe.
    if (Math.abs(s.ax) < Math.abs(s.ay) * 1.2) {
      paintSwipe(0);
      return;
    }
    swipeTo(s.ax);
  };
  // Registered natively with passive: false so preventDefault takes effect.
  const onWheelRef = useRef(onWheel);
  onWheelRef.current = onWheel;
  useEffect(() => {
    const handler = (e: WheelEvent) => onWheelRef.current(e);
    window.addEventListener("wheel", handler, { passive: false });
    return () => window.removeEventListener("wheel", handler);
  }, []);

  // Touchscreens: the same feel with a finger.
  const touch = useRef<{ x: number; y: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    touch.current = e.pointerType === "touch" ? { x: e.clientX, y: e.clientY } : null;
    gesture.current.fired = false;
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const start = touch.current;
    if (!start || listOpen || mode !== "edit" || gesture.current.fired) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) > Math.abs(dy) * 1.5) swipeTo(-dx * 1.2); // finger right = older
  };
  const onPointerUp = () => {
    touch.current = null;
    if (!gesture.current.fired) paintSwipe(0);
  };

  // ---- render -----------------------------------------------------------
  const canOlder = pos + 1 < notes.length;
  const canNewer = pos !== -1;

  return (
    <div
      ref={rootRef}
      className="anim-window-in relative flex h-screen flex-col overflow-hidden bg-ivory dark:bg-ink-900"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <header data-tauri-drag-region className="on-plum flex h-10 shrink-0 items-center gap-2 px-3 select-none">
        <JotrMark size={18} className="shrink-0" title="Jotr" />
        {settings?.development && (
          <span className="shrink-0 rounded bg-amber-400 px-1.5 py-px text-[10px] font-bold text-ink-950" title={`Development build. Notes folder: ${settings.dataDir}`}>
            DEV
          </span>
        )}
        <button type="button" className="icon-btn" title="All notes (Ctrl+L)" aria-label="All notes" onClick={() => setListOpen((o) => !o)} tabIndex={-1}>
          <NotesIcon width={14} height={14} />
        </button>
        <div className="flex items-center rounded-md border border-white/15">
          <button type="button" className="icon-btn rounded-r-none px-1.5 py-1" onClick={older} disabled={!canOlder} title="Older note (Alt+←)" aria-label="Older note" tabIndex={-1}>
            ‹
          </button>
          <button type="button" className="icon-btn rounded-l-none px-1.5 py-1" onClick={newer} disabled={!canNewer} title="Newer note (Alt+→)" aria-label="Newer note" tabIndex={-1}>
            ›
          </button>
        </div>
        <div data-tauri-drag-region className="min-w-0 flex-1 truncate text-xs text-ivory">
          {viewing ? (
            <span data-tauri-drag-region title={`Created ${formatDate(viewing.createdAt)}`}>
              {pinned && <PinIcon width={11} height={11} className="mr-1 inline text-accent-300" />}
              <span className="font-medium">{relativeTime(viewing.createdAt)}</span>
              <span className="muted">
                {" "}· {pos + 1} of {notes.length}
                {existingDirty && (autosave && !note?.problem ? " · saving…" : " · not saved")}
              </span>
            </span>
          ) : (
            <span data-tauri-drag-region>
              <span className="font-medium">New note</span>
              {notes.length > 0 && <span className="muted"> · {notes.length} saved</span>}
            </span>
          )}
        </div>
        {flash && (
          <span key={flash} className="anim-pop flex shrink-0 items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-xs font-medium text-emerald-300" role="status">
            {flash === "Saved" && <CheckIcon width={12} height={12} />} {flash}
          </span>
        )}
        <ExportMenu
          variant="icon"
          compact
          hotkey
          focusable={false}
          label="Export note"
          disabled={!current.content.trim() || mode !== "edit"}
          getNotes={() => [currentAsNote()]}
        />
        {viewing && (
          <>
            <button type="button" className="icon-btn" onClick={() => void moveToTrash()} title="Move to Trash (Ctrl+Shift+D)" aria-label="Move to Trash" tabIndex={-1}>
              <TrashIcon width={14} height={14} />
            </button>
            <button type="button" className="icon-btn" onClick={newNote} title="New note (Ctrl+N)" aria-label="New note" tabIndex={-1}>
              <PlusIcon width={14} height={14} />
            </button>
          </>
        )}
        <span data-tauri-drag-region className="muted shrink-0 text-[11px]">
          {displayShortcut(settings?.activeShortcut)}
        </span>
        <button type="button" onClick={requestClose} aria-label="Close" className="icon-btn" tabIndex={-1}>
          <XIcon width={14} height={14} />
        </button>
      </header>

      <div className="flex shrink-0 items-center justify-between border-b border-ink-200 bg-ink-100/60 px-3 py-1 dark:border-ink-800 dark:bg-ink-850">
        <RichToolbar ref={toolbarRef} editor={editor} onError={setError} />
      </div>

      <div
        key={`${viewId ?? "draft"}`}
        ref={swipeRef}
        className={`flex min-h-0 flex-1 flex-col px-4 pt-2 will-change-transform ${slide === "left" ? "anim-slide-left" : slide === "right" ? "anim-slide-right" : ""}`}
      >
        <input
          value={current.title}
          onChange={(e) => updateCurrent((c) => ({ ...c, title: e.target.value }))}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.ctrlKey) {
              e.preventDefault();
              focusEditor();
            }
          }}
          maxLength={120}
          disabled={saving}
          spellCheck={settings?.spellcheck ?? true}
          placeholder={viewing ? noteTitle(viewing.content) : "Untitled — add a name (optional)"}
          aria-label="Note name"
          title="Note name — press Enter to jump to the text"
          className="mb-0.5 w-full shrink-0 border-b border-transparent bg-transparent pb-1 text-base font-semibold text-ink-900 placeholder:font-normal placeholder:text-ink-400 hover:border-ink-200 focus:border-accent-400 focus:outline-none dark:text-ink-100"
        />
        <p className="mb-2 flex shrink-0 items-center gap-1.5 text-[11px] text-ink-500" aria-label="Note date">
          <CalendarIcon width={11} height={11} className="shrink-0" />
          {viewing ? (
            <>
              <span title={formatFullDate(viewing.createdAt)}>Created {formatFullDate(viewing.createdAt)}</span>
              {viewing.updatedAt !== viewing.createdAt && (
                <span className="truncate" title={`Edited ${formatFullDate(viewing.updatedAt)}`}>
                  · Edited {relativeTime(viewing.updatedAt)}
                </span>
              )}
            </>
          ) : (
            <span>{formatDay(new Date())} · dated when you save</span>
          )}
        </p>
        <RichEditor
          ref={editorRef}
          noteId={viewId}
          draftWords={session ? undefined : { words: draft.ignoredWords, onChange: (words) => setDraft((d) => ({ ...d, ignoredWords: words })) }}
          toolbar={toolbarRef}
          value={current.content}
          onChange={(v) => {
            updateCurrent((c) => ({ ...c, content: v }));
            if (error) setError(null);
          }}
          disabled={saving}
          placeholder={viewing ? "Note content" : "What's on your mind? Paste anything — formatting, tables and images are kept."}
          className="min-h-0 flex-1"
          onImageError={setError}
          onEditor={setEditor}
          onClearRequest={
            viewing
              ? undefined
              : () => {
                  if (draft.content || draft.title || draft.tagIds.length) setMode("confirm-clear");
                }
          }
        />
      </div>

      {/* Swipe hints (opacity driven by paintSwipe) */}
      <div
        ref={hintOlderRef}
        aria-hidden
        style={{ opacity: 0, transform: "translateY(-50%)" }}
        className="pointer-events-none absolute top-1/2 left-2 z-20 flex items-center gap-1 rounded-full bg-ink-900/90 px-3 py-1.5 text-xs font-medium text-ivory shadow-lg transition-transform duration-150"
      >
        {canOlder ? "‹ Older note" : "No older notes"}
      </div>
      <div
        ref={hintNewerRef}
        aria-hidden
        style={{ opacity: 0, transform: "translateY(-50%)" }}
        className="pointer-events-none absolute top-1/2 right-2 z-20 flex items-center gap-1 rounded-full bg-ink-900/90 px-3 py-1.5 text-xs font-medium text-ivory shadow-lg transition-transform duration-150"
      >
        {pos > 0 ? "Newer note ›" : pos === 0 ? "New note ›" : "You're on a new note"}
      </div>

      <div className="shrink-0 px-4 pt-2 pb-2">
        <TagSelector
          tags={tags}
          selected={current.tagIds}
          onChange={(ids) => updateCurrent((c) => ({ ...c, tagIds: ids }))}
          showHotkeys
          emptyHint={
            <button type="button" className="link" onClick={() => void windowService.openDashboard("tags")}>
              Create a tag
            </button>
          }
        />
      </div>

      {session && note?.problem && (
        <SessionProblem className="mx-4 mb-2" problem={note.problem} session={session} onKeepAsNew={() => void keepAsNew()} onClose={() => { session.close(); doSwitch(null); }} />
      )}

      {error && (
        <div role="alert" className="mx-4 mb-2 flex items-start gap-2 rounded-md bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/50 dark:text-red-300">
          <AlertIcon width={14} height={14} className="mt-px shrink-0" />
          {error}
        </div>
      )}

      <footer className="flex h-11 shrink-0 items-center justify-between gap-2 border-t border-ink-200 bg-ink-100/60 px-4 dark:border-ink-800 dark:bg-ink-850">
        <p className="truncate text-[11px] text-ink-500 dark:text-ink-400" title="Alt+1-9 toggles tags · two-finger swipe also switches notes">
          <kbd className="kbd">Ctrl</kbd>+<kbd className="kbd">Enter</kbd> save · <kbd className="kbd">Alt</kbd>+<kbd className="kbd">←</kbd>
          <kbd className="kbd">→</kbd> or swipe to browse · <kbd className="kbd">Ctrl</kbd>+<kbd className="kbd">L</kbd> list
        </p>
        {session && note?.changed && !note.problem && (
          <button type="button" className="btn-ghost shrink-0" onClick={() => session.revert()} title="Go back to the note as it was when you opened it">
            Revert changes
          </button>
        )}
        <button type="button" className="btn-primary shrink-0" onClick={() => void save()} disabled={saving || !dirty}>
          {saving && <span className="anim-spin h-3.5 w-3.5 rounded-full border-2 border-white/40 border-t-white" aria-hidden />}
          {saving ? "Saving…" : viewing ? "Save changes" : "Save"}
        </button>
      </footer>

      {listOpen && <NoteSwitcher notes={notes} currentId={viewId} onSelect={(id) => navigate(id)} onClose={() => { setListOpen(false); backToEditing(); }} />}

      {mode !== "edit" && (
        <div className="anim-fade-in absolute inset-0 z-30 flex items-center justify-center bg-ink-900/25 p-6 backdrop-blur-sm dark:bg-ink-950/60">
          <div role="alertdialog" aria-label="Confirm" className="anim-scale-in w-full max-w-sm rounded-2xl border border-ink-200 bg-ink-50 p-5 shadow-[0_24px_48px_-16px_color-mix(in_srgb,var(--color-ink-950)_55%,transparent)] dark:border-ink-700 dark:bg-ink-850">
            {mode === "confirm-clear" ? (
              <>
                <h2 className="text-sm font-semibold">Clear this draft?</h2>
                <p className="mt-1 mb-4 text-xs text-ink-500 dark:text-ink-400">The text and selected tags will be removed.</p>
                <div className="flex justify-end gap-2">
                  <button type="button" className="btn-secondary" onClick={backToEditing} autoFocus>
                    Cancel
                  </button>
                  <button type="button" className="btn-danger" onClick={() => { setDraft(EMPTY_DRAFT); backToEditing(); }}>
                    Clear
                  </button>
                </div>
              </>
            ) : (
              <>
                <h2 className="text-sm font-semibold">{viewing ? "You have unsaved changes" : "You have an unsaved note"}</h2>
                <p className="mt-1 mb-4 text-xs text-ink-500 dark:text-ink-400">
                  {viewing ? "Save your changes to this note before leaving it?" : "Save it now, discard it, or keep it as a draft for next time."}
                </p>
                <div className="flex flex-wrap justify-end gap-2">
                  <button type="button" className="btn-ghost" onClick={backToEditing}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn-secondary text-red-600! dark:text-red-400!"
                    onClick={() => {
                      if (session) {
                        session.close();
                        setOpened(null);
                      } else setDraft(EMPTY_DRAFT);
                      if (mode === "confirm-switch") doSwitch(pending);
                      else hide();
                    }}
                  >
                    Discard
                  </button>
                  {mode === "confirm-close" && !viewing && (
                    <button type="button" className="btn-secondary" onClick={hide}>
                      Keep draft
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-primary"
                    autoFocus
                    onClick={() => void save(mode === "confirm-switch" ? () => doSwitch(pending) : hide)}
                  >
                    Save
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
