import { describe, expect, it } from 'vitest';
import { buildHandledFeed, buildHandledTiles, guardPeakC, handledInRange, handledTotal, type HandledEvent } from './handled';
const total = (events: HandledEvent[], days: number) => handledTotal(buildHandledTiles(handledInRange(events, NOW, days), fmt, NOW - days * DAY));
import { makeHomeFormat } from './homeInsights';

const fmt = makeHomeFormat('en-US', 'c', 'system');
const DAY = 86_400_000;
const NOW = 1_800_000_000_000;
let nextId = 1;
const ev = (kind: string, ageMs: number, detail: string | null = null): HandledEvent => ({ id: nextId++, t: NOW - ageMs, kind, detail });

describe('handledInRange', () => {
  it('counts auto kinds and thermalGuard, and nothing observed', () => {
    const events = [ev('auto.idle-dim', 1000), ev('thermalGuard', 2000), ev('app-open', 3000), ev('custom', 4000)];
    expect(total(events, 7)).toBe(2);
  });

  it('leaves a kind this client does not know out of the total, so the hero equals the tiles', () => {
    expect(total([ev('auto.idle-dim', 1000), ev('auto.something-new', 2000)], 7)).toBe(1);
  });

  it('switches between 7 and 30 days', () => {
    const events = [ev('auto.idle-dim', 2 * DAY), ev('auto.idle-dim', 10 * DAY), ev('auto.idle-dim', 29 * DAY), ev('auto.idle-dim', 31 * DAY)];
    expect(total(events, 7)).toBe(1);
    expect(total(events, 30)).toBe(3);
  });

  it('returns newest first', () => {
    const list = handledInRange([ev('auto.alert', 5000), ev('auto.alert', 1000)], NOW, 7);
    expect(list[0].t).toBeGreaterThan(list[1].t);
  });
});

describe('buildHandledTiles', () => {
  it('returns no tiles for no events', () => {
    expect(buildHandledTiles([], fmt)).toEqual([]);
  });

  it('groups lights-off with lighting-restored and sorts by count', () => {
    const events = [
      ev('auto.lighting-restored', 1000, 'resume'), ev('auto.lighting-restored', 2000, 'resume'), ev('auto.lights-off', 3000, 'sleep'),
      ev('auto.device-reconnected', 4000, 'LCD'),
    ];
    const tiles = buildHandledTiles(events, fmt);
    expect(tiles.map(t => [t.id, t.count])).toEqual([['lighting', 3], ['devices', 1]]);
    expect(tiles[0].target).toEqual({ place: 'lighting' });
  });

  it('merges every fan kind into one tile', () => {
    const tiles = buildHandledTiles([ev('auto.fan-retaken', 1), ev('auto.gpu-fan-handoff', 2, 'RTX'), ev('auto.fans-watchdog', 3), ev('auto.fan-curve-healed', 4, '2')], fmt);
    expect(tiles).toHaveLength(1);
    expect(tiles[0]).toMatchObject({ id: 'fans', count: 4, value: '4' });
  });

  it('names the app when one app was closed, and stays generic for several', () => {
    const one = buildHandledTiles([ev('auto.conflict-ended', 1, 'Armoury Crate'), ev('auto.conflict-ended', 2, 'Armoury Crate')], fmt)[0];
    expect(one.labelKey).toMatch(/conflicts\.named$/);
    expect(one.labelParams).toEqual({ app: 'Armoury Crate' });
    const many = buildHandledTiles([ev('auto.conflict-ended', 1, 'Armoury Crate'), ev('auto.conflict-ended', 2, 'iCUE')], fmt)[0];
    expect(many.labelKey).toMatch(/conflicts$/);
  });

  it('shortens a long app name for display and keeps the full name', () => {
    const long = `${'A'.repeat(40)} (Suite)`;
    const tile = buildHandledTiles([ev('auto.conflict-ended', 1, long)], fmt)[0];
    expect(tile.labelParams.app).toBe(`${'A'.repeat(23)}…`);
    expect(tile.fullParams.app).toBe(long);
  });

  it('counts guard trips without claiming a temperature', () => {
    const tile = buildHandledTiles([ev('thermalGuard', 1, '91'), ev('thermalGuard', 2, '96 C')], fmt)[0];
    expect(tile).toMatchObject({ id: 'guard', count: 2, labelParams: {}, plural: true });
    expect(tile.labelKey).toMatch(/guard$/);
  });

  it('counts a focus session once and adds up held seconds from the off events', () => {
    const tiles = buildHandledTiles([ev('auto.focus-on', 20_000, 'Doom'), ev('auto.focus-off', 10_000, '7200'), ev('auto.focus-on', 9_000_000, 'OBS'), ev('auto.focus-off', 8_000_000, '3600')], fmt, NOW - 7 * DAY);
    expect(tiles[0]).toMatchObject({ id: 'focus', count: 2, value: '3h 0m', plural: false });
    expect(tiles[0].labelKey).toMatch(/focus\.held$/);
    expect(handledTotal(tiles)).toBe(2);
  });

  it('counts a session that started before the window once and clips its held time to the window', () => {
    const from = NOW - DAY;
    const tiles = buildHandledTiles([ev('auto.focus-off', DAY - 2 * 3_600_000, '36000')], fmt, from);
    expect(tiles[0]).toMatchObject({ count: 1, value: '2h 0m' });
  });

  it('counts a session for an off with no on before it, even when its start is inside the window', () => {
    const tiles = buildHandledTiles([ev('auto.focus-off', 1000, '7200')], fmt, NOW - 7 * DAY);
    expect(tiles[0]).toMatchObject({ id: 'focus', count: 1, value: '2h 0m' });
  });

  it('counts an off event with zero held time as a session with nothing held', () => {
    const tiles = buildHandledTiles([ev('auto.focus-off', 1000, '0')], fmt, NOW - 7 * DAY);
    expect(tiles[0]).toMatchObject({ count: 1, value: '1', plural: true });
    expect(tiles[0].labelKey).toMatch(/focus\.on$/);
  });

  it('pairs each off with the on before it, so a finished session counts once', () => {
    const tiles = buildHandledTiles([ev('auto.focus-on', 5000, 'A'), ev('auto.focus-off', 4000, '600'), ev('auto.focus-off', 1000, '600')], fmt, NOW - 7 * DAY);
    expect(tiles[0].count).toBe(2);
  });

  it('counts focus sessions when no held time was recorded', () => {
    const tile = buildHandledTiles([ev('auto.focus-on', 1, 'OBS')], fmt)[0];
    expect(tile.labelKey).toMatch(/focus\.on$/);
    expect(tile).toMatchObject({ value: '1', count: 1, plural: true });
  });

  it('leaves an unknown future auto kind out of the tiles', () => {
    expect(buildHandledTiles([ev('auto.something-new', 1)], fmt)).toEqual([]);
  });
});

