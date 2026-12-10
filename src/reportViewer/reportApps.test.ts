import { describe, expect, it } from 'vitest';
import { appsInWindow, memoryTotalMbOf } from './reportApps';

const app = (name: string, ...avgs: number[]) => ({
  name, avg: 0, max: 0, points: avgs.map((avg, i) => ({ t: i * 1000, avg })),
});

describe('appsInWindow', () => {
  it('averages the points inside the window', () => {
    const [item] = appsInWindow([app('a', 10, 20, 30, 40)], [1000, 2000]);
    expect(item.current).toBe(25);
    expect(item.values).toEqual([20, 30]);
  });

  it('drops an app with no points in the window', () => {
    expect(appsInWindow([app('a', 10), app('b', 1, 2, 3)], [2000, 3000]).map(i => i.name)).toEqual(['b']);
  });
});

describe('memoryTotalMbOf', () => {
  it('reads the leading capacity', () => {
    expect(memoryTotalMbOf('32 GB DDR5-4800 (2 x 16 GB)')).toBe(32768);
  });

  it('is null without one', () => {
    expect(memoryTotalMbOf('')).toBeNull();
    expect(memoryTotalMbOf(undefined)).toBeNull();
  });
});
