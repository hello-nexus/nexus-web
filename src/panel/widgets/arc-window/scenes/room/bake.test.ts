import { describe, expect, it } from 'vitest';
import { bakeLighting, hemisphere, rayBox, rayRoom, type Aabb, type BakeInput, type V3 } from './bake';

const room: Aabb = { min: [-6, -3, -8], max: [6, 3, 0] };

describe('rayBox / rayRoom', () => {
  it('finds the near face of a box and misses beside it', () => {
    const box: Aabb = { min: [-1, -1, -5], max: [1, 1, -4] };
    expect(rayBox([0, 0, 0], [0, 0, -1], box, 100)).toBeCloseTo(4, 9);
    expect(rayBox([3, 0, 0], [0, 0, -1], box, 100)).toBe(Infinity);
    expect(rayBox([0, 0, 0], [0, 0, -1], box, 3)).toBe(Infinity);
  });

  it('measures the distance to the wall', () => {
    expect(rayRoom([0, 0, -2], [0, 0, -1], room)).toBeCloseTo(6, 9);
    expect(rayRoom([5, 0, -2], [1, 0, 0], room)).toBeCloseTo(1, 9);
  });
});

describe('hemisphere', () => {
  it('stays on the normal side with unit directions', () => {
    for (const d of hemisphere([0, 1, 0], 16)) {
      expect(d[1]).toBeGreaterThanOrEqual(0);
      expect(Math.hypot(d[0], d[1], d[2])).toBeCloseTo(1, 6);
    }
  });
});

describe('bakeLighting', () => {
  const lamp = { samples: [[0, 2, -4]] as V3[], color: [1, 0.5, 0.2] as V3, intensity: 1, reach: 3 };
  const base = (positions: number[], normals: number[], occluders: Aabb[] = []): BakeInput => ({
    positions, normals, room, occluders, lamp: [lamp], fill: [], ambient: { sky: [0.3, 0.3, 0.3], ground: [0.1, 0.1, 0.1] }, aoRays: 12, aoReach: 3,
  });

  it('lights a floor point under the lamp more than one far from it', () => {
    const r = bakeLighting(base([0, -3, -4, 5, -3, -1], [0, 1, 0, 0, 1, 0]));
    expect(r.lamp[0]).toBeGreaterThan(r.lamp[3]);
    expect(r.lamp[0]).toBeGreaterThan(r.lamp[1]);
  });

  it('shades a point behind a box from the lamp', () => {
    const wall: Aabb = { min: [-1, -3, -3.2], max: [1, 0, -2.8] };
    const lit = bakeLighting(base([0, -3, -5], [0, 1, 0]));
    const shaded = bakeLighting(base([0, -3, -5], [0, 1, 0], [{ min: [-1.5, -1, -4.6], max: [1.5, 3, -4.4] }, wall]));
    expect(shaded.lamp[0]).toBeLessThan(lit.lamp[0] * 0.5);
  });

  it('darkens a corner against open floor with ambient occlusion', () => {
    const r = bakeLighting({ ...base([0, -3, -4, 5.9, -3, -7.9], [0, 1, 0, 0, 1, 0]), lamp: [] });
    expect(r.fill[3]).toBeLessThan(r.fill[0]);
  });

  it('only lights the side a window faces', () => {
    const window: V3[] = [[0, 0, -8]];
    const lights = { samples: window, color: [0.2, 0.3, 0.9] as V3, intensity: 1, reach: 4, facing: [0, 0, 1] as V3 };
    const inFront = bakeLighting({ ...base([0, 0, -4], [0, 0, -1]), lamp: [], fill: [lights] });
    const behind = bakeLighting({ ...base([0, 0, -4], [0, 0, 1]), lamp: [], fill: [lights] });
    expect(inFront.fill[2]).toBeGreaterThan(behind.fill[2]);
  });
});
