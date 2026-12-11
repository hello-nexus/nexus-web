import { describe, expect, it } from 'vitest';
import { cylinderPoint } from './curvedWindow';
import { revealBuffers, type RevealGeometryParams } from './revealGeometry';

// The invariant the reveal keeps: the display's edge IS the opening's edge. The jambs' front edges are exactly the
// display's border points, so they project onto the border pixels of the remapped picture from every eye; nothing
// ever stands between the eye and the display's surface; and a border pixel whose ray runs toward a jamb always lands
// on that jamb, so the picture never shows room outside the frame's edge.

type V = [number, number, number];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V): V => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** The ray parameter where the ray meets the triangle (either side), or null: Moller-Trumbore. */
function hit(o: V, d: V, a: V, b: V, c: V, eps = 1e-9): number | null {
  const e1 = sub(b, a);
  const e2 = sub(c, a);
  const h = cross(d, e2);
  const det = dot(e1, h);
  if (Math.abs(det) < 1e-12) return null;
  const f = 1 / det;
  const s = sub(o, a);
  const u = f * dot(s, h);
  if (u < -eps || u > 1 + eps) return null;
  const q = cross(s, e1);
  const v = f * dot(d, q);
  if (v < -eps || u + v > 1 + eps) return null;
  const t = f * dot(e2, q);
  return t > 1e-9 ? t : null;
}

const baseParams: RevealGeometryParams = { widthIn: 5.6, heightIn: 2.7, curveRad: Math.PI / 2, mount: 'horizontal' };
const variants: RevealGeometryParams[] = [];
for (const mount of ['horizontal', 'vertical'] as const) for (const deg of [60, 90, 120]) variants.push({ ...baseParams, mount, curveRad: (deg * Math.PI) / 180 });
const DEPTHS = [0.05, 0.15, 0.5];
const eyes: V[] = [];
for (const dist of [5, 12, 30]) for (const yaw of [-60, -30, 0, 30, 60]) for (const pitch of [-45, 0, 45]) {
  const y = (yaw * Math.PI) / 180;
  const p = (pitch * Math.PI) / 180;
  eyes.push([dist * Math.cos(p) * Math.sin(y), dist * Math.sin(p), dist * Math.cos(p) * Math.cos(y)]);
}

function triangles(buf: ReturnType<typeof revealBuffers>, from: number, to: number): Array<{ a: V; b: V; c: V; n: V }> {
  const v = (i: number): V => [buf.position[i * 3], buf.position[i * 3 + 1], buf.position[i * 3 + 2]];
  const out = [];
  for (let t = from; t < to; t += 3) {
    const i0 = buf.index[t];
    out.push({ a: v(i0), b: v(buf.index[t + 1]), c: v(buf.index[t + 2]), n: [buf.normal[i0 * 3], buf.normal[i0 * 3 + 1], buf.normal[i0 * 3 + 2]] as V });
  }
  return out;
}

// The strips are polylines along the arcs, a few thousandths of an inch inside the true arc: a ray that lands on the
// very edge may pass that far outside it, which is a fraction of a display pixel.
const EDGE_TOLERANCE = 0.03;
const ARC_FACE_TRIS = 64;
const RADIAL_FACE_TRIS = 16;
// The faces in the order they are built: two thin curved strips (the straight axis' ends), then two radial strips.
const faceRanges = [[0, ARC_FACE_TRIS], [ARC_FACE_TRIS, 2 * ARC_FACE_TRIS], [2 * ARC_FACE_TRIS, 2 * ARC_FACE_TRIS + RADIAL_FACE_TRIS], [2 * ARC_FACE_TRIS + RADIAL_FACE_TRIS, 2 * ARC_FACE_TRIS + 2 * RADIAL_FACE_TRIS]];

/** The display pixel (u, v) that lies `delta` inside face k's border, at fraction f along it. */
function borderPixel(p: RevealGeometryParams, k: number, f: number, delta: number): [number, number] {
  const vertical = p.mount === 'vertical';
  const far = k % 2 === 1;
  const edge = far ? 1 - delta : delta;
  if (k < 2) return vertical ? [edge, f] : [f, edge];
  return vertical ? [f, edge] : [edge, f];
}

