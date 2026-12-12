import { afterEach, describe, expect, it, vi } from 'vitest';
import { monitoringWindow, performWingmanOpen, resolveWingmanOpen } from './wingmanDestinations';
import { takeMonitoringApp, takeMonitoringRange } from '../../../panel/widgets/monitoring/monitoringRangeNav';
import { takeCoolingFan } from '../../../lib/coolingFanIntent';

const NOW = Date.UTC(2026, 11, 11, 12, 0, 0);

afterEach(() => { takeMonitoringRange(); takeMonitoringApp(); takeCoolingFan(); });

describe('monitoringWindow', () => {
  it('reads a relative range back from now', () => {
    expect(monitoringWindow({ range: '7d' }, NOW)).toEqual({ from: NOW - 7 * 86_400_000, to: NOW });
    expect(monitoringWindow({ range: '90m' }, NOW)).toEqual({ from: NOW - 90 * 60_000, to: NOW });
  });

  it('reads an absolute window, defaulting its end to now, and refuses a reversed one', () => {
    expect(monitoringWindow({ from: '2026-12-01T00:00:00Z', to: '2026-12-02T00:00:00Z' }, NOW)).toEqual({ from: Date.UTC(2026, 11, 1), to: Date.UTC(2026, 11, 2) });
    expect(monitoringWindow({ from: '2026-12-01T00:00:00Z' }, NOW)?.to).toBe(NOW);
    expect(monitoringWindow({ from: '2026-12-03T00:00:00Z', to: '2026-12-02T00:00:00Z' }, NOW)).toBeNull();
    expect(monitoringWindow({ range: 'week' }, NOW)).toBeNull();
    expect(monitoringWindow(undefined, NOW)).toBeNull();
  });
});

describe('resolveWingmanOpen', () => {
  it('opens the Scan tab of the Wingman page', () => {
    expect(resolveWingmanOpen('wingman.scan', undefined, NOW)).toEqual({ view: 'wingman', subtab: 'scan' });
  });

  it('opens monitoring on the metric tab and stages the window and app', () => {
    const plan = resolveWingmanOpen('monitoring', { metric: 'cpu', range: '7d', app: 'Unity' }, NOW)!;
    expect(plan.view).toBe('monitoring');
    expect(plan.subtab).toBe('cpu');
    plan.stage!();
    expect(takeMonitoringRange(NOW)).toEqual({ from: NOW - 7 * 86_400_000, to: NOW, overlay: false });
    expect(takeMonitoringApp(NOW)).toBe('Unity');
  });

  it('opens a plain page when every param is unusable', () => {
    const plan = resolveWingmanOpen('monitoring', { metric: 'temps', range: 'x', app: '', junk: 'y' }, NOW)!;
    expect(plan).toEqual({ view: 'monitoring' });
  });

  it('maps diagnostics thermals to the cooling tab and drops an unknown section', () => {
    expect(resolveWingmanOpen('diagnostics', { section: 'thermals' })?.subtab).toBe('cooling');
    expect(resolveWingmanOpen('diagnostics', { section: 'nope' })?.subtab).toBeUndefined();
  });

  it('routes frames game, settings section and cooling fan', () => {
    expect(resolveWingmanOpen('frames', { game: 'steam:730' })?.subtab).toBe('steam:730');
    expect(resolveWingmanOpen('frames', { game: 'epic:ヴァルハラ' })?.subtab).toBe('epic:ヴァルハラ');
    for (const game of ['../../store/x', 'steam:1?a=b#c', 'steam:1/2', 'x', 'steam:a b']) expect(resolveWingmanOpen('frames', { game })).toEqual({ view: 'frames' });
    expect(resolveWingmanOpen('settings', { section: 'privacy' })).toEqual({ view: 'settings', subtab: 'privacy' });
    expect(resolveWingmanOpen('settings', { section: 'bogus' })).toEqual({ view: 'settings' });
    resolveWingmanOpen('cooling', { fan: 'fan-3' })!.stage!();
    expect(takeCoolingFan()).toBe('fan-3');
  });

  it('ignores params on a place that takes none and refuses an unknown place or inherited key', () => {
    expect(resolveWingmanOpen('profiles', { app: 'x' })).toEqual({ view: 'profiles' });
    expect(resolveWingmanOpen('nowhere', {})).toBeNull();
    expect(resolveWingmanOpen('toString', {})).toBeNull();
    expect(resolveWingmanOpen('monitoring', { app: 'a\u0007b' })).toEqual({ view: 'monitoring' });
  });
});

describe('performWingmanOpen', () => {
  it('stages before navigating and fires the studio signal', () => {
    const order: string[] = [];
    const host = { goView: vi.fn(() => order.push('go')) };
    const fire = vi.fn();
    expect(performWingmanOpen(host, 'cooling', { fan: 'f1' }, fire)).toBe(true);
    expect(takeCoolingFan()).toBe('f1');
    expect(performWingmanOpen(host, 'lighting.studio', undefined, fire)).toBe(true);
    expect(fire).toHaveBeenCalledWith('open-studio');
    expect(performWingmanOpen(host, 'nope', undefined, fire)).toBe(false);
  });
});
