import { describe, expect, it } from 'vitest';
import type { AppWindowSeries } from '../../../api/monitoringHistoryApps';
import type { DiagnosticsTemperaturesResponse } from '../../../api/diagnostics';
import type { FpsGameSummary } from '../../../api/fps';
import type { GuardResponse } from '../../../api/cooling';
import { gamingTotals, guardCatch, homeExamples, hottestMoment, topApps } from './homeSummary';

const app = (name: string, avg: number): AppWindowSeries => ({ name, avg, max: avg, points: [] });
const game = (name: string, focusedSec: number, sessions: number, avgFps = 100): FpsGameSummary => ({
  gameKey: name, name, store: 'steam', steamAppId: null, sessions, focusedSec, avgFps, p1Fps: 0, p99Fps: 0, minFps: 0, maxFps: 0, lastPlayedUtcMs: 0,
});
const temps = (over: Partial<DiagnosticsTemperaturesResponse>): DiagnosticsTemperaturesResponse => ({
  supported: true, bucketMinutes: 5, retentionDays: 30, series: [], episodes: [], ...over,
});

describe('topApps', () => {
  it('returns the busiest apps first, capped, without apps that rounded to zero', () => {
    expect(topApps([app('a', 3.4), app('b', 20.2), app('c', 0.2), app('d', 9), app('e', 5), app('f', 1)])).toEqual([
      { name: 'b', percent: 20 }, { name: 'd', percent: 9 }, { name: 'e', percent: 5 },
    ]);
  });
  it('is empty when there is nothing to show', () => {
    expect(topApps([])).toEqual([]);
    expect(topApps([app('a', Number.NaN)])).toEqual([]);
  });
});

describe('hottestMoment', () => {
  const point = (max: number) => ({ t: 0, avg: max, max });
  it('picks the hottest CPU or GPU point and counts the episodes', () => {
    const result = hottestMoment(temps({
      series: [
        { id: 'cpu', kind: 'cpu', name: 'CPU', points: [point(60), point(81.4)] },
        { id: 'gpu', kind: 'gpu', name: 'GPU', points: [point(70)] },
        { id: 'ssd', kind: 'storage', name: 'SSD', points: [point(99)] },
      ],
      episodes: [{ componentId: 'cpu', name: 'CPU', startUtc: '', endUtc: '', peakC: 90, thresholdC: 85 }],
    }));
    expect(result).toEqual({ kind: 'cpu', peakC: 81, episodes: 1 });
  });
  it('is null when unsupported, missing or empty', () => {
    expect(hottestMoment(null)).toBeNull();
    expect(hottestMoment(temps({ supported: false, series: [{ id: 'cpu', kind: 'cpu', name: 'CPU', points: [point(80)] }] }))).toBeNull();
    expect(hottestMoment(temps({ series: [{ id: 'cpu', kind: 'cpu', name: 'CPU', points: [] }] }))).toBeNull();
  });
});

describe('guardCatch', () => {
  const now = 100 * 86_400_000;
  const guardWith = (lastTrip: GuardResponse['lastTrip']) => ({ lastTrip } as GuardResponse);
  it('reports a recent ended trip', () => {
    expect(guardCatch(guardWith({ atUtcMs: now - 1000, peakC: 94.6, reason: 'limit', escalated: false, endedAtUtcMs: now - 500 }), now)).toEqual({ peakC: 95, atUtcMs: now - 1000 });
  });
  it('ignores a trip still active, an old one, or none', () => {
    expect(guardCatch(guardWith({ atUtcMs: now - 1000, peakC: 94, reason: 'limit', escalated: false, endedAtUtcMs: null }), now)).toBeNull();
    expect(guardCatch(guardWith({ atUtcMs: now - 40 * 86_400_000, peakC: 94, reason: 'limit', escalated: false, endedAtUtcMs: now - 39 * 86_400_000 }), now)).toBeNull();
    expect(guardCatch(guardWith(null), now)).toBeNull();
    expect(guardCatch(null, now)).toBeNull();
  });
});

describe('gamingTotals', () => {
  it('sums hours and names the most played game', () => {
    expect(gamingTotals([game('A', 3600, 2, 90.4), game('B', 7200, 3, 144.6)])).toEqual({ hours: 3, sessions: 5, topGame: 'B', topAvgFps: 145 });
  });
  it('is null with no recorded play', () => {
    expect(gamingTotals([])).toBeNull();
    expect(gamingTotals([game('A', 0, 0)])).toBeNull();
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
