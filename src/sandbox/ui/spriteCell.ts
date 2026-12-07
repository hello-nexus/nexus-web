export interface CellRect { sx: number; sy: number; sw: number; sh: number }

/** The source rectangle of one atlas cell, for an atlas fitted to `cols * w` CSS px wide and a cell box of `w` by `h`. */
export function cellSource(naturalWidth: number, cols: number, w: number, h: number, frame: number): CellRect {
  const sw = naturalWidth / cols;
  const sh = h / ((cols * w) / naturalWidth);
  return { sx: (frame % cols) * sw, sy: Math.floor(frame / cols) * sh, sw, sh };
}

const MAX_SHEETS = 64;
const sheets = new Map<string, HTMLImageElement>();

/** The one Image for an atlas source, shared by the decode hold and the drawing so a source is fetched and decoded once. */
export function sheetImage(src: string): HTMLImageElement {
  let img = sheets.get(src);
  if (img) {
    sheets.delete(src);
  } else {
    img = new window.Image();
    img.src = src;
    if (sheets.size >= MAX_SHEETS) sheets.delete(sheets.keys().next().value as string);
  }
  sheets.set(src, img);
  return img;
}

const MAX_CELLS = 512;
const cells = new Map<string, string>();
const pending = new Map<string, Promise<void>>();
const sheetIds = new WeakMap<HTMLImageElement, number>();
let nextSheetId = 1;

export function cellKey(img: HTMLImageElement, cols: number, frame: number, w: number, h: number): string {
  let id = sheetIds.get(img);
  if (!id) { id = nextSheetId++; sheetIds.set(img, id); }
  return `${id}|${cols}|${frame}|${w}|${h}`;
}

export function cachedCell(key: string): string | undefined {
  const url = cells.get(key);
  if (url) { cells.delete(key); cells.set(key, url); }
  return url;
}

/** Crops one atlas cell into its own small image once; resolves when its blob URL is cached. */
export function requestCell(img: HTMLImageElement, cols: number, frame: number, w: number, h: number): Promise<void> {
  const key = cellKey(img, cols, frame, w, h);
  if (cells.has(key)) return Promise.resolve();
  let p = pending.get(key);
  if (p) return p;
  p = new Promise<void>((resolve) => {
    const run = () => {
      if (!img.naturalWidth) { resolve(); return; }
      const r = cellSource(img.naturalWidth, cols, w, h, frame);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(r.sw));
      canvas.height = Math.max(1, Math.round(r.sh));
      const ctx = canvas.getContext('2d');
      if (!ctx) { resolve(); return; }
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, Math.round(r.sx), Math.round(r.sy), canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => {
        if (blob) {
          cells.set(key, URL.createObjectURL(blob));
          while (cells.size > MAX_CELLS) {
            const [oldKey, oldUrl] = cells.entries().next().value as [string, string];
            cells.delete(oldKey);
            URL.revokeObjectURL(oldUrl);
          }
        }
        resolve();
      });
    };
    if (img.complete) run(); else img.addEventListener('load', run, { once: true });
  }).finally(() => { pending.delete(key); });
  pending.set(key, p);
  return p;
}

export function cellCount(): number {
  return cells.size;
}
