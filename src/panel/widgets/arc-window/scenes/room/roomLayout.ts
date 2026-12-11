import { ConeGeometry, CylinderGeometry, PlaneGeometry, SphereGeometry } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Aabb, BakeLight, V3 } from './bake';
import { MeshBuilder, place, rng, type Albedo, type Rgb } from './meshBuilder';

// A small, warmly lit room, built from rounded primitives in inches. Its front plane is z = 0, where the window's
// opening is; the room runs back to z = -DEPTH. Everything near the opening shifts strongly with the eye.

// `splay` is where the funnel from the window's opening ends and the room's own walls begin.
export const ROOM = { halfW: 6.5, floorY: -3.9, ceilY: 3.9, depth: 8, splay: 3.5 } as const;
export const ROOM_BOX: Aabb = { min: [-ROOM.halfW, ROOM.floorY, -ROOM.depth], max: [ROOM.halfW, ROOM.ceilY, 0] };

// Pattern ids the shader draws on top of the albedo.
export const PAT = { none: 0, planks: 1, wallpaper: 2, rug: 3, wood: 4, beams: 5 } as const;

const C = {
  wallpaper: [0.88, 0.70, 0.56] as Rgb,
  wainscot: [0.42, 0.64, 0.6] as Rgb,
  trim: [0.34, 0.2, 0.12] as Rgb,
  wood: [0.58, 0.37, 0.22] as Rgb,
  floor: [0.62, 0.42, 0.26] as Rgb,
  ceiling: [0.92, 0.82, 0.7] as Rgb,
  mustard: [0.86, 0.62, 0.24] as Rgb,
  terracotta: [0.76, 0.4, 0.28] as Rgb,
  curtain: [0.36, 0.52, 0.47] as Rgb,
  cream: [0.93, 0.84, 0.66] as Rgb,
  teal: [0.28, 0.5, 0.48] as Rgb,
  leaf: [0.34, 0.58, 0.32] as Rgb,
  leafDark: [0.22, 0.44, 0.28] as Rgb,
  pot: [0.78, 0.42, 0.28] as Rgb,
  tabby: [0.9, 0.56, 0.28] as Rgb,
  tabbyDark: [0.62, 0.34, 0.16] as Rgb,
};
const BOOKS: Rgb[] = [[0.7, 0.3, 0.22], [0.86, 0.64, 0.28], [0.28, 0.48, 0.45], [0.4, 0.38, 0.6], [0.92, 0.8, 0.58], [0.58, 0.28, 0.34], [0.34, 0.56, 0.38], [0.94, 0.6, 0.4]];

export interface Placed {
  /** The cat's own bounds: a shadow caster for everything but the cat. */
  catHull: Aabb;
  builder: MeshBuilder;
  cat: MeshBuilder;
  emissive: MeshBuilder;
  lampLights: BakeLight[];
  fillLights: BakeLight[];
  /** Where things are, for the lights, glows and the animation. */
  anchors: {
    lampBulb: V3;
    mug: V3;
    bulbs: V3[];
    catPivot: V3;
    windowRect: { x: number; y: number; w: number; h: number; z: number };
    rugCenter: [number, number];
    pendants: V3[];
  };
}

const rbox = (w: number, h: number, d: number, radius = 0.06, seg = 2) => new RoundedBoxGeometry(w, h, d, seg, Math.min(radius, Math.min(w, h, d) / 2 - 0.001));

