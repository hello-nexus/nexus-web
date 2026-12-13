import { describe, expect, it } from 'vitest';
import { formatClockGhz, formatDateTimeWithYear, formatFrametimeMs, reportTickFormat } from './framesFormat';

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

describe('formatFrametimeMs', () => {
  it('uses whole milliseconds from 10 up and one decimal below', () => {
    expect(formatFrametimeMs(1000)).toBe('1000 ms');
    expect(formatFrametimeMs(16.7)).toBe('17 ms');
    expect(formatFrametimeMs(10)).toBe('10 ms');
    expect(formatFrametimeMs(2.64)).toBe('2.6 ms');
    expect(formatFrametimeMs(0)).toBe('0.0 ms');
  });
});

describe('formatDateTimeWithYear', () => {
  const at = new Date(2026, 11, 9, 14, 5).getTime();

  it('includes the year on the system format and honors the clock format', () => {
    expect(formatDateTimeWithYear(at, 'system', '24h')).toMatch(/2026.*14:05/);
  });

  it('includes the year on a custom date pattern that omits it by default', () => {
    expect(formatDateTimeWithYear(at, 'mmm d', '24h')).toMatch(/2026/);
  });
});
