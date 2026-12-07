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
