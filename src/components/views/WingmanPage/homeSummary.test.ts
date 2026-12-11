import { describe, expect, it } from 'vitest';
import type { AppWindowSeries } from '../../../api/monitoringHistoryApps';
import type { DiagnosticsTemperaturesResponse } from '../../../api/diagnostics';
import type { FpsRangeSession } from '../../../api/fps';
import type { GuardResponse } from '../../../api/cooling';
import { gamingWeek, guardCatch, homeExamples, hottestMoment, topApps } from './homeSummary';

const app = (name: string, avg: number): AppWindowSeries => ({ name, avg, max: avg, points: [] });
const HOUR = 3_600_000;
const play = (gameKey: string, startedUtcMs: number, hours: number, avgFps = 100): FpsRangeSession => ({
  id: `${gameKey}-${startedUtcMs}`, gameKey, name: gameKey, store: 'steam', startedUtcMs, endedUtcMs: startedUtcMs + hours * HOUR, avgFps,
});
const temps = (over: Partial<DiagnosticsTemperaturesResponse>): DiagnosticsTemperaturesResponse => ({
  supported: true, bucketMinutes: 5, retentionDays: 30, series: [], episodes: [], ...over,
});

describe('topApps', () => {
  it('ranks on the unrounded share, busiest first, capped', () => {
    expect(topApps([app('a', 3.44), app('b', 20.26), app('c', 0.2), app('d', 9), app('e', 5), app('f', 1)])).toEqual([
      { name: 'b', percent: 20.26 }, { name: 'd', percent: 9 }, { name: 'e', percent: 5 },
    ]);
  });
  it('keeps a small share that a whole number would round to zero, and drops one that shows as 0.0', () => {
    expect(topApps([app('small', 0.4), app('none', 0.01)])).toEqual([{ name: 'small', percent: 0.4 }]);
  });
  it('is empty when there is nothing to show', () => {
    expect(topApps([])).toEqual([]);
    expect(topApps([app('a', Number.NaN)])).toEqual([]);
  });
});

describe('hottestMoment', () => {
  const point = (max: number) => ({ t: 0, avg: max, max });
  const ep = (componentId: string, kind: 'cpu' | 'gpu' | 'storage' | null = componentId.startsWith('gpu') ? 'gpu' : componentId === 'ssd' ? 'storage' : 'cpu') => ({ componentId, kind: kind ?? undefined, name: componentId, startUtc: '', endUtc: '', peakC: 90, thresholdC: 85 });
  const series = [
    { id: 'cpu', kind: 'cpu' as const, name: 'CPU', points: [point(60), point(81.4)] },
    { id: 'gpu:0', kind: 'gpu' as const, name: 'GPU', points: [point(70)] },
    { id: 'ssd', kind: 'storage' as const, name: 'SSD', points: [point(99)] },
  ];
  it('picks the hottest CPU or GPU point unrounded and counts only that kind of episode', () => {
    const result = hottestMoment(temps({ series, episodes: [ep('cpu'), ep('cpu'), ep('gpu:0'), ep('ssd')] }));
    expect(result).toEqual({ kind: 'cpu', peakC: 81.4, episodes: 2 });
  });
  it('uses the service total when the list was cut and holds only this kind', () => {
    expect(hottestMoment(temps({ series, episodes: [ep('cpu'), ep('cpu')], episodeTotal: 700 }))?.episodes).toBe(700);
  });
  it('gives no count when the list was cut and mixes kinds, rather than an undercount', () => {
    expect(hottestMoment(temps({ series, episodes: [ep('cpu'), ep('ssd')], episodeTotal: 700 }))?.episodes).toBeNull();
  });
  it('gives no count when the service sent no episode kind', () => {
    expect(hottestMoment(temps({ series, episodes: [ep('cpu', null)] }))?.episodes).toBeNull();
  });
  it('is null when unsupported, missing or empty', () => {
    expect(hottestMoment(temps({ series, episodes: [] }))?.episodes).toBe(0);
    expect(hottestMoment(null)).toBeNull();
    expect(hottestMoment(temps({ supported: false, series }))).toBeNull();
    expect(hottestMoment(temps({ series: [{ id: 'cpu', kind: 'cpu', name: 'CPU', points: [] }] }))).toBeNull();
  });
});

