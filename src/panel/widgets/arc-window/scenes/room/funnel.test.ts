import { describe, expect, it } from 'vitest';
import { cylinderPoint } from '../../curvedWindow';
import { frameBackLoop, revealBuffers, type RevealGeometryParams } from '../../revealGeometry';
import { buildFunnel, type FunnelBox } from './funnel';

// The room's walls begin on the frame's back edge and continue it; with the frame and the room's own walls they close
// off the display completely. Every display ray the eye faces must land on the frame or a room surface, entering it
// inside the opening's swept volume, so no room is ever seen outside the frame's band.

type V = [number, number, number];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V): V => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

function hit(o: V, d: V, a: V, b: V, c: V): number | null {
  const e1 = sub(b, a);
  const e2 = sub(c, a);
  const h = cross(d, e2);
  const det = dot(e1, h);
  if (Math.abs(det) < 1e-12) return null;
  const f = 1 / det;
  const s = sub(o, a);
  const u = f * dot(s, h);
  if (u < -1e-9 || u > 1 + 1e-9) return null;
  const q = cross(s, e1);
  const v = f * dot(d, q);
  if (v < -1e-9 || u + v > 1 + 1e-9) return null;
  const t = f * dot(e2, q);
  return t > 1e-9 ? t : null;
}

/** The projection pass paints a pixel in the frame's trim when its ray, past the surface, would leave through the surface again. */
function reentersDisplay(p: RevealGeometryParams, e: V, pv: V): boolean {
  const length = p.mount === 'vertical' ? p.heightIn : p.widthIn;
  const straight = p.mount === 'vertical' ? p.widthIn : p.heightIn;
  const radius = length / p.curveRad;
  const d = norm(sub(pv, e));
  const vertical = p.mount === 'vertical';
  const a = vertical ? pv[1] : pv[0];
  const q = [vertical ? d[1] : d[0], d[2]];
  const s2 = (-2 * (a * q[0] + (pv[2] + radius) * q[1])) / (q[0] * q[0] + q[1] * q[1]);
  if (s2 <= 0) return false;
  const a2 = a + q[0] * s2;
  const z2 = pv[2] + d[2] * s2;
  const b2 = vertical ? pv[0] + d[0] * s2 : pv[1] + d[1] * s2;
  return Math.abs(Math.atan2(a2, z2 + radius)) <= p.curveRad / 2 && Math.abs(b2) <= straight / 2;
}

const BOX: FunnelBox = { halfW: 6.5, floorY: -3.9, ceilY: 3.9, zEnd: -3.5 };
const BACK_Z = -8;

/** The room's own walls past the funnel: floor, ceiling, two sides and the back, as triangles with inward normals. */
function shell(): Array<{ a: V; b: V; c: V; n: V }> {
  const { halfW, floorY, ceilY, zEnd } = BOX;
  const quad = (p0: V, p1: V, p2: V, p3: V, n: V) => [{ a: p0, b: p1, c: p2, n }, { a: p0, b: p2, c: p3, n }];
  return [
    ...quad([-halfW, floorY, zEnd], [halfW, floorY, zEnd], [halfW, floorY, BACK_Z], [-halfW, floorY, BACK_Z], [0, 1, 0]),
    ...quad([-halfW, ceilY, zEnd], [halfW, ceilY, zEnd], [halfW, ceilY, BACK_Z], [-halfW, ceilY, BACK_Z], [0, -1, 0]),
    ...quad([-halfW, floorY, zEnd], [-halfW, ceilY, zEnd], [-halfW, ceilY, BACK_Z], [-halfW, floorY, BACK_Z], [1, 0, 0]),
    ...quad([halfW, floorY, zEnd], [halfW, ceilY, zEnd], [halfW, ceilY, BACK_Z], [halfW, floorY, BACK_Z], [-1, 0, 0]),
    ...quad([-halfW, floorY, BACK_Z], [halfW, floorY, BACK_Z], [halfW, ceilY, BACK_Z], [-halfW, ceilY, BACK_Z], [0, 0, 1]),
  ];
}

