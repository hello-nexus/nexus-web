// Width of one label in px. A canvas measures the real glyphs when there is one; without it, a full-width
// (CJK, kana, hangul, emoji) character counts as a whole em and any other as a fraction of one.
const NARROW_EM = 0.62;
const LABEL_GAP_PX = 12;

const WIDE = /[ᄀ-ᅟ⺀-〾ぁ-㏿㐀-䶿一-鿿가-힣豈-﫿＀-｠￠-￦]|\p{Extended_Pictographic}/u;

let measureContext: CanvasRenderingContext2D | null | undefined;

function canvasContext(): CanvasRenderingContext2D | null {
  if (measureContext === undefined) {
    try { measureContext = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d'); }
    catch { measureContext = null; }
  }
  return measureContext ?? null;
}

/** Drawn width of `text` in `fontSize` px of `family`. */
export function labelWidthPx(text: string, fontSize: number, family: string): number {
  const ctx = canvasContext();
  if (ctx) {
    ctx.font = `${fontSize}px ${family}`;
    const measured = ctx.measureText(text).width;
    if (measured > 0) return measured;
  }
  let em = 0;
  for (const ch of text) em += WIDE.test(ch) ? 1 : NARROW_EM;
  return em * fontSize;
}

/** The most x ticks whose labels fit side by side across `plotWidth`, never more than `requested`. */
export function fitXTickCount(requested: number, plotWidth: number, widestLabelPx: number): number {
  if (requested <= 1) return requested;
  const fits = Math.floor(plotWidth / (widestLabelPx + LABEL_GAP_PX)) + 1;
  return Math.max(1, Math.min(requested, fits));
}
