import { describe, expect, it } from 'vitest';
import { krakenCropPlan } from './nzxt-kraken';

type Pt = [number, number];

/** Where the plan's transform sends a source pixel (the transform works on source-centered coordinates). */
function toPanel(plan: ReturnType<typeof krakenCropPlan>, sw: number, sh: number, [u, v]: Pt): Pt {
  const [a, b, c, d, e, f] = plan.matrix;
  const x = u - sw / 2;
  const y = v - sh / 2;
  return [a * x + c * y + e, b * x + d * y + f].map(n => Math.round(n * 1e6) / 1e6 + 0) as Pt;
}

describe('krakenCropPlan', () => {
  const full = { x: 0, y: 0, w: 1, h: 1 };

  it('maps an uncropped, unoriented source onto the panel', () => {
    const plan = krakenCropPlan(full, 400, 200, 100, 100);
    expect(plan.source).toEqual({ x: 0, y: 0, w: 400, h: 200 });
    expect(toPanel(plan, 400, 200, [0, 0])).toEqual([0, 0]);
    expect(toPanel(plan, 400, 200, [400, 200])).toEqual([100, 100]);
  });

  it('crops a region and scales it to the panel', () => {
    const plan = krakenCropPlan({ x: 0.25, y: 0.5, w: 0.5, h: 0.5 }, 400, 200, 100, 100);
    expect(plan.source).toEqual({ x: 100, y: 100, w: 200, h: 100 });
    expect(toPanel(plan, 400, 200, [100, 100])).toEqual([0, 0]);
    expect(toPanel(plan, 400, 200, [300, 200])).toEqual([100, 100]);
  });

  it('mirrors in source space', () => {
    const plan = krakenCropPlan({ ...full, mirror: true }, 400, 200, 100, 100);
    expect(toPanel(plan, 400, 200, [0, 0])).toEqual([100, 0]);
    expect(toPanel(plan, 400, 200, [400, 0])).toEqual([0, 0]);
  });

  it.each([
    // A clockwise quarter turn sends the top-left corner to the top-right, as ffmpeg transpose=1 does.
    [90, [0, 0], [100, 0]],
    [90, [400, 0], [100, 100]],
    [180, [0, 0], [100, 100]],
    [270, [0, 0], [0, 100]],
  ] as [number, Pt, Pt][])('rotates %i degrees clockwise', (rotate, from, to) => {
    const plan = krakenCropPlan({ ...full, rotate }, 400, 200, 100, 100);
    expect(toPanel(plan, 400, 200, from)).toEqual(to);
  });

  it('flips before turning, like the service', () => {
    // hflip sends the top-left corner to the top-right, the clockwise turn then to the bottom-right.
    const plan = krakenCropPlan({ ...full, rotate: 90, mirror: true }, 400, 200, 100, 100);
    expect(toPanel(plan, 400, 200, [0, 0])).toEqual([100, 100]);
    expect(toPanel(plan, 400, 200, [400, 0])).toEqual([100, 0]);
  });

  it('crops in the oriented frame and bounds the matching source region', () => {
    // Oriented frame of a 400x200 source turned 90 is 200x400; take its top half.
    const plan = krakenCropPlan({ x: 0, y: 0, w: 1, h: 0.5, rotate: 90 }, 400, 200, 100, 100);
    // A clockwise turn puts the source's left edge on top, so that half is the left half.
    expect(plan.source).toEqual({ x: 0, y: 0, w: 200, h: 200 });
    expect(toPanel(plan, 400, 200, [0, 0])).toEqual([100, 0]);
    expect(toPanel(plan, 400, 200, [0, 200])).toEqual([0, 0]);
    expect(toPanel(plan, 400, 200, [200, 0])).toEqual([100, 100]);
  });
});
