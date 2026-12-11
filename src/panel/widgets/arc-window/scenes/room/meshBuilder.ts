import { BufferGeometry, Euler, Matrix3, Matrix4, Quaternion, Vector3 } from 'three';
import type { Aabb, V3 } from './bake';

// Merges primitives into one set of vertex arrays, each with its own albedo, so the whole room draws in a few calls.

export type Rgb = readonly [number, number, number];
export type Albedo = Rgb | ((p: V3) => Rgb);

/** Colors are authored as they should look on the display and stored linear, which is what the lighting works in. */
export const lin = (c: Rgb): Rgb => [Math.pow(c[0], 2.2), Math.pow(c[1], 2.2), Math.pow(c[2], 2.2)];

export class MeshBuilder {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly color: number[] = [];
  readonly pattern: number[] = [];
  readonly index: number[] = [];
  /** Boxes that cast shadow; each added piece can contribute one. */
  readonly occluders: Aabb[] = [];

  /** Adds a geometry placed by a transform. `occlude` also records its bounds as a shadow caster. */
  add(geometry: BufferGeometry, matrix: Matrix4, albedo: Albedo, pattern = 0, occlude = false): void {
    const pos = geometry.getAttribute('position');
    const nor = geometry.getAttribute('normal');
    const normalMatrix = new Matrix3().getNormalMatrix(matrix);
    const base = this.position.length / 3;
    const v = new Vector3();
    const min: [number, number, number] = [Infinity, Infinity, Infinity];
    const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(matrix);
      this.position.push(v.x, v.y, v.z);
      min[0] = Math.min(min[0], v.x); min[1] = Math.min(min[1], v.y); min[2] = Math.min(min[2], v.z);
      max[0] = Math.max(max[0], v.x); max[1] = Math.max(max[1], v.y); max[2] = Math.max(max[2], v.z);
      v.fromBufferAttribute(nor, i).applyMatrix3(normalMatrix).normalize();
      this.normal.push(v.x, v.y, v.z);
      const c = typeof albedo === 'function' ? albedo([this.position[(base + i) * 3], this.position[(base + i) * 3 + 1], this.position[(base + i) * 3 + 2]]) : albedo;
      const l = lin(c);
      this.color.push(l[0], l[1], l[2]);
      this.pattern.push(pattern);
    }
    const idx = geometry.getIndex();
    if (idx) for (let i = 0; i < idx.count; i++) this.index.push(base + idx.getX(i));
    else for (let i = 0; i < pos.count; i++) this.index.push(base + i);
    if (occlude) this.occluders.push({ min, max });
  }
}

const q = new Quaternion();
const e = new Euler();

/** A translate-rotate-scale transform from plain numbers: `rot` is Euler XYZ in radians. */
export function place(pos: V3, rot: V3 = [0, 0, 0], scale: V3 = [1, 1, 1]): Matrix4 {
  return new Matrix4().compose(new Vector3(...pos), q.setFromEuler(e.set(rot[0], rot[1], rot[2])), new Vector3(...scale));
}

/** A deterministic sequence in [0, 1), so the room is the same every time it is built. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
