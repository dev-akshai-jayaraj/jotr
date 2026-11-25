import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { hexToRgba } from "../lib/format";
import type { Tag } from "../types";
import { CheckIcon } from "./Icons";

interface Props {
  tags: Tag[];
  selected: string[];
  onChange: (ids: string[]) => void;
  /** Show Alt+1..9 hints on the first nine tags. */
  showHotkeys?: boolean;
  emptyHint?: ReactNode;
}

/** Multi-select tag chips. Arrow keys move between chips; Space/Enter toggles. */
export function TagSelector({ tags, selected, onChange, showHotkeys, emptyHint }: Props) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const toggle = (id: string) =>
    onChange(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]);

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const delta = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!delta) return;
    e.preventDefault();
    const next = (index + delta + tags.length) % tags.length;
    refs.current[next]?.focus();
  };

  if (tags.length === 0) {
    return <p className="text-xs text-ink-500">{emptyHint ?? "No tags yet."}</p>;
  }

  return (
    <div role="group" aria-label="Tags" className="flex flex-wrap gap-1.5">
      {tags.map((tag, i) => {
        const on = selected.includes(tag.id);
        return (
          <button
            key={tag.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            aria-pressed={on}
            onClick={() => toggle(tag.id)}
            onKeyDown={(e) => onKeyDown(e, i)}
            title={showHotkeys && i < 9 ? `Alt+${i + 1}` : undefined}
            className={`focus-ring inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition duration-150 active:scale-95 ${
              on
                ? "text-ink-900 dark:text-white"
                : "border-ink-200 text-ink-600 hover:bg-ink-100 dark:border-ink-700 dark:text-ink-300 dark:hover:bg-ink-800"
            }`}
            style={on ? { backgroundColor: hexToRgba(tag.color, 0.2), borderColor: tag.color } : undefined}
          >
            {on ? (
              <CheckIcon width={12} height={12} className="anim-pop" style={{ color: tag.color }} strokeWidth={3} />
            ) : (
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: tag.color }} />
            )}
            {tag.name}
            {showHotkeys && i < 9 && <kbd className="ml-0.5 text-[10px] text-ink-400">{i + 1}</kbd>}
          </button>
        );
      })}
    </div>
  );
}
