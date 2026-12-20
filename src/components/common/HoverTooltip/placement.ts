export interface Box {
  left: number;
  top: number;
}

/** Gap kept between a floating box and the viewport edge. */
export const VIEWPORT_MARGIN = 8;

/** Keeps a w x h box at (left, top) inside a vw x vh viewport; a box larger than the viewport pins to the margin. */
export function clampToViewport(left: number, top: number, w: number, h: number, vw: number, vh: number): Box {
  const m = VIEWPORT_MARGIN;
  const maxLeft = vw - w - m;
  const maxTop = vh - h - m;
  return {
    left: Math.max(m, Math.min(left, maxLeft)),
    top: Math.max(m, Math.min(top, maxTop)),
  };
}

/** Places a w x h box below and right of the point (x, y), flipping on each axis where it does not fit and the other side has more room, then clamps. */
export function placeAtPoint(x: number, y: number, w: number, h: number, vw: number, vh: number, gap: number): Box {
  const m = VIEWPORT_MARGIN;
  const roomRight = vw - m - (x + gap);
  const roomLeft = x - gap - m;
  const roomBelow = vh - m - (y + gap);
  const roomAbove = y - gap - m;
  const left = w <= roomRight || roomRight >= roomLeft ? x + gap : x - gap - w;
  const top = h <= roomBelow || roomBelow >= roomAbove ? y + gap : y - gap - h;
  return clampToViewport(left, top, w, h, vw, vh);
}
