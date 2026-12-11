import { BufferGeometry, Float32BufferAttribute } from 'three';
import { cylinderPoint, type WindowParams } from './curvedWindow';

// The window's reveal, modeled as what it would be on a real curved display: the wall the window is cut in is a
// cylindrical shell concentric with the display, of constant thickness `t` (the reveal depth), and the opening is cut
// through it.
//
//  - Along the curved axis the display ends in two radial faces: flat strips that run from the display's radius to the
//    shell's inner radius, toward the cylinder's axis, so the opening narrows slightly going back and leaves no gap.
//  - Along the straight axis the display ends in two flat faces bounded by two concentric arcs, the display's arc and
//    the same arc at the shell's inner radius: a thin curved strip of constant depth that follows the curve.
//
// Every face is drawn from the side a ray reaches it, from inside the opening; the shell's outer face and its back are
// never drawn, so nothing is ever between an eye and the display's surface. Behind the shell is the room.

/** The frame's back edge: a closed loop of points, counter-clockwise from the front, and where each of the four sides (bottom, right, top, left) starts in it. */
export interface OpeningLoop {
  points: Array<[number, number, number]>;
  sideStarts: number[];
}

export type RevealGeometryParams = Pick<WindowParams, 'widthIn' | 'heightIn' | 'curveRad' | 'mount'>;

/** Steps along the curved axis and across a thin face. */
const ARC_STEPS = 32;

type V = [number, number, number];

export interface RevealBuffers {
  position: number[];
  normal: number[];
  /** 0 at the display's own surface, 1 at the shell's inner surface. */
  depth: number[];
  /** Inches from the nearest corner of the opening along a face, for the shading of the corners. */
  corner: number[];
  index: number[];
  /** How many entries of `index` belong to the jambs: all of them. */
  jambIndexCount: number;
}

/** Where a display-surface point sits on the shell's inner surface: `t` inches toward the cylinder's axis. */
function inward(p: RevealGeometryParams, pt: V, t: number): V {
  if (Math.abs(p.curveRad) < 1e-4) return [pt[0], pt[1], pt[2] - t];
  const length = p.mount === 'vertical' ? p.heightIn : p.widthIn;
  const radius = length / p.curveRad;
  const k = (radius - t) / radius;
  // The axis lies a radius behind the display's apex, along the curved axis' plane.
  if (p.mount === 'vertical') return [pt[0], pt[1] * k, (pt[2] + radius) * k - radius];
  return [pt[0] * k, pt[1], (pt[2] + radius) * k - radius];
}

const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V): V => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/**
 * The frame's back edge as a closed loop, counter-clockwise seen from the front: the display's border moved `t` inches
 * toward the cylinder's axis. The room's walls start exactly on this loop.
 */
export function frameBackLoop(p: RevealGeometryParams, depthIn: number): OpeningLoop {
  const t = Math.max(0.01, depthIn);
  const points: Array<[number, number, number]> = [];
  const sideStarts: number[] = [];
  const vertical = p.mount === 'vertical';
  // The four sides in walking order: bottom, right, top, left; each runs its corner to the next, without repeating it.
  const sides: Array<{ n: number; at: (f: number) => [number, number] }> = [
    { n: vertical ? 8 : ARC_STEPS, at: f => [f, 0] },
    { n: vertical ? ARC_STEPS : 8, at: f => [1, f] },
    { n: vertical ? 8 : ARC_STEPS, at: f => [1 - f, 1] },
    { n: vertical ? ARC_STEPS : 8, at: f => [0, 1 - f] },
  ];
  for (const side of sides) {
    sideStarts.push(points.length);
    for (let i = 0; i < side.n; i++) {
      const [u, v] = side.at(i / side.n);
      const q = cylinderPoint(u, v, p);
      points.push(inward(p, [q.x, q.y, q.z], t));
    }
  }
  return { points, sideStarts };
}

