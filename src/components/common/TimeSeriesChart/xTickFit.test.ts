import { describe, expect, it } from 'vitest';
import { fitXTickCount } from './xTickFit';

describe('fitXTickCount', () => {
  it('keeps the requested count when the labels have room', () => {
    expect(fitXTickCount(5, 600, 8)).toBe(5);
  });

  it('drops ticks until the labels stop colliding in a narrow tile', () => {
    // Eight-character clock labels need about 76px each; a 150px plot holds two.
    expect(fitXTickCount(5, 150, 8)).toBe(2);
  });

  it('falls back to a single tick when not even two labels fit, and leaves a request of one alone', () => {
    expect(fitXTickCount(5, 40, 8)).toBe(1);
    expect(fitXTickCount(1, 40, 8)).toBe(1);
  });
});