export function buildRoom(): Placed {
  const b = new MeshBuilder();
  const cat = new MeshBuilder();
  const em = new MeshBuilder();
  const rand = rng(7);
  const { halfW, floorY, ceilY, depth } = ROOM;
  const height = ceilY - floorY;

  const len = depth - ROOM.splay;
  const zc = -(depth + ROOM.splay) / 2;
  // Shell: a floor, ceiling and three walls, finely enough tessellated that the baked light is smooth across them.
  const plane = (w: number, h: number, sx: number, sy: number) => new PlaneGeometry(w, h, sx, sy);
  b.add(plane(2 * halfW, len, 30, 20), place([0, floorY, zc], [-Math.PI / 2, 0, 0]), C.floor, PAT.planks);
  b.add(plane(2 * halfW, len, 14, 10), place([0, ceilY, zc], [Math.PI / 2, 0, 0]), C.ceiling, PAT.beams);
  b.add(plane(2 * halfW, height, 30, 18), place([0, 0, -depth]), C.wallpaper, PAT.wallpaper);
  b.add(plane(len, height, 12, 18), place([-halfW, 0, zc], [0, Math.PI / 2, 0]), C.wallpaper, PAT.wallpaper);
  b.add(plane(len, height, 12, 18), place([halfW, 0, zc], [0, -Math.PI / 2, 0]), C.wallpaper, PAT.wallpaper);

  // Wainscot, chair rail, baseboard and crown: soft, thick trim that gives the walls a lower, calmer band.
  const wainH = 1.5;
  const wainY = floorY + wainH / 2;
  b.add(rbox(2 * halfW, wainH, 0.08, 0.03), place([0, wainY, -depth + 0.04]), C.wainscot, PAT.wood);
  b.add(rbox(0.08, wainH, len, 0.03), place([-halfW + 0.04, wainY, zc]), C.wainscot, PAT.wood);
  b.add(rbox(0.08, wainH, len, 0.03), place([halfW - 0.04, wainY, zc]), C.wainscot, PAT.wood);
  const rail = floorY + wainH + 0.04;
  b.add(rbox(2 * halfW, 0.12, 0.16, 0.05), place([0, rail, -depth + 0.08]), C.trim, PAT.wood);
  b.add(rbox(0.16, 0.12, len, 0.05), place([-halfW + 0.08, rail, zc]), C.trim, PAT.wood);
  b.add(rbox(0.16, 0.12, len, 0.05), place([halfW - 0.08, rail, zc]), C.trim, PAT.wood);
  b.add(rbox(2 * halfW, 0.22, 0.14, 0.05), place([0, floorY + 0.11, -depth + 0.07]), C.trim, PAT.wood);
  b.add(rbox(0.14, 0.22, len, 0.05), place([-halfW + 0.07, floorY + 0.11, zc]), C.trim, PAT.wood);
  b.add(rbox(0.14, 0.22, len, 0.05), place([halfW - 0.07, floorY + 0.11, zc]), C.trim, PAT.wood);
  b.add(rbox(2 * halfW, 0.2, 0.2, 0.06), place([0, ceilY - 0.1, -depth + 0.1]), C.cream);
  b.add(rbox(0.2, 0.2, len, 0.06), place([-halfW + 0.1, ceilY - 0.1, zc]), C.cream);
  b.add(rbox(0.2, 0.2, len, 0.06), place([halfW - 0.1, ceilY - 0.1, zc]), C.cream);

  // Window in the back wall: a deep frame, a sill, two curtains on a rod.
  const win = { x: 1.1, y: 0.55, w: 3.0, h: 2.7, z: -depth + 0.02 };
  const frame = 0.2;
  b.add(rbox(win.w + 2 * frame, frame, 0.3, 0.06), place([win.x, win.y + win.h / 2 + frame / 2, -depth + 0.15]), C.trim, PAT.wood);
  b.add(rbox(win.w + 2 * frame, frame, 0.3, 0.06), place([win.x, win.y - win.h / 2 - frame / 2, -depth + 0.15]), C.trim, PAT.wood);
  b.add(rbox(frame, win.h, 0.3, 0.06), place([win.x - win.w / 2 - frame / 2, win.y, -depth + 0.15]), C.trim, PAT.wood);
  b.add(rbox(frame, win.h, 0.3, 0.06), place([win.x + win.w / 2 + frame / 2, win.y, -depth + 0.15]), C.trim, PAT.wood);
  b.add(rbox(0.1, win.h, 0.2, 0.04), place([win.x, win.y, -depth + 0.1]), C.trim, PAT.wood);
  b.add(rbox(win.w, 0.1, 0.2, 0.04), place([win.x, win.y + 0.2, -depth + 0.1]), C.trim, PAT.wood);
  b.add(rbox(win.w + 0.9, 0.12, 0.6, 0.05), place([win.x, win.y - win.h / 2 - frame - 0.06, -depth + 0.3]), C.wood, PAT.wood, true);
  const rodY = win.y + win.h / 2 + frame + 0.45;
  b.add(new CylinderGeometry(0.05, 0.05, win.w + 2.8, 10).rotateZ(Math.PI / 2), place([win.x, rodY, -depth + 0.35]), C.trim);
  for (const side of [-1, 1]) {
    const cx = win.x + side * (win.w / 2 + 0.55);
    b.add(rbox(0.9, rodY - 0.1 - (floorY + 0.25), 0.28, 0.12, 3), place([cx, (rodY - 0.1 + floorY + 0.25) / 2, -depth + 0.42]), C.curtain, PAT.none, true);
  }

  // Left of the window: a small wall shelf with a plant, and two framed pictures.
  b.add(rbox(1.5, 0.1, 0.45, 0.03), place([-3.2, 0.1, -depth + 0.24]), C.wood, PAT.wood, true);
  b.add(rbox(0.1, 0.35, 0.3, 0.03), place([-3.8, -0.1, -depth + 0.22]), C.trim);
  b.add(rbox(0.1, 0.35, 0.3, 0.03), place([-2.6, -0.1, -depth + 0.22]), C.trim);
  plant(b, [-3.55, 0.15, -depth + 0.3], 0.55, rand);
  b.add(rbox(0.9, 0.12, 0.2, 0.03), place([-2.8, 0.31, -depth + 0.28], [0, 0.3, 0]), BOOKS[1]);
  b.add(rbox(1.1, 1.45, 0.08, 0.03), place([-3.9, 1.55, -depth + 0.05]), C.trim, PAT.wood);
  b.add(rbox(0.9, 1.25, 0.06, 0.02), place([-3.9, 1.55, -depth + 0.08]), (p: V3): Rgb => (p[1] > 1.7 ? C.mustard : p[0] > -3.9 ? C.teal : C.terracotta));
  b.add(rbox(0.8, 0.8, 0.08, 0.03), place([-2.4, 1.9, -depth + 0.05]), C.trim, PAT.wood);
  b.add(rbox(0.62, 0.62, 0.06, 0.02), place([-2.4, 1.9, -depth + 0.08]), C.cream);

  // Rug: round, with bands the shader draws.
  const rug: [number, number] = [-0.4, -4.6];
  b.add(new CylinderGeometry(3.3, 3.3, 0.06, 48), place([rug[0], floorY + 0.03, rug[1]]), C.teal, PAT.rug);

  // Bookshelf on the left wall, with rows of books and a plant on top.
  const shelfX = -halfW + 0.58;
  const shelfZ0 = -7.7;
  const shelfZ1 = -3.9;
  const shelfLen = shelfZ1 - shelfZ0;
  const shelfCz = (shelfZ0 + shelfZ1) / 2;
  const boards = [0.05, 1.25, 2.45, 3.65, 5.3];
  b.add(rbox(1.1, 5.4, 0.1, 0.03), place([shelfX, floorY + 2.7, shelfZ0]), C.wood, PAT.wood, true);
  b.add(rbox(1.1, 5.4, 0.1, 0.03), place([shelfX, floorY + 2.7, shelfZ1]), C.wood, PAT.wood, true);
  b.add(rbox(0.05, 5.4, shelfLen, 0.02), place([-halfW + 0.03, floorY + 2.7, shelfCz]), C.trim, PAT.wood);
  for (const y of boards) b.add(rbox(1.1, 0.1, shelfLen, 0.03), place([shelfX, floorY + y, shelfCz]), C.wood, PAT.wood, true);
  for (let row = 0; row < 3; row++) {
    const y0 = floorY + boards[row] + 0.05;
    let z = shelfZ0 + 0.12;
    let top = y0;
    const rowMin: V3 = [shelfX - 0.4, y0, shelfZ0];
    while (z < shelfZ1 - 0.35) {
      const w = 0.13 + rand() * 0.2;
      const h = 0.75 + rand() * 0.4;
      const col = BOOKS[Math.floor(rand() * BOOKS.length)];
      const lean = rand() < 0.1 ? 0.25 : 0;
      if (rand() < 0.1) {
        // A gap, with a small plant or object in it.
        z += 0.5;
        continue;
      }
      b.add(rbox(0.82, h, w, 0.025, 1), place([shelfX + 0.05, y0 + h / 2, z + w / 2], [lean, 0, 0]), col);
      top = Math.max(top, y0 + h);
      z += w + 0.01;
    }
    b.occluders.push({ min: rowMin, max: [shelfX + 0.5, top, shelfZ1 - 0.05] });
  }
  // A plant and a small frame on the top shelf.
  const topY = floorY + boards[4] + 0.05;
  plant(b, [shelfX + 0.05, topY, shelfZ0 + 1.0], 0.75, rand);
  b.add(rbox(0.1, 0.9, 0.7, 0.03), place([shelfX + 0.35, topY + 0.45, shelfCz + 0.9], [0, 0, 0.12]), C.trim, PAT.wood);
  b.add(rbox(0.06, 0.7, 0.5, 0.02), place([shelfX + 0.3, topY + 0.45, shelfCz + 0.9], [0, 0, 0.12]), C.mustard);

  // Armchair against the right wall, turned a little toward the room.
  const chairAt: V3 = [3.9, floorY, -5.7];
  const chairRot = 0.55;
  const chair = (local: V3, w: number, h: number, d: number, color: Rgb, r = 0.12, occ = false, rot: V3 = [0, 0, 0]) => {
    const c = Math.cos(chairRot);
    const s = Math.sin(chairRot);
    const x = chairAt[0] + local[0] * c + local[2] * s;
    const z = chairAt[2] - local[0] * s + local[2] * c;
    b.add(rbox(w, h, d, r, 3), place([x, chairAt[1] + local[1], z], [rot[0], rot[1] + chairRot, rot[2]]), color, PAT.none, occ);
  };
  chair([0, 0.78, 0], 2.0, 0.5, 1.8, C.mustard, 0.2, true);
  chair([0, 1.7, -0.78], 2.0, 1.7, 0.45, C.mustard, 0.2, true, [-0.12, 0, 0]);
  chair([-1.08, 1.15, 0], 0.4, 0.95, 1.8, C.mustard, 0.16, true);
  chair([1.08, 1.15, 0], 0.4, 0.95, 1.8, C.mustard, 0.16, true);
  chair([0, 1.12, 0.1], 1.5, 0.3, 1.25, C.terracotta, 0.14);
  for (const lx of [-0.85, 0.85]) for (const lz of [-0.75, 0.75]) {
    const c = Math.cos(chairRot);
    const s = Math.sin(chairRot);
    b.add(new CylinderGeometry(0.07, 0.05, 0.55, 8), place([chairAt[0] + lx * c + lz * s, floorY + 0.28, chairAt[2] - lx * s + lz * c]), C.trim);
  }

  // Side table with the lamp and a mug, near the opening so it parallaxes against everything behind.
  const tableAt: [number, number] = [2.3, -3.1];
  const topY2 = floorY + 1.55;
  b.add(new CylinderGeometry(0.78, 0.78, 0.09, 28), place([tableAt[0], topY2, tableAt[1]]), C.wood, PAT.wood, true);
  b.add(new CylinderGeometry(0.1, 0.1, 1.5, 10), place([tableAt[0], floorY + 0.8, tableAt[1]]), C.trim);
  b.add(new CylinderGeometry(0.5, 0.58, 0.08, 24), place([tableAt[0], floorY + 0.06, tableAt[1]]), C.trim);
  b.add(new CylinderGeometry(0.28, 0.34, 0.42, 16), place([tableAt[0], topY2 + 0.27, tableAt[1]]), C.cream, PAT.none, true);
  b.add(new CylinderGeometry(0.055, 0.055, 0.45, 8), place([tableAt[0], topY2 + 0.68, tableAt[1]]), C.trim);
  const mug: V3 = [tableAt[0] - 0.5, topY2 + 0.18, tableAt[1] + 0.25];
  b.add(new CylinderGeometry(0.17, 0.15, 0.27, 16), place([mug[0], mug[1], mug[2]]), C.teal, PAT.none, true);
  b.add(new CylinderGeometry(0.14, 0.14, 0.01, 14), place([mug[0], mug[1] + 0.12, mug[2]]), [0.25, 0.14, 0.08]);
  // A small book stack on the table.
  b.add(rbox(0.7, 0.1, 0.5, 0.03), place([tableAt[0] + 0.15, topY2 + 0.09, tableAt[1] + 0.45], [0, 0.35, 0]), C.terracotta, PAT.none, true);
  b.add(rbox(0.6, 0.1, 0.45, 0.03), place([tableAt[0] + 0.15, topY2 + 0.19, tableAt[1] + 0.45], [0, 0.1, 0]), BOOKS[2], PAT.none, true);

  // A plant in the far right corner and a framed picture on the right wall.
  plant(b, [5.1, floorY, -7.0], 1.7, rand, true);
  b.add(rbox(0.08, 1.3, 1.0, 0.03), place([halfW - 0.08, 0.7, -3.4]), C.trim, PAT.wood);
  b.add(rbox(0.05, 1.1, 0.8, 0.02), place([halfW - 0.1, 0.7, -3.4]), (p: V3): Rgb => (p[1] > 0.7 ? C.mustard : C.teal));
  b.add(rbox(0.08, 0.9, 0.7, 0.03), place([halfW - 0.08, 0.1, -5.1]), C.trim, PAT.wood);
  b.add(rbox(0.05, 0.72, 0.52, 0.02), place([halfW - 0.1, 0.1, -5.1]), C.terracotta);

  // The cat, curled on the rug: its own mesh, so it can breathe.
  const catPivot: V3 = [-1.2, floorY + 0.06, -3.7];
  const stripes: Albedo = (p: V3): Rgb => {
    const s = Math.sin((p[0] + p[2] * 0.7) * 11) * 0.5 + 0.5;
    return s > 0.72 ? C.tabbyDark : C.tabby;
  };
  cat.add(new SphereGeometry(0.72, 20, 14), place([0, 0.42, 0], [0, 0, 0], [1, 0.55, 0.85]), stripes);
  cat.add(new SphereGeometry(0.36, 16, 12), place([0.7, 0.36, 0.28]), stripes);
  cat.add(new ConeGeometry(0.12, 0.22, 4), place([0.78, 0.7, 0.12], [0, 0.4, -0.15]), C.tabby);
  cat.add(new ConeGeometry(0.12, 0.22, 4), place([0.84, 0.68, 0.46], [0, 0.4, 0.2]), C.tabby);
  cat.add(new SphereGeometry(0.06, 8, 6), place([1.03, 0.32, 0.38], [0, 0, 0], [1, 0.7, 1]), [0.95, 0.65, 0.6]);
  for (let i = 0; i < 7; i++) {
    const a = 0.5 + i * 0.42;
    const r = 0.74 - i * 0.012;
    cat.add(new SphereGeometry(0.15 - i * 0.008, 10, 8), place([-Math.cos(a) * r * 0.9 + 0.1, 0.16, Math.sin(a) * r * 0.75 - 0.1]), i > 4 ? C.cream : C.tabby);
  }
  const catHull: Aabb = { min: [catPivot[0] - 0.95, catPivot[1], catPivot[2] - 0.8], max: [catPivot[0] + 1.2, catPivot[1] + 0.8, catPivot[2] + 0.9] };

  // Emissive things: the lamp shade, string-light bulbs.
  const bulb: V3 = [tableAt[0], topY2 + 0.95, tableAt[1]];
  em.add(new CylinderGeometry(0.46, 0.66, 0.56, 24, 1, true), place([tableAt[0], topY2 + 0.98, tableAt[1]]), [1.0, 0.72, 0.38]);
  const bulbs: V3[] = [];
  const stringN = 13;
  for (let i = 0; i < stringN; i++) {
    const s = i / (stringN - 1);
    const x = -halfW + 0.5 + s * (2 * halfW - 1);
    const y = ceilY - 0.45 - 0.32 * Math.sin(Math.PI * s);
    bulbs.push([x, y, -depth + 0.28]);
    em.add(new SphereGeometry(0.075, 8, 6), place([x, y, -depth + 0.28]), [1, 0.82, 0.5]);
    if (i > 0) {
      const px = -halfW + 0.5 + ((i - 1) / (stringN - 1)) * (2 * halfW - 1);
      const py = ceilY - 0.45 - 0.32 * Math.sin(Math.PI * ((i - 1) / (stringN - 1)));
      const len = Math.hypot(x - px, y - py);
      b.add(new CylinderGeometry(0.012, 0.012, len, 4), place([(x + px) / 2, (y + py) / 2, -depth + 0.27], [0, 0, Math.atan2(-(x - px), y - py)]), [0.1, 0.07, 0.05]);
    }
  }

  // Paper lanterns hanging from the ceiling at different heights and sizes: something to look at when looking up.
  const pendants: Array<{ at: V3; r: number }> = [
    { at: [-0.8, ceilY - 1.7, -5.4], r: 0.5 },
    { at: [2.6, ceilY - 1.2, -4.2], r: 0.36 },
    { at: [-3.4, ceilY - 2.1, -6.6], r: 0.42 },
    { at: [4.0, ceilY - 1.5, -7.0], r: 0.3 },
  ];
  for (const { at, r } of pendants) {
    em.add(new SphereGeometry(r, 16, 12), place(at, [0, 0, 0], [1, 1.15, 1]), [1.0, 0.78, 0.46]);
    const cord = ceilY - at[1];
    b.add(new CylinderGeometry(0.012, 0.012, cord, 4), place([at[0], ceilY - cord / 2, at[2]]), [0.1, 0.07, 0.05]);
    b.add(new CylinderGeometry(0.12, 0.12, 0.04, 10), place([at[0], ceilY - 0.02, at[2]]), C.trim);
  }

  // Lights for the bake.
  const lampSamples: V3[] = [[bulb[0] + 0.18, bulb[1], bulb[2]], [bulb[0] - 0.18, bulb[1], bulb[2]], [bulb[0], bulb[1], bulb[2] + 0.18], [bulb[0], bulb[1], bulb[2] - 0.18], [bulb[0], bulb[1] + 0.12, bulb[2]]];
  const lampLights: BakeLight[] = [
    { samples: lampSamples, color: [1.0, 0.66, 0.38], intensity: 3.0, reach: 3.8 },
    ...pendants.map((q): BakeLight => ({ samples: [q.at], color: [1.0, 0.7, 0.4], intensity: 1.5, reach: 3.4 })),
    ...bulbs.map((p): BakeLight => ({ samples: [p], color: [1.0, 0.76, 0.46], intensity: 0.22, reach: 2.4 })),
  ];
  const winSamples: V3[] = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) winSamples.push([win.x + (i - 1) * win.w * 0.4, win.y + (j - 1) * win.h * 0.4, win.z + 0.05]);
  const fillLights: BakeLight[] = [{ samples: winSamples, color: [0.3, 0.42, 0.95], intensity: 1.5, reach: 4.5, facing: [0, 0, 1] }];

  return { catHull, builder: b, cat, emissive: em, lampLights, fillLights, anchors: { lampBulb: bulb, mug, bulbs, catPivot, windowRect: win, rugCenter: rug, pendants: pendants.map(q => q.at) } };
}

