import { describe, it, expect } from 'vitest';
import { clampAxis, fitToBounds, flipSide, placeTooltip, popupBounds } from './tileBoundsGeometry';

const view = { width: 1000, height: 800 };
const box = (left: number, top: number, w: number, h: number) => ({ getBoundingClientRect: () => ({ left, top, right: left + w, bottom: top + h, width: w, height: h }) }) as unknown as Element;

describe('popupBounds', () => {
  it('is the viewport without an element or with an unlaid-out one', () => {
    expect(popupBounds(null, view)).toEqual({ left: 0, top: 0, right: 1000, bottom: 800 });
    expect(popupBounds(box(10, 10, 0, 0), view)).toEqual({ left: 0, top: 0, right: 1000, bottom: 800 });
  });
  it('narrows to the tile box and never leaves the viewport', () => {
    expect(popupBounds(box(100, 50, 200, 150), view)).toEqual({ left: 100, top: 50, right: 300, bottom: 200 });
    expect(popupBounds(box(900, 700, 300, 300), view)).toEqual({ left: 900, top: 700, right: 1000, bottom: 800 });
  });
});

describe('clampAxis', () => {
  it('matches the old viewport clamp when the box starts at zero', () => {
    expect(clampAxis(-20, 100, 0, 1000, 8)).toBe(8);
    expect(clampAxis(950, 100, 0, 1000, 8)).toBe(892);
    expect(clampAxis(300, 100, 0, 1000, 8)).toBe(300);
  });
  it('pins a too-big box to the low margin', () => {
    expect(clampAxis(50, 500, 100, 300, 8)).toBe(108);
  });
});

describe('placeTooltip', () => {
  const bounds = { left: 100, top: 50, right: 300, bottom: 200 };
  const anchor = { left: 120, top: 60, right: 160, bottom: 80 };
  it('keeps the tooltip inside the tile', () => {
    const p = placeTooltip('left', anchor, 80, 20, bounds, 8, 8);
    expect(p.left).toBe(108);
  });
  it('flips to the opposite side only when asked and only if it fits', () => {
    expect(flipSide('top', anchor, 60, 20, bounds, 8, 8)).toBe('bottom');
    expect(placeTooltip('top', anchor, 60, 20, bounds, 8, 8, true).top).toBe(88);
    expect(placeTooltip('top', anchor, 60, 20, bounds, 8, 8, false).top).toBe(58);
    expect(flipSide('top', anchor, 60, 400, bounds, 8, 8)).toBe('top');
  });
});

describe('fitToBounds', () => {
  const bounds = { left: 100, top: 50, right: 300, bottom: 200 };
  it('caps size to the box minus the margins and scrolls', () => {
    const el = document.createElement('div');
    fitToBounds(el, bounds, 8);
    expect(el.style.maxWidth).toBe('184px');
    expect(el.style.maxHeight).toBe('134px');
    expect(el.style.overflow).toBe('auto');
    expect(el.style.minWidth).toBe('');
  });
  it('lifts min-width on request and lets a bigger box grow it back', () => {
    const el = document.createElement('div');
    fitToBounds(el, bounds, 8, true);
    expect(el.style.minWidth).toBe('0px');
    fitToBounds(el, { ...bounds, right: 500 }, 8);
    expect(el.style.maxWidth).toBe('384px');
  });
});
