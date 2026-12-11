// Baked lighting for the diorama room: per-vertex soft shadows from an area lamp and window, ambient occlusion from
// the room's corners and furniture, all computed once on the CPU against axis-aligned boxes. The picture is then as
// cheap to draw as flat color, and still reads as soft, warm, layered light.

export type V3 = readonly [number, number, number];

export interface Aabb {
  min: V3;
  max: V3;
}

export interface BakeLight {
  /** Sample points over the light's body; the shadow is soft by their spread. */
  samples: readonly V3[];
  color: V3;
  intensity: number;
  /** Distance over which the light falls off to half. */
  reach: number;
  /** The direction the light emits toward (a window faces into the room); the light shines only on that side, by the cosine with it. */
  facing?: V3;
}

export interface BakeInput {
  positions: ArrayLike<number>;
  normals: ArrayLike<number>;
  /** The inside of the room: rays leave through none of its faces. */
  room: Aabb;
  occluders: readonly Aabb[];
  /** Warm lights that flicker together with the lamp. */
  lamp: readonly BakeLight[];
  /** Steady cool and ambient lights. */
  fill: readonly BakeLight[];
  ambient: { sky: V3; ground: V3 };
  /** Rays and reach of the ambient occlusion. */
  aoRays: number;
  aoReach: number;
}

export interface BakeResult {
  lamp: Float32Array;
  fill: Float32Array;
}

const EPS = 1e-9;

/** Distance along a ray to a box, or Infinity: the slab method. `tMax` stops the search. */
export function rayBox(o: V3, d: V3, b: Aabb, tMax: number): number {
  let t0 = 0;
  let t1 = tMax;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < EPS) {
      if (o[i] < b.min[i] || o[i] > b.max[i]) return Infinity;
      continue;
    }
    const inv = 1 / d[i];
    let a = (b.min[i] - o[i]) * inv;
    let c = (b.max[i] - o[i]) * inv;
    if (a > c) { const s = a; a = c; c = s; }
    if (a > t0) t0 = a;
    if (c < t1) t1 = c;
    if (t0 > t1) return Infinity;
  }
  return t0;
}

/** Distance from a point inside the room to its wall along a ray. */
export function rayRoom(o: V3, d: V3, room: Aabb): number {
  let t = Infinity;
  for (let i = 0; i < 3; i++) {
    if (d[i] > EPS) t = Math.min(t, (room.max[i] - o[i]) / d[i]);
    else if (d[i] < -EPS) t = Math.min(t, (room.min[i] - o[i]) / d[i]);
  }
  return Math.max(0, t);
}

function visible(o: V3, target: V3, occluders: readonly Aabb[]): boolean {
  const dx = target[0] - o[0];
  const dy = target[1] - o[1];
  const dz = target[2] - o[2];
  const dist = Math.hypot(dx, dy, dz);
  if (dist < EPS) return true;
  const d: V3 = [dx / dist, dy / dist, dz / dist];
  for (const b of occluders) if (rayBox(o, d, b, dist - 0.02) !== Infinity) return false;
  return true;
}

/** Directions over the hemisphere about n, spread evenly by the golden angle and weighted toward n. */
export function hemisphere(n: V3, count: number): V3[] {
  // An orthonormal basis about n.
  const a: V3 = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let tx = a[1] * n[2] - a[2] * n[1];
  let ty = a[2] * n[0] - a[0] * n[2];
  let tz = a[0] * n[1] - a[1] * n[0];
  const tl = Math.hypot(tx, ty, tz);
  tx /= tl; ty /= tl; tz /= tl;
  const bx = n[1] * tz - n[2] * ty;
  const by = n[2] * tx - n[0] * tz;
  const bz = n[0] * ty - n[1] * tx;
  const out: V3[] = [];
  for (let i = 0; i < count; i++) {
    const u = (i + 0.5) / count;
    const r = Math.sqrt(u);
    const phi = i * 2.399963;
    const x = r * Math.cos(phi);
    const y = r * Math.sin(phi);
    const z = Math.sqrt(Math.max(0, 1 - u));
    out.push([tx * x + bx * y + n[0] * z, ty * x + by * y + n[1] * z, tz * x + bz * y + n[2] * z]);
  }
  return out;
}

function addLight(acc: number[], p: V3, n: V3, light: BakeLight, occluders: readonly Aabb[]): void {
  let sum = 0;
  for (const s of light.samples) {
    const dx = s[0] - p[0];
    const dy = s[1] - p[1];
    const dz = s[2] - p[2];
    const dist = Math.hypot(dx, dy, dz);
    if (dist < EPS) continue;
    const ndl = (n[0] * dx + n[1] * dy + n[2] * dz) / dist;
    if (ndl <= 0) continue;
    let facing = 1;
    if (light.facing) facing = Math.max(0, -(light.facing[0] * dx + light.facing[1] * dy + light.facing[2] * dz) / dist);
    if (facing <= 0) continue;
    // Lift the origin off the surface so it does not shadow itself.
    const o: V3 = [p[0] + n[0] * 0.03, p[1] + n[1] * 0.03, p[2] + n[2] * 0.03];
    if (!visible(o, s, occluders)) continue;
    const falloff = 1 / (1 + (dist * dist) / (light.reach * light.reach));
    sum += ndl * facing * falloff;
  }
  const k = (light.intensity * sum) / light.samples.length;
  acc[0] += light.color[0] * k;
  acc[1] += light.color[1] * k;
  acc[2] += light.color[2] * k;
}

export function bakeLighting(input: BakeInput): BakeResult {
  const count = input.positions.length / 3;
  const lamp = new Float32Array(count * 3);
  const fill = new Float32Array(count * 3);
  for (let v = 0; v < count; v++) {
    const p: V3 = [input.positions[v * 3], input.positions[v * 3 + 1], input.positions[v * 3 + 2]];
    const n: V3 = [input.normals[v * 3], input.normals[v * 3 + 1], input.normals[v * 3 + 2]];

    // Ambient occlusion: how much of the hemisphere is open within reach, and the sky/ground tint of what is.
    const dirs = hemisphere(n, input.aoRays);
    const o: V3 = [p[0] + n[0] * 0.03, p[1] + n[1] * 0.03, p[2] + n[2] * 0.03];
    let open = 0;
    for (const d of dirs) {
      let t = Math.min(input.aoReach, rayRoom(o, d, input.room));
      for (const b of input.occluders) {
        const h = rayBox(o, d, b, t);
        if (h < t) t = h;
      }
      open += t / input.aoReach;
    }
    // Occlusion never goes fully dark: light bounces about a small room.
    const ao = 0.35 + 0.65 * (open / dirs.length);
    const up = n[1] * 0.5 + 0.5;
    const accFill = [
      (input.ambient.ground[0] + (input.ambient.sky[0] - input.ambient.ground[0]) * up) * ao,
      (input.ambient.ground[1] + (input.ambient.sky[1] - input.ambient.ground[1]) * up) * ao,
      (input.ambient.ground[2] + (input.ambient.sky[2] - input.ambient.ground[2]) * up) * ao,
    ];
    for (const l of input.fill) addLight(accFill, p, n, l, input.occluders);
    const accLamp = [0, 0, 0];
    for (const l of input.lamp) addLight(accLamp, p, n, l, input.occluders);
    // The light that bounces from a lit surface into its corners reads as the same warmth, lightly.
    for (let c = 0; c < 3; c++) {
      lamp[v * 3 + c] = accLamp[c] * (0.35 + 0.65 * ao);
      fill[v * 3 + c] = accFill[c];
    }
  }
  return { lamp, fill };
}
