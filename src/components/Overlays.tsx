import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";

/**
 * The window's right-click menu and short messages. Both are drawn at the top of the
 * window, so they're never cut off by, or click through to, what's underneath.
 */

export interface MenuItem {
  label: string;
  run: () => void;
  /** Shown in bold, e.g. spelling suggestions. */
  strong?: boolean;
  disabled?: boolean;
}

interface Menu {
  x: number;
  y: number;
  /** Groups are separated by a line. Empty groups are skipped. */
  groups: MenuItem[][];
  onClose?: () => void;
}

interface Toast {
  id: number;
  text: string;
  error?: boolean;
  action?: { label: string; run: () => void };
}

let state: { menu: Menu | null; toast: Toast | null } = { menu: null, toast: null };
const listeners = new Set<() => void>();
function update(patch: Partial<typeof state>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

let toastId = 0;

/** Opens the menu. Returns a function that replaces its items while this menu is still open. */
export function showMenu(menu: Menu): (groups: MenuItem[][]) => void {
  let current = menu;
  update({ menu });
  return (groups) => {
    if (state.menu !== current) return;
    current = { ...current, groups };
    update({ menu: current });
  };
}

export function showToast(text: string, options: Omit<Toast, "id" | "text"> = {}) {
  update({ toast: { id: ++toastId, text, ...options } });
}

export const hideToast = () => update({ toast: null });

export function Overlays() {
  const { menu, toast } = useSyncExternalStore(subscribe, () => state);
  return (
    <>
      {menu && <ContextMenu menu={menu} />}
      {toast && <ToastMessage key={toast.id} toast={toast} />}
    </>
  );
}

function ContextMenu({ menu }: { menu: Menu }) {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: menu.x, top: menu.y });
  const groups = menu.groups.filter((g) => g.length);

  const close = () => {
    update({ menu: null });
    menu.onClose?.();
  };
  const closeRef = useRef(close);
  closeRef.current = close;

  // Keep the whole menu inside the window, which can be small.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const margin = 6;
    setPlace({
      left: Math.max(margin, Math.min(menu.x, window.innerWidth - el.offsetWidth - margin)),
      top: Math.max(margin, Math.min(menu.y, window.innerHeight - el.offsetHeight - margin)),
    });
    // Also when suggestions arrive, so Enter picks the first one.
    el.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
  }, [menu]);

  useEffect(() => {
    const onDown = (e: Event) => !ref.current?.contains(e.target as Node) && closeRef.current();
    const onGone = () => closeRef.current();
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("wheel", onDown, { capture: true, passive: true });
    window.addEventListener("resize", onGone);
    window.addEventListener("blur", onGone);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("wheel", onDown, true);
      window.removeEventListener("resize", onGone);
      window.removeEventListener("blur", onGone);
    };
  }, []);

  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation(); // e.g. Esc closes this menu, not the popup
    const buttons = [...(ref.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown") buttons[(at + 1) % buttons.length]?.focus();
    else if (e.key === "ArrowUp") buttons[(at - 1 + buttons.length) % buttons.length]?.focus();
    else if (e.key === "Escape" || e.key === "Tab") close();
    else return;
    e.preventDefault();
  };

  if (!groups.length) return null;
  return (
    <div
      ref={ref}
      role="menu"
      tabIndex={-1}
      style={place}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => e.preventDefault()}
      className="anim-fade-in fixed z-[70] max-h-[calc(100vh-12px)] max-w-72 min-w-44 overflow-y-auto rounded-lg border border-ink-200 bg-ink-50 py-1 text-sm text-ink-900 shadow-xl outline-none dark:border-ink-700 dark:bg-ink-850 dark:text-ink-100"
    >
      {groups.map((group, g) => (
        <div key={g} className={g ? "mt-1 border-t border-ink-200 pt-1 dark:border-ink-700" : ""}>
          {group.map((item, i) => (
            <button
              key={i}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                close();
                item.run();
              }}
              className={`block w-full truncate px-3 py-1 text-left outline-none hover:bg-ink-200/60 focus:bg-ink-200/60 disabled:bg-transparent disabled:text-ink-500 dark:hover:bg-ink-800 dark:focus:bg-ink-800 ${item.strong ? "font-semibold" : ""}`}
            >
              {item.label}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

function ToastMessage({ toast }: { toast: Toast }) {
  useEffect(() => {
    const t = setTimeout(
      () => {
        if (state.toast?.id === toast.id) hideToast();
      },
      toast.action ? 8000 : toast.error ? 5000 : 2000,
    );
    return () => clearTimeout(t);
  }, [toast]);

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-14 z-[60] flex justify-center px-4">
      <div
        role={toast.error ? "alert" : "status"}
        className={`anim-pop pointer-events-auto flex items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium shadow-lg ${
          toast.error ? "bg-red-700 text-white" : "bg-ink-900 text-ivory dark:bg-ink-700"
        }`}
      >
        {toast.text}
        {toast.action && (
          <button
            type="button"
            className="focus-ring rounded font-semibold underline underline-offset-2"
            onClick={() => {
              hideToast();
              toast.action!.run();
            }}
          >
            {toast.action.label}
          </button>
        )}
      </div>
    </div>
  );
}
