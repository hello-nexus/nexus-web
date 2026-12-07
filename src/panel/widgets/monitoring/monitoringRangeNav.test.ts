import { describe, expect, it, vi } from 'vitest';
import { monitoringHistoryCovers, onOpenMonitoringRange, requestOpenMonitoringRange, takeMonitoringRange } from './monitoringRangeNav';

describe('monitoringRangeNav', () => {
  it('pads a short span by 30 s and a long one by 5% each side, and hands it out once', () => {
    const handler = vi.fn();
    const off = onOpenMonitoringRange(handler);
    requestOpenMonitoringRange(0, 60_000);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(takeMonitoringRange()).toEqual({ from: -30_000, to: 90_000 });
    expect(takeMonitoringRange()).toBeNull();

    requestOpenMonitoringRange(0, 3_600_000);
    expect(takeMonitoringRange()).toEqual({ from: -180_000, to: 3_780_000 });
    off();
  });

  it('covers spans that ended within the history retention', () => {
    const now = 10 * 86_400_000;
    expect(monitoringHistoryCovers(now - 6 * 86_400_000, now)).toBe(true);
    expect(monitoringHistoryCovers(now - 8 * 86_400_000, now)).toBe(false);
  });
});
