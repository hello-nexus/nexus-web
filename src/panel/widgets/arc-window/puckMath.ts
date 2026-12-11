import { POV_HEIGHT_LIMIT_IN, POV_OFFSET_LIMIT_IN } from './arcWindowConfig';

// The viewpoint puck sits on the preview canvas where the eye looks through it: right of center when the eye is to the
// right, above center when it is up. Its travel is the eye's own range, so the edge of the canvas is the edge of the
// view the drag can reach.

export interface Fraction { x: number; y: number }

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Where the puck sits on the canvas, as fractions of its width and height from the top left, for an eye offset in inches. */
export function eyeToPuck(povX: number, povY: number): Fraction {
  return {
    x: 0.5 + clamp(povX / POV_OFFSET_LIMIT_IN, -1, 1) * 0.5,
    y: 0.5 - clamp(povY / POV_HEIGHT_LIMIT_IN, -1, 1) * 0.5,
  };
}

/** The eye offset, inches, for a puck at fractions of the canvas; positions past the canvas edge are held at it. */
export function puckToEye(f: Fraction): { povX: number; povY: number } {
  return {
    povX: clamp((f.x - 0.5) * 2, -1, 1) * POV_OFFSET_LIMIT_IN,
    povY: clamp((0.5 - f.y) * 2, -1, 1) * POV_HEIGHT_LIMIT_IN,
  };
}
