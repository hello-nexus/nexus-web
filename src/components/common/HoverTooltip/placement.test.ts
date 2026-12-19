import { describe, expect, it } from 'vitest';
import { clampToViewport, placeAtPoint, VIEWPORT_MARGIN } from './placement';

describe('placeAtPoint', () => {
  const vw = 1000;
  const vh = 600;
  it('sits below and right of the point when there is room', () => {
    expect(placeAtPoint(100, 100, 200, 40, vw, vh, 14)).toEqual({ left: 114, top: 114 });
  });
  it('flips left of the point near the right edge', () => {
    expect(placeAtPoint(950, 100, 200, 40, vw, vh, 14)).toEqual({ left: 736, top: 114 });
  });
  it('flips above the point near the bottom edge', () => {
    expect(placeAtPoint(100, 590, 200, 40, vw, vh, 14)).toEqual({ left: 114, top: 536 });
  });
  it('flips both ways in the bottom-right corner', () => {
    expect(placeAtPoint(990, 595, 200, 40, vw, vh, 14)).toEqual({ left: 776, top: 541 });
  });
  it('keeps the side with more room when neither side fits', () => {
    expect(placeAtPoint(120, 100, 200, 40, 300, vh, 14).left).toBe(92);
    expect(placeAtPoint(180, 100, 200, 40, 300, vh, 14).left).toBe(8);
  });
  it('stays inside the viewport when neither side has room', () => {
    const p = placeAtPoint(150, 30, 260, 80, 300, 100, 14);
    expect(p.left).toBeGreaterThanOrEqual(VIEWPORT_MARGIN);
    expect(p.left + 260).toBeLessThanOrEqual(300 - VIEWPORT_MARGIN);
    expect(p.top).toBeGreaterThanOrEqual(VIEWPORT_MARGIN);
  });
});

describe('clampToViewport', () => {
  it('pins a box wider than the viewport to the margin', () => {
    expect(clampToViewport(-50, -50, 2000, 20, 1000, 600)).toEqual({ left: VIEWPORT_MARGIN, top: VIEWPORT_MARGIN });
  });
});
