import { describe, expect, it } from 'vitest';
import { ARC_WINDOW_DEFAULTS, dragEye, POV_DIST_RANGE, readArcWindowConfig, resetViewPatch, zoomEye } from './arcWindowConfig';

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
    expect(readArcWindowConfig({ revealIn: 99, followPhone: 'yes' })).toMatchObject({ revealIn: 3, followPhone: false });
    expect(readArcWindowConfig({ revealIn: -3, followPhone: true })).toMatchObject({ revealIn: 0, followPhone: true });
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
