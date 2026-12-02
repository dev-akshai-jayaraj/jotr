import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { relativeTime } from "../lib/format";
import { noteName, noteSnippet, noteTitle } from "../lib/markdown";
import type { Note } from "../types";
import { PinIcon, PlusIcon, SearchIcon } from "./Icons";

interface Props {
  notes: Note[];
  currentId: string | null;
  onSelect: (id: string | null) => void;
  onClose: () => void;
}

/** Searchable list of saved notes inside the capture popup. ↑/↓ to move, Enter to open, Esc to close. */
export function NoteSwitcher({ notes, currentId, onSelect, onClose }: Props) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? notes.filter((n) => n.content.toLowerCase().includes(q)) : notes;
  }, [notes, query]);

  // Row 0 is "New note"; rows 1..n are notes.
  const rows: (Note | null)[] = useMemo(() => [null, ...filtered], [filtered]);
  const [active, setActive] = useState(() => Math.max(0, rows.findIndex((r) => (r?.id ?? null) === currentId)));
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => setActive((a) => Math.min(a, rows.length - 1)), [rows.length]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-row="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown") setActive((a) => Math.min(rows.length - 1, a + 1));
    else if (e.key === "ArrowUp") setActive((a) => Math.max(0, a - 1));
    else if (e.key === "Enter") onSelect(rows[active]?.id ?? null);
    else if (e.key === "Escape" || (e.ctrlKey && e.key.toLowerCase() === "l")) onClose();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div className="absolute inset-0 z-20 flex" onKeyDown={onKeyDown}>
      <div className="anim-panel-left flex w-80 max-w-[75%] flex-col border-r border-ink-200 bg-ink-50 shadow-[12px_0_40px_-16px_color-mix(in_srgb,var(--color-ink-950)_50%,transparent)] dark:border-ink-700 dark:bg-ink-850">
        <div className="relative border-b border-ink-100 p-2 dark:border-ink-800">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-ink-400" width={14} height={14} />
          <input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(e.target.value ? 1 : 0);
            }}
            placeholder="Find a note…"
            aria-label="Find a note"
            className="input w-full py-1.5 pl-8 text-xs"
          />
        </div>
        <ul ref={listRef} role="listbox" aria-label="Notes" className="flex-1 overflow-y-auto p-1">
          {rows.map((n, i) => {
            const selected = (n?.id ?? null) === currentId;
            return (
              <li
                key={n?.id ?? "new"}
                data-row={i}
                role="option"
                aria-selected={i === active}
                onMouseEnter={() => setActive(i)}
                onClick={() => onSelect(n?.id ?? null)}
                className={`cursor-pointer rounded-lg px-2.5 py-2 transition-colors duration-100 ${i === active ? "bg-accent-50 dark:bg-accent-500/10" : ""} ${
                  selected ? "ring-1 ring-accent-400/60" : ""
                }`}
              >
                {n ? (
                  <>
                    <div className="flex items-center gap-1.5">
                      {n.isPinned && <PinIcon width={11} height={11} className="shrink-0 text-accent-500" />}
                      <span className="truncate text-xs font-medium">{noteName(n)}</span>
                      <span className="ml-auto shrink-0 text-[10px] text-ink-400">{relativeTime(n.createdAt)}</span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1">
                      {n.tags.map((t) => (
                        <span key={t.id} className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: t.color }} title={t.name} />
                      ))}
                      <span className="truncate text-[11px] text-ink-500">{n.title.trim() ? noteTitle(n.content) : noteSnippet(n.content)}</span>
                    </div>
                  </>
                ) : (
                  <div className="flex items-center gap-1.5 text-xs font-medium text-accent-700 dark:text-accent-400">
                    <PlusIcon width={12} height={12} /> New note
                    <kbd className="kbd ml-auto">Ctrl+N</kbd>
                  </div>
                )}
              </li>
            );
          })}
          {filtered.length === 0 && <li className="px-3 py-4 text-center text-xs text-ink-500">{notes.length ? "No matches" : "No saved notes yet"}</li>}
        </ul>
      </div>
      <div className="anim-fade-in flex-1 bg-ink-900/25 backdrop-blur-[1px]" onClick={onClose} aria-hidden />
    </div>
  );
}
