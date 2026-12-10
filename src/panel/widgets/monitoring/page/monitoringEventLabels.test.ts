import { describe, expect, it } from 'vitest';
import type { MonitoringEventKind } from '../../../../api/monitoringEvents';
import { eventKindLabel, formatEventTime } from './monitoringEventLabels';

const t = (key: string) => key;

describe('eventKindLabel', () => {
  it('uses the kind own label', () => {
    expect(eventKindLabel(t, 'usb-attach')).toBe('monitoring.events.kind.usb-attach');
  });

  it('falls back to the generic label for a kind this build does not know', () => {
    expect(eventKindLabel(t, 'future-kind' as MonitoringEventKind)).toBe('monitoring.events.kind.custom');
  });
});

describe('formatEventTime', () => {
  const T = new Date('2026-07-08T14:32:10Z').getTime();

  it('carries seconds and follows the time format choice across repeated calls', () => {
    expect(formatEventTime(T, '24h')).toMatch(/\d{1,2}:\d{2}:\d{2}/);
    expect(formatEventTime(T, '24h')).not.toMatch(/[AP]M/i);
    expect(formatEventTime(T, '12h')).toMatch(/[AP]M/i);
    expect(formatEventTime(T, '24h')).toBe(formatEventTime(T, '24h'));
  });
});