/** A clay-style plant: a tapered pot, soil and rounded leaf blades fanned out. */
function plant(b: MeshBuilder, at: V3, scale: number, rand: () => number, tall = false): void {
  const potH = 0.55 * scale;
  b.add(new CylinderGeometry(0.34 * scale, 0.25 * scale, potH, 14), place([at[0], at[1] + potH / 2, at[2]]), C.pot, PAT.none, true);
  b.add(new CylinderGeometry(0.31 * scale, 0.31 * scale, 0.04, 12), place([at[0], at[1] + potH - 0.02, at[2]]), [0.2, 0.12, 0.08]);
  const blades = tall ? 11 : 8;
  for (let i = 0; i < blades; i++) {
    const a = i * 2.399963 + rand();
    const lean = 0.35 + rand() * 0.6;
    const len = (tall ? 1.6 : 0.9) * scale * (0.7 + rand() * 0.5);
    const color = rand() < 0.5 ? C.leaf : C.leafDark;
    const cx = at[0] + Math.sin(a) * Math.sin(lean) * len * 0.5;
    const cz = at[2] + Math.cos(a) * Math.sin(lean) * len * 0.5;
    const cy = at[1] + potH + Math.cos(lean) * len * 0.5;
    b.add(new SphereGeometry(0.5, 10, 8), place([cx, cy, cz], [Math.cos(a) * lean, a, -Math.sin(a) * lean], [0.28 * scale, len, 0.08 * scale]), color, PAT.none, i % 4 === 0);
  }
}