describe('guardCatch', () => {
  const now = 100 * 86_400_000;
  const guardWith = (lastTrip: GuardResponse['lastTrip']) => ({ lastTrip } as GuardResponse);
  it('reports a recent ended trip', () => {
    expect(guardCatch(guardWith({ atUtcMs: now - 1000, peakC: 94.6, reason: 'limit', escalated: false, endedAtUtcMs: now - 500 }), now)).toEqual({ peakC: 94.6, atUtcMs: now - 1000 });
  });
  it('ignores a trip still active, an old one, or none', () => {
    expect(guardCatch(guardWith({ atUtcMs: now - 1000, peakC: 94, reason: 'limit', escalated: false, endedAtUtcMs: null }), now)).toBeNull();
    expect(guardCatch(guardWith({ atUtcMs: now - 8 * 86_400_000, peakC: 94, reason: 'limit', escalated: false, endedAtUtcMs: now - 8 * 86_400_000 + 1000 }), now)).toBeNull();
    expect(guardCatch(guardWith({ atUtcMs: now - 1000, peakC: Number.NaN, reason: 'limit', escalated: false, endedAtUtcMs: now }), now)).toBeNull();
    expect(guardCatch(guardWith(null), now)).toBeNull();
    expect(guardCatch(null, now)).toBeNull();
  });
});

describe('gamingWeek', () => {
  const from = 10 * 24 * HOUR;
  const to = from + 7 * 24 * HOUR;
  it('sums the time in the window, names the most played game and weights its FPS by time', () => {
    const result = gamingWeek([play('A', from + HOUR, 1, 90), play('B', from + 5 * HOUR, 2, 140), play('B', from + 10 * HOUR, 1, 80)], from, to);
    expect(result?.ms).toBe(4 * HOUR);
    expect(result?.topGame).toBe('B');
    expect(result?.topAvgFps).toBeCloseTo(120);
  });
  it('keeps the time of a session with no FPS but leaves it out of the average', () => {
    const result = gamingWeek([play('B', from + HOUR, 2, 100), play('B', from + 5 * HOUR, 2, 0)], from, to);
    expect(result?.ms).toBe(4 * HOUR);
    expect(result?.topAvgFps).toBe(100);
  });
  it('has no average when no session of the top game reports FPS', () => {
    expect(gamingWeek([play('B', from + HOUR, 2, 0)], from, to)).toMatchObject({ ms: 2 * HOUR, topGame: 'B', topAvgFps: null });
  });
  it('counts only the part of a session inside the window and ignores one outside it', () => {
    const result = gamingWeek([play('A', from - 2 * HOUR, 3, 100), play('Old', from - 30 * HOUR, 2, 100)], from, to);
    expect(result?.ms).toBe(HOUR);
    expect(result?.topGame).toBe('A');
  });
  it('is null with no play in the window', () => {
    expect(gamingWeek([], from, to)).toBeNull();
    expect(gamingWeek([play('Old', from - 30 * HOUR, 2)], from, to)).toBeNull();
  });
});

describe('homeExamples', () => {
  it('names the busiest app in the first analysis when known', () => {
    expect(homeExamples('Chrome')[0]).toMatchObject({ key: 'wingman.home.example.appCpu', params: { app: 'Chrome' } });
    expect(homeExamples(null)[0].key).toBe('wingman.home.example.heavyApps');
  });
  it('covers analyze, report and build', () => {
    const groups = new Set(homeExamples(null).map(e => e.group));
    expect([...groups].sort()).toEqual(['analyze', 'build', 'report']);
  });
});
