import { describe, expect, it } from 'vitest';
import { formatClockGhz, reportTickFormat } from './framesFormat';

describe('reportTickFormat', () => {
  const at = new Date(2026, 11, 7, 11, 48, 30).getTime();
  const local = (options: Intl.DateTimeFormatOptions) => new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', hour12: false, ...options });

  it('adds seconds when ticks fall less than a minute apart, so a short run never repeats a label', () => {
    const format = reportTickFormat(2 * 60_000 - 1, 3, '24h');
    expect(new Set([0, 10_000, 20_000].map(d => format(at + d))).size).toBe(3);
    expect(format(at)).toBe(local({ second: '2-digit' }));
  });

  it('keeps minute labels once ticks are a minute or more apart', () => {
    expect(reportTickFormat(2 * 60_000, 3, '24h')(at)).toBe(local({}));
  });
});

describe('formatClockGhz', () => {
  it('shows an axis step with one decimal and an exact clock with two', () => {
    expect(formatClockGhz(2_000)).toBe('2.0 GHz');
    expect(formatClockGhz(4_900)).toBe('4.9 GHz');
    expect(formatClockGhz(5_975)).toBe('5.98 GHz');
    expect(formatClockGhz(4_998)).toBe('5.0 GHz');
  });
});
