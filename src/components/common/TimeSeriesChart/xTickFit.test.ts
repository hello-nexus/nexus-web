import { describe, expect, it } from 'vitest';
import { fitXTickCount, labelWidthPx } from './xTickFit';

describe('fitXTickCount', () => {
  it('keeps the requested count when the labels have room', () => {
    expect(fitXTickCount(5, 600, 60)).toBe(5);
  });

  it('drops ticks until the labels stop colliding in a narrow tile', () => {
    // 60px labels need a 72px slot each; a 140px plot holds two.
    expect(fitXTickCount(5, 140, 60)).toBe(2);
  });

  it('falls back to a single tick when not even two labels fit, and leaves a request of one alone', () => {
    expect(fitXTickCount(5, 40, 60)).toBe(1);
    expect(fitXTickCount(1, 40, 60)).toBe(1);
  });
});

describe('labelWidthPx without a canvas', () => {
  it('counts a CJK label as wider than a Latin one of the same length', () => {
    expect(labelWidthPx('12月4日', 11, 'monospace')).toBeGreaterThan(labelWidthPx('12/4/3', 11, 'monospace'));
  });
});
