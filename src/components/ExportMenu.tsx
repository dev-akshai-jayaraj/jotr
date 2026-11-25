import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { exportNotes, openExported, type ExportKind } from "../lib/export";
import { errorMessage } from "../services/settingsService";
import type { Note } from "../types";
import { CheckIcon, DownloadIcon } from "./Icons";

interface Props {
  /** Notes to export, resolved when the user picks a format. */
  getNotes: () => Note[];
  /** "button" shows a labelled button; "icon" a compact icon button. */
  variant?: "button" | "icon";
  label?: string;
  /** Preferred side to line the menu up with (it flips if there isn't room). */
  align?: "left" | "right";
  disabled?: boolean;
  /** Set false where Tab order should skip it (e.g. popup header). */
  focusable?: boolean;
  /** Smaller menu without descriptions (popup). */
  compact?: boolean;
  /** Ctrl+Shift+E opens/closes this menu. */
  hotkey?: boolean;
  className?: string;
}

type Status =
  | { kind: "idle" }
  | { kind: "working"; format: ExportKind }
  | { kind: "done"; path: string }
  | { kind: "error"; message: string };

const FORMATS: { kind: ExportKind; key: string; title: string; hint: string; badge: string; color: string }[] = [
  { kind: "pdf", key: "P", title: "PDF", hint: "Best for sharing and printing", badge: "PDF", color: "#B4232C" },
  { kind: "docx", key: "W", title: "Word", hint: "Editable in Microsoft Word", badge: "W", color: "#2B579A" },
  { kind: "md", key: "M", title: "Markdown", hint: "Plain text for other note apps", badge: "MD", color: "#3D3D3D" },
];

export const EXPORT_HOTKEY_LABEL = "Ctrl+Shift+E";

const GAP = 6; // px between trigger and menu
const MARGIN = 8; // px kept clear of the window edges

