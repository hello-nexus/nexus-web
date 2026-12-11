import { describe, expect, it, vi } from 'vitest';
import { monitoringHistoryCovers, onMonitoringStaged, onOpenMonitoringRange, requestOpenMonitoringRange, stageMonitoringView, takeMonitoringApp, takeMonitoringRange } from './monitoringRangeNav';

describe('monitoringRangeNav', () => {
  it('pads a short span by 30 s and a long one by 5% each side, and hands it out once', () => {
    const handler = vi.fn();
    const off = onOpenMonitoringRange(handler);
    const now = 30 * 86_400_000;
    const start = now - 86_400_000;
    requestOpenMonitoringRange(start, start + 60_000, 7, now);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(takeMonitoringRange(now)).toEqual({ from: start - 30_000, to: start + 90_000, overlay: true });
    expect(takeMonitoringRange(now)).toBeNull();

    requestOpenMonitoringRange(start, start + 3_600_000, 7, now);
    expect(takeMonitoringRange(now)).toEqual({ from: start - 180_000, to: start + 3_780_000, overlay: true });
    off();
  });

  it('starts no earlier than the history keeps, and expires when no page takes it', () => {
    const now = 30 * 86_400_000;
    const start = now - 7 * 86_400_000 + 1_000;
    requestOpenMonitoringRange(start, start + 3_600_000, 7, now);
    expect(takeMonitoringRange(now)?.from).toBe(now - 7 * 86_400_000);

    requestOpenMonitoringRange(start, start + 60_000, 7, now);
    expect(takeMonitoringRange(now + 60_000)).toBeNull();
  });

  it('uses the retention it is given, and opens nothing for a span the history no longer holds', () => {
    const now = 400 * 86_400_000;
    const start = now - 20 * 86_400_000;
    requestOpenMonitoringRange(start, start + 3_600_000, 90, now);
    expect(takeMonitoringRange(now)?.from).toBe(start - 180_000);

    const handler = vi.fn();
    const off = onOpenMonitoringRange(handler);
    requestOpenMonitoringRange(start, start + 3_600_000, 7, now);
    expect(handler).not.toHaveBeenCalled();
    expect(takeMonitoringRange(now)).toBeNull();
    off();
  });

  it('covers spans that ended within the history retention', () => {
    const now = 400 * 86_400_000;
    expect(monitoringHistoryCovers(now - 6 * 86_400_000, 7, now)).toBe(true);
    expect(monitoringHistoryCovers(now - 8 * 86_400_000, 7, now)).toBe(false);
    expect(monitoringHistoryCovers(now - 89 * 86_400_000, 90, now)).toBe(true);
    expect(monitoringHistoryCovers(now - 91 * 86_400_000, 90, now)).toBe(false);
  });

  it('stages a window and an app without the FPS overlay, signals a mounted page, and hands each out once', () => {
    const handler = vi.fn();
    const off = onMonitoringStaged(handler);
    const now = 1_000_000;
    stageMonitoringView({ from: now - 7 * 86_400_000, to: now, app: 'Unity' }, now);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(takeMonitoringRange(now)).toEqual({ from: now - 7 * 86_400_000, to: now, overlay: false });
    expect(takeMonitoringApp(now)).toBe('Unity');
    expect(takeMonitoringRange(now)).toBeNull();
    expect(takeMonitoringApp(now)).toBeNull();
    off();
  });

  it('stages only the app when the window is missing or reversed, and forgets an app nobody took', () => {
    const now = 1_000_000;
    stageMonitoringView({ from: now, to: now - 1, app: 'Unity' }, now);
    expect(takeMonitoringRange(now)).toBeNull();
    stageMonitoringView({ app: 'Unity' }, now);
    expect(takeMonitoringApp(now + 60_000)).toBeNull();
  });
});
