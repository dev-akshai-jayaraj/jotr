import { showToast, type MenuItem } from "../components/Overlays";
import { IMG_SCHEME, resolveImageSrc } from "./images";

/** The clipboard only takes PNG, so other formats are converted (an animation keeps its first frame). */
async function toPng(url: string): Promise<Blob> {
  const img = new Image();
  img.crossOrigin = "anonymous"; // without this, the canvas can't be read back
  img.src = url;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  canvas.getContext("2d")!.drawImage(img, 0, 0);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("No image"))), "image/png"));
}

/** Copies the picture itself, so it can be pasted into any app. */
export async function copyImage(src: string): Promise<void> {
  const url = resolveImageSrc(src);
  try {
    if (!url) throw new Error("Not an image Jotr can show");
    // Passed as a promise so the clipboard still counts this as the user's click.
    await navigator.clipboard.write([new ClipboardItem({ "image/png": toPng(url) })]);
    showToast("Image copied");
  } catch {
    showToast(
      src.startsWith(IMG_SCHEME) ? "This image couldn't be copied." : "This website doesn't allow its image to be copied. Copy its address instead.",
      { error: true },
    );
  }
}

async function copyAddress(src: string) {
  try {
    await navigator.clipboard.writeText(src);
    showToast("Address copied");
  } catch {
    showToast("The address couldn't be copied.", { error: true });
  }
}

/** Right-click options for an image in a note. */
export function imageMenu(src: string): MenuItem[] {
  const items: MenuItem[] = [{ label: "Copy image", run: () => void copyImage(src) }];
  if (/^https?:\/\//i.test(src)) items.push({ label: "Copy image address", run: () => void copyAddress(src) });
  return items;
}
