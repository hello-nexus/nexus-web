import type { OpeningLoop } from '../../revealGeometry';

// The room's walls from the window to the room proper. They start exactly on the frame's back edge, so any ray that
// passes the frame lands on them, and widen smoothly from the opening's size to the room's: a splayed reveal, floor to
// ceiling and wall to wall, with no gap anywhere between the frame and the room.

export interface FunnelBox {
  halfW: number;
  floorY: number;
  ceilY: number;
  /** Where the funnel ends and the room's own walls begin. */
  zEnd: number;
}

/** Which surface of the room a funnel vertex belongs to, for the material. */
export const FUNNEL_SURFACE = { floor: 0, right: 1, ceiling: 2, left: 3 } as const;

export interface FunnelBuffers {
  position: number[];
  normal: number[];
  surface: number[];
  index: number[];
}

/** Rows across the funnel's depth, so the baked light is smooth over it. */
const ROWS = 8;

type V = [number, number, number];

/** The funnel's walls, as unshared flat-shaded triangles facing into the room. */
export function buildFunnel(opening: OpeningLoop, box: FunnelBox): FunnelBuffers {
  const out: FunnelBuffers = { position: [], normal: [], surface: [], index: [] };
  const pts = opening.points;
  const n = pts.length;
  if (n < 4) return out;
  let hx = 0;
  let hy = 0;
  for (const p of pts) { hx = Math.max(hx, Math.abs(p[0])); hy = Math.max(hy, Math.abs(p[1])); }
  hx = Math.max(hx, 1e-6);
  hy = Math.max(hy, 1e-6);
  const sideOf = (i: number) => {
    let s = 0;
    for (let k = 0; k < opening.sideStarts.length; k++) if (i >= opening.sideStarts[k]) s = k;
    return s;
  };
  const wide = (i: number): V => {
    const p = pts[i];
    const s = sideOf(i);
    const yy = box.floorY + ((p[1] + hy) / (2 * hy)) * (box.ceilY - box.floorY);
    const xx = (p[0] / hx) * box.halfW;
    if (s === FUNNEL_SURFACE.floor) return [xx, box.floorY, box.zEnd];
    if (s === FUNNEL_SURFACE.ceiling) return [xx, box.ceilY, box.zEnd];
    if (s === FUNNEL_SURFACE.right) return [box.halfW, yy, box.zEnd];
    return [-box.halfW, yy, box.zEnd];
  };
  const inside: V = [0, (box.floorY + box.ceilY) / 2, box.zEnd - 2];
  const at = (i: number, row: number): V => {
    const a = pts[i];
    const w = wide(i);
    const f = row / ROWS;
    return [a[0] + (w[0] - a[0]) * f, a[1] + (w[1] - a[1]) * f, a[2] + (w[2] - a[2]) * f];
  };
  const push = (v: V, nrm: V, surface: number): number => {
    out.position.push(v[0], v[1], v[2]);
    out.normal.push(nrm[0], nrm[1], nrm[2]);
    out.surface.push(surface);
    return out.position.length / 3 - 1;
  };
  const tri = (a: V, b: V, c: V, surface: number) => {
    const u: V = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const w: V = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let nrm: V = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const len = Math.hypot(...nrm);
    if (len < 1e-12) return;
    nrm = [nrm[0] / len, nrm[1] / len, nrm[2] / len];
    const mid: V = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
    // Face into the room.
    const flip = nrm[0] * (inside[0] - mid[0]) + nrm[1] * (inside[1] - mid[1]) + nrm[2] * (inside[2] - mid[2]) < 0;
    const ia = push(a, flip ? [-nrm[0], -nrm[1], -nrm[2]] : nrm, surface);
    const ib = push(b, flip ? [-nrm[0], -nrm[1], -nrm[2]] : nrm, surface);
    const ic = push(c, flip ? [-nrm[0], -nrm[1], -nrm[2]] : nrm, surface);
    if (flip) out.index.push(ia, ic, ib);
    else out.index.push(ia, ib, ic);
  };
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const surface = sideOf(i);
    for (let r = 0; r < ROWS; r++) {
      const a = at(i, r);
      const b = at(j, r);
      const c = at(j, r + 1);
      const d = at(i, r + 1);
      tri(a, b, c, surface);
      tri(a, c, d, surface);
    }
  }
  return out;
}