export function ExportMenu({
  getNotes,
  variant = "button",
  label = "Export",
  align = "right",
  disabled,
  focusable = true,
  compact,
  hotkey,
  className = "",
}: Props) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [pos, setPos] = useState<{ top: number; left: number; origin: string } | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const viaKeyboard = useRef(false);

  const show = (keyboard = false) => {
    if (disabled) return;
    returnFocus.current = document.activeElement as HTMLElement | null;
    viaKeyboard.current = keyboard;
    setStatus({ kind: "idle" });
    setPos(null);
    setOpen(true);
  };
  const close = (restoreFocus = true) => {
    if (status.kind === "working") return;
    setOpen(false);
    setStatus({ kind: "idle" });
    if (restoreFocus) setTimeout(() => returnFocus.current?.focus?.(), 0);
  };

  /**
   * Places the menu in the window (it's rendered at the top level, so scrolling or
   * clipping containers can't cut it off). Prefers below the trigger, lined up with
   * the requested side; flips above / to the other side when there isn't room.
   */
  const place = () => {
    const t = trigger.current?.getBoundingClientRect();
    const m = menu.current;
    if (!t || !m) return;
    const w = m.offsetWidth;
    const h = m.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let left = align === "right" ? t.right - w : t.left;
    if (left < MARGIN) left = t.left; // not enough room on the left: line up with the trigger's left edge
    if (left + w > vw - MARGIN) left = t.right - w; // …or its right edge
    left = Math.max(MARGIN, Math.min(left, vw - w - MARGIN));

    const below = t.bottom + GAP;
    const fitsBelow = below + h <= vh - MARGIN;
    const top = fitsBelow || t.top - GAP - h < MARGIN ? Math.min(below, vh - h - MARGIN) : t.top - GAP - h;

    const vertical = top >= t.bottom ? "top" : "bottom";
    const horizontal = left + w / 2 < t.left + t.width / 2 ? "right" : "left";
    setPos({ top: Math.max(MARGIN, top), left, origin: `${vertical} ${horizontal}` });
  };

  // Position before paint, and again whenever the content changes size (e.g. "Exported" state).
  useLayoutEffect(() => {
    if (open) place();
  }, [open, status.kind]); // eslint-disable-line react-hooks/exhaustive-deps

  // Focus: the first item only when opened from the keyboard; otherwise the menu itself
  // (so P / W / M and arrows still work without a focus outline appearing).
  useEffect(() => {
    if (!open || !pos) return;
    const first = menu.current?.querySelector<HTMLElement>("[role=menuitem]");
    if (viaKeyboard.current && first) first.focus();
    else menu.current?.focus();
  }, [open, pos === null]); // eslint-disable-line react-hooks/exhaustive-deps

  // Click outside closes; resizing repositions; scrolling the page underneath closes.
  useEffect(() => {
    if (!open) return;
    const inside = (n: EventTarget | null) => !!n && (menu.current?.contains(n as Node) || trigger.current?.contains(n as Node));
    const onDown = (e: MouseEvent) => {
      if (!inside(e.target)) close(false);
    };
    const onScroll = (e: Event) => {
      if (!inside(e.target)) close(false);
    };
    const onResize = () => place();
    window.addEventListener("mousedown", onDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  });

  // Global shortcut.
  const toggleRef = useRef(() => {});
  toggleRef.current = () => (open ? close() : show(true));
  useEffect(() => {
    if (!hotkey) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && !e.altKey && e.code === "KeyE") {
        e.preventDefault();
        toggleRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hotkey]);

  const run = async (format: ExportKind) => {
    if (status.kind === "working") return;
    setStatus({ kind: "working", format });
    try {
      const path = await exportNotes(getNotes(), format);
      if (path) setStatus({ kind: "done", path });
      else close(); // cancelled in the save dialog
    } catch (e) {
      setStatus({ kind: "error", message: errorMessage(e) });
    }
  };

  const onMenuKey = (e: ReactKeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.key === "Tab") {
      close();
      return;
    }
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const f = FORMATS.find((x) => x.key.toLowerCase() === e.key.toLowerCase());
    if (f && status.kind !== "done") {
      e.preventDefault();
      e.stopPropagation();
      void run(f.kind);
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      e.stopPropagation();
      const items = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]:not(:disabled)") ?? []);
      const i = items.indexOf(document.activeElement as HTMLButtonElement);
      const next = i === -1 ? (e.key === "ArrowDown" ? 0 : items.length - 1) : (i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
    }
  };

  const fileName = status.kind === "done" ? status.path.split(/[\\/]/).pop() : "";
  const shortcutTitle = hotkey ? `${label} (${EXPORT_HOTKEY_LABEL})` : label;
  const toggle = () => (open ? close() : show(false));

  const item =
    "flex w-full items-center gap-3 rounded-lg text-left outline-none transition-colors duration-100 hover:bg-ink-100 focus-visible:bg-ink-100 focus:bg-ink-100 disabled:opacity-60 dark:hover:bg-ink-800 dark:focus:bg-ink-800";

  const panel = open
    ? createPortal(
        <div
          ref={menu}
          role="menu"
          aria-label="Export format"
          tabIndex={-1}
          onKeyDown={onMenuKey}
          style={{
            position: "fixed",
            top: pos?.top ?? 0,
            left: pos?.left ?? 0,
            transformOrigin: pos?.origin,
            visibility: pos ? "visible" : "hidden",
          }}
          className={`${pos ? "anim-scale-in" : ""} z-[80] rounded-xl border border-ink-200 bg-ink-50 p-1.5 text-ink-900 shadow-[0_18px_44px_-14px_color-mix(in_srgb,var(--color-ink-950)_45%,transparent)] outline-none dark:border-ink-700 dark:bg-ink-850 dark:text-ink-100 ${
            compact ? "w-52" : "w-64"
          }`}
        >
          {status.kind === "done" ? (
            <div className="p-2" role="status">
              <div className="flex items-center gap-2 text-sm font-medium">
                <span className="anim-pop flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500 text-white">
                  <CheckIcon width={11} height={11} strokeWidth={3} />
                </span>
                Exported
              </div>
              <p className="mt-1 truncate text-xs text-ink-500" title={status.path}>
                {fileName}
              </p>
              <div className="mt-3 flex gap-1.5">
                <button
                  type="button"
                  role="menuitem"
                  className="btn-primary flex-1 justify-center py-1! text-xs!"
                  onClick={() => void openExported(status.path, false).then(() => close(), (e) => setStatus({ kind: "error", message: errorMessage(e) }))}
                >
                  Open
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="btn-secondary flex-1 justify-center py-1! text-xs!"
                  onClick={() => void openExported(status.path, true).then(() => close(), (e) => setStatus({ kind: "error", message: errorMessage(e) }))}
                >
                  Show in folder
                </button>
              </div>
            </div>
          ) : (
            <>
              <p className="px-2.5 pt-1 pb-1.5 text-[10px] font-semibold tracking-wide text-ink-500 uppercase">Export as</p>
              {FORMATS.map((f) => {
                const busy = status.kind === "working" && status.format === f.kind;
                return (
                  <button
                    key={f.kind}
                    type="button"
                    role="menuitem"
                    disabled={status.kind === "working"}
                    onClick={() => void run(f.kind)}
                    className={`${item} ${compact ? "px-2 py-1.5" : "px-2 py-2"}`}
                  >
                    <span
                      className={`flex shrink-0 items-center justify-center rounded-md font-bold tracking-tight text-white shadow-sm ${
                        compact ? "h-6 w-6 text-[8px]" : "h-8 w-8 text-[10px]"
                      }`}
                      style={{ backgroundColor: f.color }}
                    >
                      {f.badge}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">
                        {compact ? f.title : f.kind === "md" ? "Markdown file" : `${f.title} document`}
                      </span>
                      {!compact && <span className="block truncate text-[11px] text-ink-500">{busy ? "Preparing…" : f.hint}</span>}
                    </span>
                    {busy ? (
                      <span className="anim-spin h-4 w-4 shrink-0 rounded-full border-2 border-ink-300 border-t-accent-500" aria-hidden />
                    ) : (
                      <kbd className="kbd shrink-0" aria-label={`Press ${f.key}`}>
                        {f.key}
                      </kbd>
                    )}
                  </button>
                );
              })}
              {status.kind === "error" && (
                <p role="alert" className="mx-2 mt-1 mb-1 text-xs text-red-600 dark:text-red-400">
                  {status.message}
                </p>
              )}
            </>
          )}
        </div>,
        document.body,
      )
    : null;

  return (
    <div className={`relative ${className}`}>
      {variant === "button" ? (
        <button
          ref={trigger}
          type="button"
          className="btn-secondary"
          disabled={disabled}
          aria-haspopup="menu"
          aria-expanded={open}
          title={shortcutTitle}
          onClick={toggle}
        >
          <DownloadIcon width={14} height={14} /> {label}
        </button>
      ) : (
        <button
          ref={trigger}
          type="button"
          className={`icon-btn ${open ? "bg-ink-100 text-ink-900 dark:bg-ink-700 dark:text-white" : ""}`}
          disabled={disabled}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={label}
          title={shortcutTitle}
          tabIndex={focusable ? undefined : -1}
          onClick={toggle}
        >
          <DownloadIcon width={14} height={14} />
        </button>
      )}
      {panel}
    </div>
  );
}
