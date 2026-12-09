import { describe, expect, it } from 'vitest';
import type { GameReportSummary } from '../../../api/fps';
import { hasHardwareSeries, matchReport } from './sessionReportMatch';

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
