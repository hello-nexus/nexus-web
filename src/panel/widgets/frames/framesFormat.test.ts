import { describe, expect, it } from 'vitest';
import { formatClockGhz, reportTickFormat } from './framesFormat';

describe('reportTickFormat', () => {
  const at = new Date(2026, 11, 7, 11, 48, 30).getTime();

  it('adds seconds when ticks fall less than a minute apart, so a short run never repeats a label', () => {
    const format = reportTickFormat(2 * 60_000, 4, '24h');
    const labels = [0, 40_000, 80_000, 120_000].map(d => format(at + d));
    expect(new Set(labels).size).toBe(4);
    expect(format(at)).toMatch(/11:48:30/);
  });

  it('keeps minute labels for a long run', () => {
    expect(reportTickFormat(60 * 60_000, 4, '24h')(at)).not.toMatch(/:30$/);
  });
});

describe('formatClockGhz', () => {
  it('fits a four-digit MHz clock in seven characters', () => {
    expect(formatClockGhz(5_975)).toBe('6.0 GHz');
    expect(formatClockGhz(2_100)).toBe('2.1 GHz');
  });
});
