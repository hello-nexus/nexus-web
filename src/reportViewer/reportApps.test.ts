import { describe, expect, it } from 'vitest';
import { appUsageValues, appWindowStats, appsInWindow, memoryTotalMbOf } from './reportApps';

const app = (name: string, ...avgs: number[]) => ({
  name, avg: 7, max: 0, points: avgs.map((avg, i) => ({ t: i * 1000, avg })),
});
const win: [number, number] = [0, 5000];

describe('appsInWindow', () => {
  it('reads the value at the selected frame and the sparkline inside the window', () => {
    const [item] = appsInWindow([app('a', 10, 20, 30, 40)], [1000, 2000], 2000, 'Game');
    expect(item.current).toBe(30);
    expect(item.values).toEqual([20, 30]);
  });

  it('drops an app with no points in the window', () => {
    expect(appsInWindow([app('a', 10), app('b', 1, 2, 3)], [2000, 3000], 2000, 'Game').map(i => i.name)).toEqual(['b']);
  });

  it('uses the exported flag', () => {
    const items = appsInWindow([{ ...app('chrome', 1), isApp: true }, { ...app('svchost', 1), isApp: false }], win, 0, 'Game');
    expect(items.map(i => i.isApp)).toEqual([true, false]);
  });

  it('counts the game as an app when the report carries no flags', () => {
    const items = appsInWindow([app('Game-Win64-Shipping', 1), app('System', 1)], win, 0, 'Game');
    expect(items.map(i => i.isApp)).toEqual([true, false]);
  });

  it('leaves the first row of an older report in Background when it does not match the game', () => {
    const items = appsInWindow([app('SWGR-Win64-Shipping', 1), app('System', 1)], win, 0, 'Star Wars: Galactic Racer');
    expect(items.map(i => i.isApp)).toEqual([false, false]);
  });

  it('does not guess once the report carries flags', () => {
    const items = appsInWindow([{ ...app('Game-Win64-Shipping', 1), isApp: false }, { ...app('Gamer', 1), isApp: true }], win, 0, 'Game');
    expect(items.map(i => i.isApp)).toEqual([false, true]);
  });
});

describe('appUsageValues', () => {
  it('gives a figure only for the tabs that list the app, at the selected frame', () => {
    const values = appUsageValues({ cpu: [app('a', 10, 20)], memory: [app('b', 5)] }, 'a', 1000);
    expect(values).toEqual({ cpu: 20 });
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

describe('appWindowStats', () => {
  it('averages and peaks over the points inside the window only', () => {
    const stats = appWindowStats(app('a', 10, 20, 60, 5).points, [1000, 2000]);
    expect(stats).toMatchObject({ avg: 40, max: 60 });
    expect(stats.points).toHaveLength(2);
  });
});
