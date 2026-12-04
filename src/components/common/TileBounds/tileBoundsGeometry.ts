// Pure placement math for popups that may be confined to a tile. No React, so it tests directly.

export interface BoundsRect { left: number; top: number; right: number; bottom: number }
export type TooltipSide = 'top' | 'bottom' | 'left' | 'right';

/** The viewport narrowed to the tile's box. A missing or empty box (not laid out) leaves the viewport. */
export function popupBounds(
  el: Element | null | undefined,
  viewport: { width: number; height: number } = { width: window.innerWidth, height: window.innerHeight },
): BoundsRect {
  const view = { left: 0, top: 0, right: viewport.width, bottom: viewport.height };
  if (!el) return view;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return view;
  const left = Math.max(view.left, r.left);
  const top = Math.max(view.top, r.top);
  return { left, top, right: Math.max(left, Math.min(view.right, r.right)), bottom: Math.max(top, Math.min(view.bottom, r.bottom)) };
}

/** `value` held so a box of `size` sits inside lo..hi with `margin` to spare; a box too big pins to the low margin. */
export function clampAxis(value: number, size: number, lo: number, hi: number, margin: number): number {
  const max = hi - size - margin;
  return Math.max(lo + margin, Math.min(value, max));
}

const OPPOSITE: Record<TooltipSide, TooltipSide> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

function fits(side: TooltipSide, a: BoundsRect, w: number, h: number, bounds: BoundsRect, offset: number, margin: number): boolean {
  switch (side) {
    case 'bottom': return a.bottom + offset + h <= bounds.bottom - margin;
    case 'top': return a.top - offset - h >= bounds.top + margin;
    case 'right': return a.right + offset + w <= bounds.right - margin;
    default: return a.left - offset - w >= bounds.left + margin;
  }
}

/** The preferred side, or its opposite when only the opposite has room. Used only inside a tile. */
export function flipSide(side: TooltipSide, anchor: BoundsRect, w: number, h: number, bounds: BoundsRect, offset: number, margin: number): TooltipSide {
  if (fits(side, anchor, w, h, bounds, offset, margin)) return side;
  const other = OPPOSITE[side];
  return fits(other, anchor, w, h, bounds, offset, margin) ? other : side;
}

/** Top-left of a tooltip of w by h beside `anchor` on `side`, shifted to stay inside `bounds`. */
export function placeTooltip(
  side: TooltipSide,
  anchor: BoundsRect,
  w: number,
  h: number,
  bounds: BoundsRect,
  offset: number,
  margin: number,
  flip = false,
): { top: number; left: number } {
  const s = flip ? flipSide(side, anchor, w, h, bounds, offset, margin) : side;
  const cx = anchor.left + (anchor.right - anchor.left) / 2 - w / 2;
  const cy = anchor.top + (anchor.bottom - anchor.top) / 2 - h / 2;
  let top: number;
  let left: number;
  if (s === 'bottom') { top = anchor.bottom + offset; left = cx; }
  else if (s === 'top') { top = anchor.top - offset - h; left = cx; }
  else if (s === 'right') { top = cy; left = anchor.right + offset; }
  else { top = cy; left = anchor.left - offset - w; }
  return {
    top: clampAxis(top, h, bounds.top, bounds.bottom, margin),
    left: clampAxis(left, w, bounds.left, bounds.right, margin),
  };
}

/**
 * Caps a popup element to the box it must stay inside: it shrinks and scrolls instead of spilling out.
 * `lift` lifts the element's own CSS min-width, which would otherwise hold it wider than a small tile.
 * Reapplied on each placement, so a bigger box lets it grow back.
 */
export function fitToBounds(el: HTMLElement, bounds: BoundsRect, margin: number, lift = false): void {
  el.style.maxWidth = '';
  el.style.maxHeight = '';
  const cssMax = parseFloat(getComputedStyle(el).maxWidth);
  const w = Math.max(0, bounds.right - bounds.left - 2 * margin);
  const h = Math.max(0, bounds.bottom - bounds.top - 2 * margin);
  el.style.maxWidth = `${Number.isFinite(cssMax) ? Math.min(cssMax, w) : w}px`;
  el.style.maxHeight = `${h}px`;
  el.style.overflow = 'auto';
  if (lift) el.style.minWidth = '0';
}
