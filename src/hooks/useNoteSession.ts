import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { addExitGuard } from "../lib/exitGuard";
import { NoteSession, type SessionBackend } from "../lib/noteSession";
import { isConflict, isMissing, noteService } from "../services/noteService";
import { errorMessage } from "../services/settingsService";
import type { Note } from "../types";
import { useRefreshOnShow } from "./useRefreshOnShow";
import { useTauriEvent } from "./useTauriEvent";

const backend: SessionBackend = { load: noteService.get, save: noteService.update, isConflict, isMissing, message: errorMessage };

const noSubscription = () => () => {};

/**
 * Edits a saved note (see NoteSession). Opening a different note starts a new session;
 * newer copies of the same note are picked up from the database, not from `note`.
 */
export function useNoteSession(note: Note | null, autosave: boolean) {
  const autosaveRef = useRef(autosave);
  autosaveRef.current = autosave;

  const id = note?.id ?? null;
  const session = useMemo(
    () => (note ? new NoteSession(note, backend, () => autosaveRef.current) : null),
    [id], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const state = useSyncExternalStore(session?.subscribe ?? noSubscription, () => session?.getState() ?? null);

  useEffect(() => {
    if (!session) return;
    void session.refresh(); // `note` may come from a list that is slightly out of date
    const removeGuard = addExitGuard(async () => (autosaveRef.current ? session.flush() : !session.getState().dirty));
    return () => {
      removeGuard();
      if (autosaveRef.current) void session.flush();
    };
  }, [session]);

  // Turning auto-save on also saves what's already there.
  useEffect(() => session?.schedule(), [session, autosave]);
  useTauriEvent("notes-changed", () => void session?.refresh());
  useRefreshOnShow(() => void session?.refresh());

  return { session, state };
}
