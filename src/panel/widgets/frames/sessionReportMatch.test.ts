import { describe, expect, it } from 'vitest';
import type { GameReportSummary } from '../../../api/fps';
import { groupCaptureRows, hasHardwareSeries, matchReport } from './sessionReportMatch';

const report = (id: string, gameKey: string, startedUtcMs: number, endedUtcMs: number): GameReportSummary => ({
  id, gameKey, gameName: 'G', store: 'steam', startedUtcMs, endedUtcMs, focusedSec: 0,
  avgFps: null, low1Fps: null, maxCpuTemp: null, maxGpuTemp: null,
});

describe('matchReport', () => {
  const session = { startedUtcMs: 1000, endedUtcMs: 2000 };

  it('picks the same-game report with the largest overlap', () => {
    const reports = [report('a', 'steam:1', 0, 1100), report('b', 'steam:1', 900, 2500), report('c', 'steam:2', 0, 3000)];
    expect(matchReport(session, 'steam:1', reports)?.id).toBe('b');
  });

  it('keeps the first report on equal overlap', () => {
    const reports = [report('a', 'steam:1', 1000, 1500), report('b', 'steam:1', 1500, 2000)];
    expect(matchReport(session, 'steam:1', reports)?.id).toBe('a');
  });

  it('returns null when nothing overlaps or the game differs', () => {
    expect(matchReport(session, 'steam:1', [report('a', 'steam:1', 2000, 3000)])).toBeNull();
    expect(matchReport(session, 'steam:1', [report('a', 'steam:2', 0, 3000)])).toBeNull();
    expect(matchReport(session, 'steam:1', [])).toBeNull();
  });
});

describe('hasHardwareSeries', () => {
  it('is false for FPS-only or all-null hardware series, true once a hardware value exists', () => {
    expect(hasHardwareSeries({ series: { fps: [1, 2], 'fps.low1': [1, 2] } })).toBe(false);
    expect(hasHardwareSeries({ series: { fps: [1], frametime: [8.3], 'frametime.max': [12] } })).toBe(false);
    expect(hasHardwareSeries({ series: { fps: [1], 'cpu.temp': [null, null] } })).toBe(false);
    expect(hasHardwareSeries({ series: { fps: [1], 'cpu.temp': [null, 70] } })).toBe(true);
  });
});

describe('groupCaptureRows', () => {
  const sess = (id: string, startedUtcMs: number, endedUtcMs: number, avgFps = 100) => ({
    id, startedUtcMs, endedUtcMs, focusedSec: (endedUtcMs - startedUtcMs) / 1000, validSec: 0, avgFps, p1Fps: 0, p99Fps: 0, minFps: 0, maxFps: 0,
    dispW: 1920, dispH: 1080, refreshHz: 60, fullscreen: true, capped: false, capValue: 0,
  });

  it('merges sessions of one report, spans the report, and sorts rows newest first', () => {
    const r = { ...report('r1', 'steam:1', 0, 10_000), avgFps: null };
    const rows = groupCaptureRows(
      [sess('c', 7000, 9000, 40), sess('b', 3000, 5000, 100), sess('a', 500, 2000, 80), sess('solo', 20_000, 21_000)],
      'steam:1', [r],
    );
    expect(rows.map(x => x.id)).toEqual(['solo', 'r1']);
    const run = rows[1];
    expect(run.sessions.map(x => x.id)).toEqual(['a', 'b', 'c']);
    expect([run.startedUtcMs, run.endedUtcMs, run.durationSec]).toEqual([0, 10_000, 10]);
    expect(run.avgFps).toBeCloseTo(72.7, 1);
  });

  it('prefers the report avg when it has one', () => {
    const r = { ...report('r1', 'steam:1', 0, 10_000), avgFps: 123 };
    expect(groupCaptureRows([sess('a', 0, 5000, 80)], 'steam:1', [r])[0].avgFps).toBe(123);
  });
});