describe('buildHandledFeed', () => {
  it('lists the latest events newest first, capped', () => {
    const events = Array.from({ length: 12 }, (_, i) => ev('auto.idle-dim', (i + 1) * 1000));
    const feed = buildHandledFeed(events, fmt);
    expect(feed).toHaveLength(8);
    expect(feed[0].t).toBe(NOW - 1000);
  });

  it('picks the sentence variant from the detail', () => {
    const [a, b, c] = buildHandledFeed([ev('auto.lighting-restored', 3, 'unlock'), ev('auto.lights-off', 2, 'lock'), ev('auto.lights-off', 1, 'sleep')], fmt).reverse();
    expect(a.key).toMatch(/lightingRestored\.unlock$/);
    expect(b.key).toMatch(/lightsOff\.lock$/);
    expect(c.key).toMatch(/lightsOff\.sleep$/);
  });

  it('uses the none variant when the detail is empty', () => {
    const [item] = buildHandledFeed([ev('auto.device-reconnected', 1)], fmt);
    expect(item.key).toMatch(/deviceReconnectedNone$/);
    expect(item.params).toEqual({});
  });

  it('skips unknown kinds instead of showing them raw', () => {
    expect(buildHandledFeed([ev('auto.something-new', 1), ev('app-open', 2)], fmt)).toEqual([]);
  });

  it('targets the place behind each kind', () => {
    const items = buildHandledFeed([ev('auto.alert', 1, 'CPU'), ev('auto.conflict-ended', 2, 'iCUE'), ev('thermalGuard', 3, '95')], fmt);
    expect(items.map(i => i.target.place)).toEqual(['diagnostics', 'settings', 'cooling']);
    expect(items[2].key).toMatch(/guardPeak$/);
    expect(items[2].params).toEqual({ temp: '95\u00B0C' });
  });
});

describe('guardPeakC', () => {
  it('reads a temperature and rejects nonsense', () => {
    expect(guardPeakC('96.5 C')).toBe(96.5);
    expect(guardPeakC('')).toBeNull();
    expect(guardPeakC(null)).toBeNull();
    expect(guardPeakC('hot')).toBeNull();
  });
});
