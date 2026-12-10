import { describe, expect, it } from 'vitest';
import { appsInWindow, memoryTotalMbOf } from './reportApps';

const app = (name: string, ...avgs: number[]) => ({
  name, avg: 0, max: 0, points: avgs.map((avg, i) => ({ t: i * 1000, avg })),
});

describe('appsInWindow', () => {
  it('averages the points inside the window', () => {
    const [item] = appsInWindow([app('a', 10, 20, 30, 40)], [1000, 2000], 'Game');
    expect(item.current).toBe(25);
    expect(item.values).toEqual([20, 30]);
  });

  it('drops an app with no points in the window', () => {
    expect(appsInWindow([app('a', 10), app('b', 1, 2, 3)], [2000, 3000], 'Game').map(i => i.name)).toEqual(['b']);
  });
});

describe('appsInWindow grouping', () => {
  const win: [number, number] = [0, 5000];

  it('uses the exported flag', () => {
    const items = appsInWindow([{ ...app('chrome', 1), isApp: true }, { ...app('svchost', 1), isApp: false }], win, 'Game');
    expect(items.map(i => i.isApp)).toEqual([true, false]);
  });

  it('counts the game as an app when the report carries no flags', () => {
    const items = appsInWindow([app('Game-Win64-Shipping', 1), app('System', 1)], win, 'Game');
    expect(items.map(i => i.isApp)).toEqual([true, false]);
  });

  it('falls back to the first row when no name matches the game', () => {
    const items = appsInWindow([app('SWGR-Win64-Shipping', 1), app('System', 1)], win, 'Star Wars: Galactic Racer');
    expect(items.map(i => i.isApp)).toEqual([true, false]);
  });

  it('does not guess once the report carries flags', () => {
    const items = appsInWindow([{ ...app('Game-Win64-Shipping', 1), isApp: false }, { ...app('Gamer', 1), isApp: true }], win, 'Game');
    expect(items.map(i => i.isApp)).toEqual([false, true]);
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
