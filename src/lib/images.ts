import { convertFileSrc, invoke } from "@tauri-apps/api/core";

/** Note text references stored images as `qnimg://<uuid>.<ext>`. */
export const IMG_SCHEME = "qnimg://";

/** Maps an image reference from note text to a URL the webview can load, or null if not allowed. */
export function resolveImageSrc(src: string): string | null {
  const s = src.trim();
  if (s.startsWith(IMG_SCHEME)) return convertFileSrc(s.slice(IMG_SCHEME.length), "qnimg");
  if (/^(https?:\/\/|data:image\/)/i.test(s)) return s;
  return null;
}

/** Stores an image (sent as raw bytes) and returns its `qnimg://` reference. */
export async function saveImage(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return invoke<string>("save_image", bytes);
}

export function isSafeLink(url: string): boolean {
  return /^(https?:\/\/|mailto:)/i.test(url.trim());
}

export function openLink(url: string) {
  return invoke<void>("open_link", { url });
}

/** Image files from a paste or drop event. */
export function imageFiles(list: FileList | DataTransferItemList | null | undefined): File[] {
  if (!list) return [];
  const out: File[] = [];
  for (const item of Array.from(list as ArrayLike<File | DataTransferItem>)) {
    const file = item instanceof File ? item : item.kind === "file" ? item.getAsFile() : null;
    if (file && file.type.startsWith("image/")) out.push(file);
  }
  return out;
}

/** All image references in a note, in order. */
export function imageRefs(content: string): { alt: string; src: string }[] {
  return Array.from(content.matchAll(/!\[([^\]\n]*)\]\(([^)\s]+)\)/g), (m) => ({ alt: m[1], src: m[2] }));
}
