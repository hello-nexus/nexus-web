import { describe, expect, it } from 'vitest';
import type { GameReport } from '../../../api/fps';
import { gameReportCsv, gameReportFileName } from './gameReportCsv';

const report: GameReport = {
  id: 'a', gameKey: 'steam:1', gameName: 'Half: Life 3?', store: 'steam',
  startedUtcMs: Date.UTC(2026, 11, 7, 20, 0, 0), endedUtcMs: Date.UTC(2026, 11, 7, 20, 0, 6),
  focusedSec: 4, avgFps: 100, low1Fps: 80, maxCpuTemp: 70, maxGpuTemp: 65,
  stepSec: 2,
  series: { fps: [100, null, 90], 'cpu.temp': [60, 61, 62] },
  away: [{ startUtcMs: Date.UTC(2026, 11, 7, 20, 0, 2), endUtcMs: Date.UTC(2026, 11, 7, 20, 0, 4) }],
};

describe('gameReportCsv', () => {
  it('writes one row per step with focus and blanks for missing readings', () => {
    expect(gameReportCsv(report).split('\n')).toEqual([
      'time,focused,fps,cpu.temp',
      '2026-12-07T20:00:00.000Z,1,100,60',
      '2026-12-07T20:00:02.000Z,0,,61',
      '2026-12-07T20:00:04.000Z,1,90,62',
      '',
    ]);
  });

  it('names the file after the game and day', () => {
    expect(gameReportFileName(report)).toBe('Half-Life-3-2026-12-07.csv');
  });
});
