import type { Editor } from "@tiptap/core";
import { useCallback, useEffect, useMemo, useState } from "react";
import { setSpellOptions, wordKey } from "../lib/editor/spelling";
import { spellService, type IgnoredWords } from "../services/spellService";
import { useSettings } from "./useSettings";
import { useTauriEvent } from "./useTauriEvent";

/** Ignored words of a note that hasn't been saved yet, so it has no id to store them under. */
export interface DraftWords {
  words: string[];
  onChange: (words: string[]) => void;
}

const NONE: IgnoredWords = { all: [], note: [] };

/** Connects an editor to the spelling settings and to the ignored words of its note. */
export function useSpelling(editor: Editor | null, noteId: string | null, draft?: DraftWords) {
  const { settings } = useSettings();
  const wanted = settings?.spellLanguage;
  /** Language in use; null = not available; undefined = not known yet. */
  const [language, setLanguage] = useState<string | null | undefined>(undefined);
  const [stored, setStored] = useState(NONE);

  useEffect(() => {
    if (!wanted) return;
    let current = true;
    spellService.status().then(
      (s) => current && setLanguage(s.language),
      () => current && setLanguage(null),
    );
    return () => {
      current = false;
    };
  }, [wanted]);

  const load = useCallback(() => {
    let current = true;
    spellService.ignored(noteId).then(
      (words) => current && setStored(words),
      () => {}, // keep the words we know
    );
    return () => {
      current = false;
    };
  }, [noteId]);
  useEffect(load, [load]);
  useTauriEvent("ignored-words-changed", load);

  const inNote = useMemo(() => new Set([...stored.note, ...(draft?.words ?? [])].map(wordKey)), [stored, draft?.words]);
  const enabled = Boolean(settings?.spellcheck && language);
  const autocorrect = Boolean(settings?.autocorrect);

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    setSpellOptions(editor, { enabled, autocorrect, language: language ?? "", ignored: new Set([...stored.all.map(wordKey), ...inNote]) });
  }, [editor, enabled, autocorrect, language, stored, inNote]);

  const ignore = async (word: string, everywhere: boolean) => {
    if (everywhere) await spellService.ignore(word, null);
    else if (noteId) await spellService.ignore(word, noteId);
    else draft?.onChange([...new Set([...draft.words, wordKey(word)])]);
  };

  /** Removes a word from every list that applies to this note. */
  const stopIgnoring = async (word: string) => {
    const key = wordKey(word);
    if (draft?.words.includes(key)) draft.onChange(draft.words.filter((w) => w !== key));
    if (noteId && stored.note.includes(key)) await spellService.stopIgnoring(word, noteId);
    if (stored.all.includes(key)) await spellService.stopIgnoring(word, null);
  };

  return {
    /** Use the browser's own checker when Windows can't check any language. */
    useBrowser: Boolean(settings?.spellcheck && language === null),
    ignore,
    stopIgnoring,
  };
}
