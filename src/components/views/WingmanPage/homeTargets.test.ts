import { describe, expect, it } from 'vitest';
import { homeOpenArgs } from './homeTargets';
import { resolveWingmanOpen } from './wingmanDestinations';

describe('homeOpenArgs', () => {
  it('maps the app peak card to Monitoring on the cpu tab, the week and the app', () => {
    expect(homeOpenArgs({ place: 'monitoring', with: { sub: 'cpu', range: '7d', app: 'Unity' } })).toEqual({ id: 'monitoring', params: { metric: 'cpu', range: '7d', app: 'Unity' } });
  });

  it('maps the heat cards to Diagnostics thermals, and stability and drive to their sections', () => {
    expect(homeOpenArgs({ place: 'diagnostics', with: { sub: 'cooling', range: '7d', app: 'Unity' } })).toEqual({ id: 'diagnostics', params: { section: 'thermals' } });
    expect(homeOpenArgs({ place: 'diagnostics', with: { sub: 'system', range: '30d' } }).params).toEqual({ section: 'system' });
    expect(homeOpenArgs({ place: 'diagnostics', with: { sub: 'storage' } }).params).toEqual({ section: 'storage' });
  });

  it('maps the game cards to the game key, the busiest hour to Screen Time week, and the guard to plain Cooling', () => {
    expect(homeOpenArgs({ place: 'frames', with: { range: '7d', game: 'steam:730' } })).toEqual({ id: 'frames', params: { game: 'steam:730' } });
    expect(homeOpenArgs({ place: 'screentime', with: { sub: 'week', range: '7d' } })).toEqual({ id: 'screentime', params: { section: 'week' } });
    expect(homeOpenArgs({ place: 'cooling' })).toEqual({ id: 'cooling', params: {} });
  });

  it('resolves every mapped target to a route', () => {
    expect(resolveWingmanOpen('screentime', { section: 'week' })).toEqual({ view: 'screentime', subtab: 'week' });
    expect(resolveWingmanOpen('frames', homeOpenArgs({ place: 'frames', with: { game: 'steam:730' } }).params)?.subtab).toBe('steam:730');
  });

  it('resolves the handled-tile places to routes', () => {
    for (const place of ['lighting', 'devices', 'profiles'] as const) {
      const { id, params } = homeOpenArgs({ place });
      expect(resolveWingmanOpen(id, params)?.view).toBe(place);
    }
    const settings = homeOpenArgs({ place: 'settings', with: { section: 'general' } });
    expect(resolveWingmanOpen(settings.id, settings.params)).toMatchObject({ view: 'settings', subtab: 'general' });
    const alerts = homeOpenArgs({ place: 'diagnostics', with: { sub: 'summary' } });
    expect(resolveWingmanOpen(alerts.id, alerts.params)).toMatchObject({ view: 'diagnostics', subtab: 'summary' });
  });
});
