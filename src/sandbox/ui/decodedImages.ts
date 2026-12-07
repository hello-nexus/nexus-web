// Images this document already decoded, held so they stay loaded while a sprite can flip back to them; the browser may still discard their pixels.

/** Cap on the summed nominal decoded size, at four bytes a pixel, that covers a full tank plus one prism and radiant species; the oldest entry goes first. */
const MAX_DECODED_BYTES = 64 * 1024 * 1024;
/** Entry cap for sources whose size reads as zero. */
const MAX_ENTRIES = 256;
/** What an entry weighs when the image reports no size. */
const MIN_BYTES = 4096;

/** Only sources the worker or a host URL names stably; a data URL carries its bytes, so keeping one would keep the string alive. */
const REMEMBERABLE = /^(blob:|https:)/i;

const held = new Map<string, { img: HTMLImageElement; bytes: number }>();
let total = 0;

export function isRemembered(src: string): boolean {
  return held.has(src);
}

/** The held Image for `src`, if any. */
export function heldImage(src: string): HTMLImageElement | undefined {
  return held.get(src)?.img;
}

/** Marks `src` the newest entry when held. */
export function touchDecoded(src: string): void {
  const e = held.get(src);
  if (!e) return;
  held.delete(src);
  held.set(src, e);
}

export function rememberDecoded(src: string, img: HTMLImageElement): void {
  if (!REMEMBERABLE.test(src)) return;
  const old = held.get(src);
  if (old) {
    total -= old.bytes;
    held.delete(src);
  }
  const bytes = Math.max(MIN_BYTES, (img.naturalWidth || 0) * (img.naturalHeight || 0) * 4);
  held.set(src, { img, bytes });
  total += bytes;
  while ((total > MAX_DECODED_BYTES || held.size > MAX_ENTRIES) && held.size > 1) {
    const [oldest, e] = held.entries().next().value as [string, { bytes: number }];
    held.delete(oldest);
    total -= e.bytes;
  }
}

export function decodedStats(): { entries: number; bytes: number } {
  return { entries: held.size, bytes: total };
}

export function clearDecoded(): void {
  held.clear();
  total = 0;
}

export const DECODED_LIMITS = { MAX_DECODED_BYTES, MAX_ENTRIES } as const;
