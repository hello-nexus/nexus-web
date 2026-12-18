// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { fitViewport, toCustomerPoint, toRepPoint } from './geometry';

describe('fitViewport', () => {
  it('scales to the limiting axis and centers the letterbox', () => {
    const fit = fitViewport({ w: 1000, h: 400 }, { w: 1280, h: 720 });
    expect(fit.scale).toBeCloseTo(400 / 720, 10);
    expect(fit.height).toBeCloseTo(400, 10);
    expect(fit.width).toBeCloseTo(1280 * (400 / 720), 10);
    expect(fit.top).toBeCloseTo(0, 10);
    expect(fit.left).toBeCloseTo((1000 - fit.width) / 2, 10);
  });

  it('upscales a small customer window to fill the rep window', () => {
    const fit = fitViewport({ w: 1600, h: 900 }, { w: 800, h: 450 });
    expect(fit.scale).toBe(2);
    expect(fit.left).toBe(0);
    expect(fit.top).toBe(0);
  });

  it('returns an empty box for degenerate sizes', () => {
    expect(fitViewport({ w: 0, h: 10 }, { w: 1, h: 1 }).width).toBe(0);
    expect(fitViewport({ w: 10, h: 10 }, { w: 0, h: 1 }).width).toBe(0);
  });
});

describe('toCustomerPoint', () => {
  const viewport = { w: 1366, h: 768 };
  const container = { w: 1013, h: 611 };
  const fit = fitViewport(container, viewport);
  // The stage sits at an arbitrary page offset.
  const origin = { x: 37, y: 52 };
  const box = { left: origin.x + fit.left, top: origin.y + fit.top, width: fit.width, height: fit.height };

  it('maps the corners of the drawn viewport to the corners of the customer viewport', () => {
    expect(toCustomerPoint(box.left, box.top, box, viewport)).toEqual({ x: 0, y: 0 });
    expect(toCustomerPoint(box.left + box.width, box.top + box.height, box, viewport)).toEqual({ x: 1366, y: 768 });
  });

  it('inverts the forward mapping to within a hundredth of a customer pixel', () => {
    for (const [cx, cy] of [[0, 0], [1, 1], [683, 384], [1365, 767], [123.5, 600.25], [1000, 17]]) {
      const rep = toRepPoint(cx, cy, box, viewport);
      const back = toCustomerPoint(rep.x, rep.y, box, viewport)!;
      expect(Math.abs(back.x - cx)).toBeLessThanOrEqual(0.01);
      expect(Math.abs(back.y - cy)).toBeLessThanOrEqual(0.01);
    }
  });

  it('is exact at an integer scale', () => {
    const b = { left: 10, top: 20, width: 2000, height: 1000 };
    expect(toCustomerPoint(10 + 500, 20 + 250, b, { w: 1000, h: 500 })).toEqual({ x: 250, y: 125 });
  });

  it('returns null in the letterbox bars', () => {
    expect(toCustomerPoint(box.left - 1, box.top + 5, box, viewport)).toBeNull();
    expect(toCustomerPoint(box.left + 5, box.top + box.height + 1, box, viewport)).toBeNull();
  });

  it('clamps to the viewport edge when asked to', () => {
    expect(toCustomerPoint(box.left - 50, box.top + box.height + 50, box, viewport, true)).toEqual({ x: 0, y: 768 });
  });

  it('returns null for an empty box', () => {
    expect(toCustomerPoint(1, 1, { left: 0, top: 0, width: 0, height: 0 }, viewport)).toBeNull();
  });
});
