import { hexToRgba } from "../lib/format";
import type { Tag } from "../types";

interface Props {
  tag: Tag;
  onClick?: () => void;
  title?: string;
}

/** Read-only tag chip, identical in popup and dashboard. */
export function TagBadge({ tag, onClick, title }: Props) {
  const className =
    "inline-flex max-w-full items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium text-ink-700 dark:text-ink-200";
  const style = { backgroundColor: hexToRgba(tag.color, 0.12), borderColor: hexToRgba(tag.color, 0.5) };
  const inner = (
    <>
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: tag.color }} />
      <span className="truncate">{tag.name}</span>
    </>
  );
  if (onClick) {
    return (
      <button type="button" onClick={onClick} title={title} className={`${className} hover:brightness-95 focus-ring`} style={style}>
        {inner}
      </button>
    );
  }
  return (
    <span className={className} style={style} title={title}>
      {inner}
    </span>
  );
}
