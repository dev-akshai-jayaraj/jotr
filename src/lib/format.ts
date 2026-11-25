export const PRESET_COLORS = [
  "#3B82F6", "#22C55E", "#F59E0B", "#A855F7", "#EF4444",
  "#06B6D4", "#EC4899", "#14B8A6", "#F97316", "#64748B",
];

export function isValidHex(color: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(color.trim());
}

export function hexToRgba(hex: string, alpha: number): string {
  if (!isValidHex(hex)) return `rgba(100,116,139,${alpha})`;
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

const dateFmt = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : dateFmt.format(d);
}

const fullDateFmt = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });

/** e.g. "Tue, 24 Nov 2026, 8:15 pm" (locale-dependent). */
export function formatFullDate(iso: string | Date): string {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return Number.isNaN(d.getTime()) ? String(iso) : fullDateFmt.format(d);
}

/** e.g. "Tue, 24 Nov 2026". */
export function formatDay(d: Date): string {
  return dayFmt.format(d);
}

export function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.round(diff / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr} h ago`;
  const days = Math.round(hr / 24);
  if (days < 7) return `${days} d ago`;
  return formatDate(iso);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** "Super+Q" -> "Win + Q" */
export function displayShortcut(accel: string | null | undefined): string {
  if (!accel) return "None";
  return accel
    .split("+")
    .map((p) => (p === "Super" ? "Win" : p))
    .join(" + ");
}

const MODIFIER_CODES = new Set([
  "ControlLeft", "ControlRight", "ShiftLeft", "ShiftRight",
  "AltLeft", "AltRight", "MetaLeft", "MetaRight", "OSLeft", "OSRight",
]);

/** Converts a keydown into an accelerator like "Ctrl+Shift+Q", or null if incomplete. */
export function shortcutFromEvent(e: {
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}): string | null {
  if (MODIFIER_CODES.has(e.code)) return null;
  let key = e.code;
  if (key.startsWith("Key")) key = key.slice(3);
  else if (key.startsWith("Digit")) key = key.slice(5);
  const parts: string[] = [];
  if (e.ctrlKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  if (e.metaKey) parts.push("Super");
  if (parts.length === 0) return null;
  parts.push(key);
  return parts.join("+");
}