describe('reveal geometry invariants', () => {
  it('has the front edges of the jambs exactly on the display border, for every mount, curve and depth', () => {
    for (const p of variants) for (const t of DEPTHS) {
      const buf = revealBuffers(p, t);
      const front: V[] = [];
      for (let i = 0; i < buf.depth.length; i++) if (buf.depth[i] === 0) front.push([buf.position[i * 3], buf.position[i * 3 + 1], buf.position[i * 3 + 2]]);
      const vertical = p.mount === 'vertical';
      // Every border sample the strips are built from must be a vertex, to rounding.
      const samples: Array<[number, number]> = [];
      for (let i = 0; i <= 32; i++) for (const e of [0, 1]) samples.push(vertical ? [e, i / 32] : [i / 32, e]);
      for (let i = 0; i <= 8; i++) for (const e of [0, 1]) samples.push(vertical ? [i / 8, e] : [e, i / 8]);
      for (const [u, v] of samples) {
        const b = cylinderPoint(u, v, p);
        const nearest = Math.min(...front.map(q => Math.hypot(q[0] - b.x, q[1] - b.y, q[2] - b.z)));
        expect(nearest).toBeLessThan(1e-9);
      }
    }
  });

  it('puts the back edges of the jambs exactly t inward along the radius, and nowhere in front of the display', () => {
    for (const p of variants) for (const t of DEPTHS) {
      const buf = revealBuffers(p, t);
      const length = p.mount === 'vertical' ? p.heightIn : p.widthIn;
      const radius = length / p.curveRad;
      for (let i = 0; i < buf.depth.length; i++) {
        const [x, y, z] = [buf.position[i * 3], buf.position[i * 3 + 1], buf.position[i * 3 + 2]];
        if (buf.depth[i] === 0.6) continue;
        const r = p.mount === 'vertical' ? Math.hypot(y, z + radius) : Math.hypot(x, z + radius);
        expect(r).toBeCloseTo(buf.depth[i] === 0 ? radius : radius - t, 9);
      }
    }
  });

  it('never stands between an eye and the display: every display ray to a pixel the eye faces meets the reveal at or behind the surface', () => {
    for (const p of variants) {
      const buf = revealBuffers(p, 0.5);
      const tris = triangles(buf, 0, buf.index.length);
      for (const e of eyes) {
        for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) {
          const q = cylinderPoint(i / 6, j / 6, p);
          const pv: V = [q.x, q.y, q.z];
          // A pixel the eye sees only from behind (the display faces away from it) has no front to stand before.
          const phi = ((p.mount === 'vertical' ? j : i) / 6 - 0.5) * p.curveRad;
          const outward: V = p.mount === 'vertical' ? [0, Math.sin(phi), Math.cos(phi)] : [Math.sin(phi), 0, Math.cos(phi)];
          if (dot(outward, sub(e, pv)) <= 0) continue;
          const d = sub(pv, e);
          const sP = Math.hypot(...d);
          const dir = norm(d);
          for (const tri of tris) {
            const s = hit(e, dir, tri.a, tri.b, tri.c);
            if (s !== null) expect(s).toBeGreaterThanOrEqual(sP - 1e-6);
          }
        }
      }
    }
  });

  it('lands a border pixel whose ray runs toward a jamb on that jamb, so no room shows outside the edge of the frame', () => {
    const fails: string[] = [];
    for (const p of variants) for (const t of DEPTHS) {
      const buf = revealBuffers(p, t);
      for (let k = 0; k < 4; k++) {
        const faceTris = triangles(buf, faceRanges[k][0] * 3, faceRanges[k][1] * 3);
        const allJambs = triangles(buf, 0, buf.jambIndexCount);
        for (const e of eyes) {
          for (let i = 1; i < 12; i++) {
            const [u, v] = borderPixel(p, k, i / 12, 1e-3);
            const q = cylinderPoint(u, v, p);
            const start: V = [q.x, q.y, q.z];
            const dir = norm(sub(start, e));
            // Only a pixel the eye faces: the display seen from behind has no frame edge to meet.
            const phi = ((p.mount === 'vertical' ? v : u) - 0.5) * p.curveRad;
            const outward: V = p.mount === 'vertical' ? [0, Math.sin(phi), Math.cos(phi)] : [Math.sin(phi), 0, Math.cos(phi)];
            if (dot(outward, sub(e, start)) <= 1e-3) continue;
            const n = faceTris[0].n;
            // The ray runs toward this jamb when it travels against the face's inward normal, and not along its plane.
            if (dot(dir, n) > -0.05) continue;
            // The ray crosses the border face's plane close to the pixel and lands on a jamb (at a corner, on the neighbor). A
            // grazing ray may instead run under the jamb's back edge: then it must still be inside the opening when it
            // leaves the shell's thickness, so it shows the room through the opening and never past the frame.
            let landed = allJambs.some(tri => {
              const s = hit(e, dir, tri.a, tri.b, tri.c, EDGE_TOLERANCE);
              return s !== null && s >= Math.hypot(...sub(start, e)) - 1e-6;
            });
            if (!landed) {
              const length = p.mount === 'vertical' ? p.heightIn : p.widthIn;
              const radius = length / p.curveRad;
              for (let s = 0; s < 4 && !landed; s += 0.002) {
                const x = start[0] + dir[0] * s;
                const y = start[1] + dir[1] * s;
                const z = start[2] + dir[2] * s;
                const lateral = p.mount === 'vertical' ? y : x;
                const r = Math.hypot(lateral, z + radius);
                if (r >= radius - t) continue;
                const phi = Math.atan2(lateral, z + radius);
                const uc = p.mount === 'vertical' ? x / p.widthIn + 0.5 : phi / p.curveRad + 0.5;
                const vc = p.mount === 'vertical' ? phi / p.curveRad + 0.5 : y / p.heightIn + 0.5;
                landed = uc > -0.02 && uc < 1.02 && vc > -0.02 && vc < 1.02;
                break;
              }
            }
            if (!landed) fails.push(`${p.mount} ${p.curveRad.toFixed(2)} t=${t} face=${k} eye=${e.map(x => x.toFixed(1))} dot=${dot(dir, n).toFixed(2)} i=${i}`);
          }
        }
      }
    }
    expect(fails.slice(0, 12)).toEqual([]);
  });

  it('is invisible at the thinnest depth and shows more as it deepens: the share of display rays that meet a jamb', () => {
    const share = (t: number) => {
      let hits = 0;
      let total = 0;
      for (const p of variants) {
        const buf = revealBuffers(p, t);
        const tris = triangles(buf, 0, buf.jambIndexCount);
        for (const e of eyes) {
          for (let i = 1; i < 8; i++) for (let j = 1; j < 8; j++) {
            const q = cylinderPoint(i / 8, j / 8, p);
            const dir = norm(sub([q.x, q.y, q.z], e));
            total++;
            if (tris.some(tri => dot(dir, tri.n) < 0 && hit(e, dir, tri.a, tri.b, tri.c) !== null)) hits++;
          }
        }
      }
      return hits / total;
    };
    const thin = share(0.01);
    expect(thin).toBeLessThan(0.02);
    expect(share(0.5)).toBeGreaterThan(thin);
  });

  it('faces the jambs toward the opening, winding every triangle to match', () => {
    for (const p of variants) {
      const buf = revealBuffers(p, 0.15);
      const all = triangles(buf, 0, buf.index.length);
      for (const tri of all) expect(dot(cross(sub(tri.b, tri.a), sub(tri.c, tri.a)), tri.n)).toBeGreaterThan(0);
      // Jamb faces look toward the origin side of their own plane.
      for (const tri of triangles(buf, 0, buf.jambIndexCount)) {
        const mid: V = [(tri.a[0] + tri.b[0] + tri.c[0]) / 3, (tri.a[1] + tri.b[1] + tri.c[1]) / 3, (tri.a[2] + tri.b[2] + tri.c[2]) / 3];
        expect(dot(tri.n, [-mid[0], -mid[1], -mid[2]])).toBeGreaterThan(-1e-9);
      }
    }
  });
});

describe('reveal buffers are well formed', () => {
  it('has only finite numbers and valid indices, for the tile shapes the widget meets, flat or curved', () => {
    for (const [widthIn, heightIn] of [[1.2, 6.1], [5.6, 2.7], [4, 4], [6.1, 1.2]]) {
      for (const deg of [0, 0.001, 10, 90, 150]) {
        for (const mount of ['horizontal', 'vertical'] as const) {
          for (const t of [0.05, 0.15, 0.5]) {
            const b = revealBuffers({ widthIn, heightIn, curveRad: (deg * Math.PI) / 180, mount }, t);
            for (const arr of [b.position, b.normal, b.depth, b.corner]) expect(arr.every(Number.isFinite)).toBe(true);
            expect(Math.max(...b.index)).toBeLessThan(b.position.length / 3);
            expect(b.index.length).toBeGreaterThan(0);
          }
        }
      }
    }
  });
});
