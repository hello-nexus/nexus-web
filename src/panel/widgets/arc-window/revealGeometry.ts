import { BufferGeometry, Float32BufferAttribute } from 'three';
import { cylinderPoint, type WindowParams } from './curvedWindow';

// The window's reveal: the walls of the opening behind the curved display, the jambs, head and sill. Each wall
// is a ribbon that starts on one edge of the display surface and runs straight back to one flat plane, the
// reveal depth behind the most recessed edge, so the walls follow the curve of the display like the cut of a thick
// wall and end in an opening whatever lies behind can be built flush against.

export type RevealGeometryParams = Pick<WindowParams, 'widthIn' | 'heightIn' | 'curveRad' | 'mount'>;

/** Samples along each edge; a curved edge needs them, a straight one only wastes a few. */
const EDGE_STEPS = 40;
/** Steps through the depth. The walls are straight across it, so two are enough. */
const DEPTH_STEPS = 2;

// The four sides in walking order around the display, as the pixel-space end points of each.
const SIDES: ReadonlyArray<readonly [number, number, number, number]> = [
  [0, 0, 1, 0],
  [1, 0, 1, 1],
  [1, 1, 0, 1],
  [0, 1, 0, 0],
];

/** The flat plane the walls end on: the reveal depth behind the display's most recessed edge point. */
export function revealBackZ(p: RevealGeometryParams, depthIn: number): number {
  let zMin = Infinity;
  for (const [u0, v0, u1, v1] of SIDES) {
    for (let i = 0; i <= EDGE_STEPS; i++) {
      const f = i / EDGE_STEPS;
      zMin = Math.min(zMin, cylinderPoint(u0 + (u1 - u0) * f, v0 + (v1 - v0) * f, p).z);
    }
  }
  return zMin - Math.max(0, depthIn);
}

export interface RevealBuffers {
  position: number[];
  normal: number[];
  /** 0 at the display edge, 1 at the outer opening. */
  depth: number[];
  /** Inches from the nearest corner along the wall, for the shading of the corners. */
  corner: number[];
  index: number[];
}

/** The walls as raw buffers, in the display frame with the display center at the origin. */
export function revealBuffers(p: RevealGeometryParams, depthIn: number): RevealBuffers {
  const out: RevealBuffers = { position: [], normal: [], depth: [], corner: [], index: [] };
  if (!(depthIn > 0)) return out;
  const backZ = revealBackZ(p, depthIn);
  for (const [u0, v0, u1, v1] of SIDES) {
    const horizontalSide = v0 === v1;
    // Physical length of this side: its pixel-space run times the display's size on that axis.
    const sideLength = horizontalSide ? p.widthIn : p.heightIn;
    const base = out.position.length / 3;
    for (let i = 0; i <= EDGE_STEPS; i++) {
      const f = i / EDGE_STEPS;
      const u = u0 + (u1 - u0) * f;
      const v = v0 + (v1 - v0) * f;
      const edge = cylinderPoint(u, v, p);
      // The tangent of the edge, from a step either side; the wall's normal is square to it and to the sweep.
      const a = cylinderPoint(u0 + (u1 - u0) * Math.max(0, f - 0.01), v0 + (v1 - v0) * Math.max(0, f - 0.01), p);
      const b = cylinderPoint(u0 + (u1 - u0) * Math.min(1, f + 0.01), v0 + (v1 - v0) * Math.min(1, f + 0.01), p);
      let nx = -(b.y - a.y);
      let ny = b.x - a.x;
      const len = Math.hypot(nx, ny) || 1;
      nx /= len;
      ny /= len;
      // Face the middle of the opening.
      if (nx * -edge.x + ny * -edge.y < 0) { nx = -nx; ny = -ny; }
      const along = f * sideLength;
      const corner = Math.min(along, sideLength - along);
      for (let k = 0; k <= DEPTH_STEPS; k++) {
        const s = k / DEPTH_STEPS;
        out.position.push(edge.x, edge.y, edge.z + s * (backZ - edge.z));
        out.normal.push(nx, ny, 0);
        out.depth.push(s);
        out.corner.push(corner);
      }
    }
    const row = DEPTH_STEPS + 1;
    for (let i = 0; i < EDGE_STEPS; i++) {
      for (let k = 0; k < DEPTH_STEPS; k++) {
        const a = base + i * row + k;
        const b = a + row;
        out.index.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  }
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
