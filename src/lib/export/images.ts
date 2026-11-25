import { resolveImageSrc } from "../images";

export interface LoadedImage {
  dataUrl: string;
  bytes: Uint8Array;
  /** Pixel size after down-scaling. */
  width: number;
  height: number;
  type: "png" | "jpg";
}

export type ImageMap = Map<string, LoadedImage | null>;

const MAX_PX = 1600;

/**
 * Loads an image and re-encodes it through a canvas. This normalizes every
 * format (incl. WebP, which Word can't embed) to PNG/JPEG and caps its size.
 * Returns null when the image can't be loaded (missing file, blocked remote image).
 */
async function loadOne(src: string): Promise<LoadedImage | null> {
  const url = resolveImageSrc(src);
  if (!url) return null;
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = url;
  try {
    await img.decode();
  } catch {
    return null;
  }
  if (!img.naturalWidth || !img.naturalHeight) return null;
  const scale = Math.min(1, MAX_PX / img.naturalWidth);
  const width = Math.max(1, Math.round(img.naturalWidth * scale));
  const height = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const photo = /\.jpe?g(\?|$)/i.test(src);
  if (photo) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(img, 0, 0, width, height);
  let dataUrl: string;
  try {
    dataUrl = photo ? canvas.toDataURL("image/jpeg", 0.9) : canvas.toDataURL("image/png");
  } catch {
    return null; // cross-origin image without CORS: canvas is tainted
  }
  const bin = atob(dataUrl.slice(dataUrl.indexOf(",") + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { dataUrl, bytes, width, height, type: photo ? "jpg" : "png" };
}

export async function loadImages(sources: string[]): Promise<ImageMap> {
  const entries = await Promise.all(sources.map(async (s) => [s, await loadOne(s)] as const));
  return new Map(entries);
}

/** Fits an image inside a box, never enlarging it. */
export function fit(w: number, h: number, maxW: number, maxH: number) {
  const s = Math.min(1, maxW / w, maxH / h);
  return { width: Math.round(w * s), height: Math.round(h * s) };
}
