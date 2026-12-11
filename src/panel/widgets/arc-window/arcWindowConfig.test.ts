import { describe, expect, it } from 'vitest';
import { ARC_WINDOW_DEFAULTS, clampPov, dragEye, POV_HEIGHT_LIMIT_IN, POV_OFFSET_LIMIT_IN, POV_DIST_RANGE, readArcWindowConfig, resolveMount, resetViewPatch, zoomEye } from './arcWindowConfig';

describe('readArcWindowConfig', () => {
  it('returns the defaults for an empty config', () => {
    expect(readArcWindowConfig(undefined)).toEqual(ARC_WINDOW_DEFAULTS);
  });

  it('clamps out-of-range values and ignores the wrong types', () => {
    const cfg = readArcWindowConfig({ mount: 'horizontal', curveDeg: 500, povX: -99, povY: 'x', povDist: 1 });
    expect(cfg.mount).toBe('horizontal');
    expect(cfg.curveDeg).toBe(120);
    expect(cfg.povX).toBe(-4);
    expect(cfg.povY).toBe(0);
    expect(cfg.povDist).toBe(POV_DIST_RANGE.min);
    expect(readArcWindowConfig({ revealIn: 99, followPhone: false })).toMatchObject({ revealIn: 0.5, followPhone: false });
    expect(readArcWindowConfig({ revealIn: -3 })).toMatchObject({ revealIn: 0.05, followPhone: true });
  });
});

describe('resolveMount', () => {
  it('follows the tile\'s shape unless a mount is set', () => {
    expect(resolveMount('auto', 540 / 1120)).toBe('vertical');
    expect(resolveMount('auto', 1120 / 540)).toBe('horizontal');
    expect(resolveMount('auto', 1)).toBe('horizontal');
    expect(resolveMount('vertical', 2)).toBe('vertical');
    expect(resolveMount('horizontal', 0.5)).toBe('horizontal');
  });

  it('reads anything unknown as automatic', () => {
    expect(readArcWindowConfig({ mount: 'sideways' }).mount).toBe('auto');
    expect(readArcWindowConfig({}).mount).toBe('auto');
  });
});

describe('view gestures', () => {
  it('moves the eye with the hand and clamps it', () => {
    const moved = dragEye({ povX: 0, povY: 0 }, 100, -50, 400, 4);
    expect(moved.povX).toBeCloseTo(1, 9);
    expect(moved.povY).toBeCloseTo(0.5, 9);
    expect(dragEye({ povX: 3.9, povY: 0 }, 400, 0, 400, 4).povX).toBe(4);
  });

  it('ignores a drag on an unmeasured tile', () => {
    expect(dragEye({ povX: 1, povY: 2 }, 50, 50, 0, 4)).toEqual({ povX: 1, povY: 2 });
  });

  it('zooms out on a positive wheel delta, within range', () => {
    expect(zoomEye(12, 100)).toBeGreaterThan(12);
    expect(zoomEye(12, -100)).toBeLessThan(12);
    expect(zoomEye(29, 5000)).toBe(POV_DIST_RANGE.max);
  });

  it('resets to the default eye', () => {
    expect(resetViewPatch()).toEqual({ povX: 0, povY: 0, povDist: ARC_WINDOW_DEFAULTS.povDist });
  });
});

describe('clampPov', () => {
  it('holds an eye offset inside the range the curtain reaches', () => {
    expect(clampPov(99, -99)).toEqual({ povX: POV_OFFSET_LIMIT_IN, povY: -POV_HEIGHT_LIMIT_IN });
    expect(clampPov(1, 0.5)).toEqual({ povX: 1, povY: 0.5 });
  });
});