const base: RevealGeometryParams = { widthIn: 5.6, heightIn: 2.7, curveRad: Math.PI / 2, mount: 'horizontal' };
const variants: RevealGeometryParams[] = [];
for (const mount of ['horizontal', 'vertical'] as const) for (const deg of [60, 90, 120]) variants.push({ ...base, mount, curveRad: (deg * Math.PI) / 180 });
const eyes: V[] = [];
for (const dist of [5, 12, 30]) for (const yaw of [-60, -30, 0, 30, 60]) for (const pitch of [-45, 0, 45]) {
  const y = (yaw * Math.PI) / 180;
  const p = (pitch * Math.PI) / 180;
  eyes.push([dist * Math.cos(p) * Math.sin(y), dist * Math.sin(p), dist * Math.cos(p) * Math.cos(y)]);
}

describe('the funnel', () => {
  it('starts exactly on the frame\'s back edge and ends on the room\'s own walls', () => {
    for (const p of variants) {
      const loop = frameBackLoop(p, 0.35);
      const f = buildFunnel(loop, BOX);
      const verts: V[] = [];
      for (let i = 0; i < f.position.length; i += 3) verts.push([f.position[i], f.position[i + 1], f.position[i + 2]]);
      for (const pt of loop.points) expect(Math.min(...verts.map(v => Math.hypot(v[0] - pt[0], v[1] - pt[1], v[2] - pt[2])))).toBeLessThan(1e-9);
      // The far edge lies on the box: every funnel vertex at zEnd is on one of its faces.
      for (const v of verts) {
        if (Math.abs(v[2] - BOX.zEnd) > 1e-9) continue;
        const onBox = Math.abs(Math.abs(v[0]) - BOX.halfW) < 1e-9 || Math.abs(v[1] - BOX.floorY) < 1e-9 || Math.abs(v[1] - BOX.ceilY) < 1e-9;
        expect(onBox).toBe(true);
      }
    }
  });

  it('has the frame\'s back edge exactly where the jambs\' back edges are', () => {
    for (const p of variants) {
      const loop = frameBackLoop(p, 0.35);
      const jambs = revealBuffers(p, 0.35);
      const back: V[] = [];
      for (let i = 0; i < jambs.depth.length; i++) if (jambs.depth[i] === 1) back.push([jambs.position[i * 3], jambs.position[i * 3 + 1], jambs.position[i * 3 + 2]]);
      for (const pt of loop.points) expect(Math.min(...back.map(v => Math.hypot(v[0] - pt[0], v[1] - pt[1], v[2] - pt[2])))).toBeLessThan(1e-9);
    }
  });

  it('faces every wall into the room', () => {
    const f = buildFunnel(frameBackLoop(base, 0.35), BOX);
    for (let i = 0; i < f.index.length; i += 3) {
      const [a, b, c] = [f.index[i], f.index[i + 1], f.index[i + 2]];
      const v = (k: number): V => [f.position[k * 3], f.position[k * 3 + 1], f.position[k * 3 + 2]];
      const n: V = [f.normal[a * 3], f.normal[a * 3 + 1], f.normal[a * 3 + 2]];
      expect(dot(cross(sub(v(b), v(a)), sub(v(c), v(a))), n)).toBeGreaterThan(0);
      const mid: V = [(v(a)[0] + v(b)[0] + v(c)[0]) / 3, (v(a)[1] + v(b)[1] + v(c)[1]) / 3, (v(a)[2] + v(b)[2] + v(c)[2]) / 3];
      expect(dot(n, sub([0, 0, BOX.zEnd - 2], mid))).toBeGreaterThan(-1e-9);
    }
  });

  it('closes the display: every ray the eye faces meets the frame or a room wall, front side first, never open space', () => {
    const bad: string[] = [];
    for (const p of variants) {
      const loop = frameBackLoop(p, 0.35);
      const funnel = buildFunnel(loop, BOX);
      const jambs = revealBuffers(p, 0.35);
      const tris: Array<{ a: V; b: V; c: V; n: V; k?: string }> = shell().map(t => ({ ...t, k: 'shell' }));
      const addIndexed = (pos: number[], nor: number[], idx: number[], k: string) => {
        for (let i = 0; i < idx.length; i += 3) {
          const v = (k: number): V => [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]];
          tris.push({ a: v(idx[i]), b: v(idx[i + 1]), c: v(idx[i + 2]), n: [nor[idx[i] * 3], nor[idx[i] * 3 + 1], nor[idx[i] * 3 + 2]], k });
        }
      };
      addIndexed(funnel.position, funnel.normal, funnel.index, 'funnel');
      addIndexed(jambs.position, jambs.normal, jambs.index, 'jamb');
      for (const e of eyes) {
        // Interior pixels: a pixel exactly on the border lies on the frame's own front edge, where the ray only touches it.
        for (let i = 1; i < 8; i++) for (let j = 1; j < 8; j++) {
          const q = cylinderPoint(i / 8, j / 8, p);
          const pv: V = [q.x, q.y, q.z];
          const phi = ((p.mount === 'vertical' ? j : i) / 8 - 0.5) * p.curveRad;
          const outward: V = p.mount === 'vertical' ? [0, Math.sin(phi), Math.cos(phi)] : [Math.sin(phi), 0, Math.cos(phi)];
          if (dot(outward, sub(e, pv)) <= 1e-3) continue;
          if (reentersDisplay(p, e, pv)) continue;
          const dir = norm(sub(pv, e));
          const sP = Math.hypot(...sub(pv, e));
          let first: { s: number; n: V; k?: string } | null = null;
          for (const tri of tris) {
            const s = hit(e, dir, tri.a, tri.b, tri.c);
            if (s !== null && s > sP + 1e-4 && (!first || s < first.s)) first = { s, n: tri.n, k: tri.k };
          }
          if (!first) bad.push(`NONE ${p.mount} ${p.curveRad.toFixed(2)} eye=${e.map(x => x.toFixed(1))} px=${i},${j} P=${pv.map(x => x.toFixed(2))} dir=${dir.map(x => x.toFixed(2))}`);
          // The first thing met is seen from its front: the room is never seen through a wall's back.
          if (first && dot(first.n, dir) >= 1e-6) bad.push(`${first.k} ${p.mount} ${p.curveRad.toFixed(2)} eye=${e.map(x => x.toFixed(1))} px=${i},${j} dot=${dot(first.n, dir).toFixed(2)}`);
        }
      }
    }
    expect(bad.slice(0, 10)).toEqual([]);
  });

  it('closes the rows nearest the border for a high eye over the horizontal mount, where the frame\'s straight edges are the top and bottom', () => {
    // The case an owner reported: horizontal mount, the eye high above looking down, at 5 and 12 inches.
    for (const deg of [60, 90, 120]) {
      const p: RevealGeometryParams = { ...base, mount: 'horizontal', curveRad: (deg * Math.PI) / 180 };
      const funnel = buildFunnel(frameBackLoop(p, 0.35), BOX);
      const jambs = revealBuffers(p, 0.35);
      const tris: Array<{ a: V; b: V; c: V; n: V }> = shell();
      const add = (pos: number[], nor: number[], idx: number[]) => {
        for (let i = 0; i < idx.length; i += 3) {
          const v = (k: number): V => [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]];
          tris.push({ a: v(idx[i]), b: v(idx[i + 1]), c: v(idx[i + 2]), n: [nor[idx[i] * 3], nor[idx[i] * 3 + 1], nor[idx[i] * 3 + 2]] });
        }
      };
      add(funnel.position, funnel.normal, funnel.index);
      add(jambs.position, jambs.normal, jambs.index);
      for (const dist of [5, 12]) {
        const eye: V = [0, dist * Math.sin(Math.PI / 4), dist * Math.cos(Math.PI / 4)];
        for (const v of [0.002, 0.01, 0.03, 0.1, 0.9, 0.97, 0.99, 0.998]) {
          for (let i = 1; i < 16; i++) {
            const q = cylinderPoint(i / 16, v, p);
            const pv: V = [q.x, q.y, q.z];
            if (reentersDisplay(p, eye, pv)) continue;
            const dir = norm(sub(pv, eye));
            const sP = Math.hypot(...sub(pv, eye));
            let first: { s: number; n: V } | null = null;
            for (const tri of tris) {
              const s = hit(eye, dir, tri.a, tri.b, tri.c);
              if (s !== null && s > sP + 1e-6 && (!first || s < first.s)) first = { s, n: tri.n };
            }
            expect(first).not.toBeNull();
            if (first) expect(dot(first.n, dir)).toBeLessThan(1e-6);
          }
        }
      }
    }
  });
});