/** The jambs as raw buffers, in the display frame with the display's apex at the origin. */
export function revealBuffers(p: RevealGeometryParams, depthIn: number): RevealBuffers {
  const out: RevealBuffers = { position: [], normal: [], depth: [], corner: [], index: [], jambIndexCount: 0 };
  const t = Math.max(0.01, depthIn);
  const vertical = p.mount === 'vertical';
  const curvedLen = vertical ? p.heightIn : p.widthIn;
  const straightLen = vertical ? p.widthIn : p.heightIn;

  const push = (pt: V, n: V, depth: number, corner: number): number => {
    out.position.push(pt[0], pt[1], pt[2]);
    out.normal.push(n[0], n[1], n[2]);
    out.depth.push(depth);
    out.corner.push(corner);
    return out.position.length / 3 - 1;
  };
  // A triangle wound so that its face looks the way `n` points.
  const tri = (a: number, b: number, c: number, n: V) => {
    const pa: V = [out.position[a * 3], out.position[a * 3 + 1], out.position[a * 3 + 2]];
    const pb: V = [out.position[b * 3], out.position[b * 3 + 1], out.position[b * 3 + 2]];
    const pc: V = [out.position[c * 3], out.position[c * 3 + 1], out.position[c * 3 + 2]];
    if (dot(cross(sub(pb, pa), sub(pc, pa)), n) >= 0) out.index.push(a, b, c);
    else out.index.push(a, c, b);
  };

  /** A flat face between a line of display-surface points and the same points `t` inches in; it faces the opening. */
  const jamb = (uvs: Array<[number, number]>, cornerOf: (i: number) => number) => {
    const outer = uvs.map(([u, v]): V => {
      const q = cylinderPoint(u, v, p);
      return [q.x, q.y, q.z];
    });
    const inner = outer.map(q => inward(p, q, t));
    // The face is flat: its normal, turned toward the opening's middle (the origin side), is the same everywhere.
    let n = norm(cross(sub(outer[outer.length - 1], outer[0]), sub(inner[0], outer[0])));
    const mid: V = [(outer[0][0] + outer[outer.length - 1][0]) / 2, (outer[0][1] + outer[outer.length - 1][1]) / 2, (outer[0][2] + outer[outer.length - 1][2]) / 2];
    if (dot(n, [-mid[0], -mid[1], -mid[2]]) < 0) n = [-n[0], -n[1], -n[2]];
    const rows = outer.map((q, i) => [push(q, n, 0, cornerOf(i)), push(inner[i], n, 1, cornerOf(i))] as const);
    for (let i = 0; i < rows.length - 1; i++) {
      tri(rows[i][0], rows[i + 1][0], rows[i + 1][1], n);
      tri(rows[i][0], rows[i + 1][1], rows[i][1], n);
    }
  };

  const steps = (n: number) => Array.from({ length: n + 1 }, (_, i) => i / n);
  const cornerAlong = (length: number) => (f: number) => Math.min(f * length, (1 - f) * length);
  // Faces along the straight axis' two ends: thin curved strips of constant depth, bounded by two concentric arcs.
  for (const edge of [0, 1]) {
    const line = steps(ARC_STEPS);
    const uvs = line.map((f): [number, number] => (vertical ? [edge, f] : [f, edge]));
    const along = cornerAlong(curvedLen);
    jamb(uvs, i => along(line[i]));
  }
  // Faces at the curved axis' two ends: radial strips toward the cylinder's axis, running along the straight axis.
  for (const edge of [0, 1]) {
    const line = steps(8);
    const uvs = line.map((f): [number, number] => (vertical ? [f, edge] : [edge, f]));
    const along = cornerAlong(straightLen);
    jamb(uvs, i => along(line[i]));
  }

  out.jambIndexCount = out.index.length;
  return out;
}

export function revealGeometry(p: RevealGeometryParams, depthIn: number): BufferGeometry {
  const b = revealBuffers(p, depthIn);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(b.position, 3));
  g.setAttribute('normal', new Float32BufferAttribute(b.normal, 3));
  g.setAttribute('aDepth', new Float32BufferAttribute(b.depth, 1));
  g.setAttribute('aCorner', new Float32BufferAttribute(b.corner, 1));
  g.setIndex(b.index);
  return g;
}
