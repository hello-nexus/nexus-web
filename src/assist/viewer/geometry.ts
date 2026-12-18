// Scaling and input mapping for the rep's view of the customer's window. The
// customer's viewport is canonical: it is drawn at one uniform scale, centered,
// and every rep pointer position is mapped back to customer client coordinates.

export interface Size {
  w: number;
  h: number;
}

export interface Fit {
  scale: number;
  width: number;
  height: number;
  left: number;
  top: number;
}

export interface BoxRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function fitViewport(container: Size, viewport: Size): Fit {
  if (container.w <= 0 || container.h <= 0 || viewport.w <= 0 || viewport.h <= 0) {
    return { scale: 1, width: 0, height: 0, left: 0, top: 0 };
  }
  const scale = Math.min(container.w / viewport.w, container.h / viewport.h);
  const width = viewport.w * scale;
  const height = viewport.h * scale;
  return { scale, width, height, left: (container.w - width) / 2, top: (container.h - height) / 2 };
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Maps a rep client point to customer client coordinates; null outside the drawn
 * viewport unless clamp is set (a drag that left the view still has to end).
 */
export function toCustomerPoint(
  clientX: number,
  clientY: number,
  box: BoxRect,
  viewport: Size,
  clamp = false,
): { x: number; y: number } | null {
  if (box.width <= 0 || box.height <= 0) return null;
  let fx = (clientX - box.left) / box.width;
  let fy = (clientY - box.top) / box.height;
  if (clamp) {
    fx = Math.min(1, Math.max(0, fx));
    fy = Math.min(1, Math.max(0, fy));
  } else if (fx < 0 || fx > 1 || fy < 0 || fy > 1) {
    return null;
  }
  return { x: round2(fx * viewport.w), y: round2(fy * viewport.h) };
}

/** Inverse of toCustomerPoint, for placing rep-side marks over a customer position. */
export function toRepPoint(x: number, y: number, box: BoxRect, viewport: Size): { x: number; y: number } {
  return { x: box.left + (x / viewport.w) * box.width, y: box.top + (y / viewport.h) * box.height };
}
