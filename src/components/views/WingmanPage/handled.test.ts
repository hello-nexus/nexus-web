import { describe, expect, it } from 'vitest';
import { buildHandledFeed, guardPeakC, handledCount, handledInRange, type HandledEvent } from './handled';
import { makeHomeFormat } from './homeInsights';

const fmt = makeHomeFormat('en-US', 'c', 'system');
const DAY = 86_400_000;
const NOW = 1_800_000_000_000;
const total = (events: HandledEvent[], days: number) => handledCount(handledInRange(events, NOW, days));
let nextId = 1;
const ev = (kind: string, ageMs: number, detail: string | null = null): HandledEvent => ({ id: nextId++, t: NOW - ageMs, kind, detail });

describe('handledInRange', () => {
  it('counts auto kinds and thermalGuard, and nothing observed', () => {
    const events = [ev('auto.idle-dim', 1000), ev('thermalGuard', 2000), ev('app-open', 3000), ev('custom', 4000)];
    expect(total(events, 7)).toBe(2);
  });

  it('leaves a kind this client does not know out of the total, so the tally equals the feed', () => {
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

describe('daily check event', () => {
  it('reads the counts from its detail and links to the Scan tab', () => {
    const [item] = buildHandledFeed([ev('auto.scan-checked', 1, 'items=144;new=3;recommended=9')], fmt);
    expect(item.key).toMatch(/scanChecked$/);
    expect(buildHandledFeed([ev('auto.scan-checked', 1, 'items=1234;new=0')], fmt)[0].params.items).toBe('1,234');
    expect(item.params).toEqual({ items: '144', new: '3' });
    expect(item.count).toBe(144);
    expect(item.target).toBe('scan');
  });

  it('falls back to the plain sentence when the detail is missing or malformed', () => {
    for (const detail of [null, '', 'items=abc;new=1', 'new=2', 'items=1;new=']) {
      expect(buildHandledFeed([ev('auto.scan-checked', 1, detail)], fmt)[0].key).toMatch(/scanCheckedNone$/);
    }
  });

  it('is a feed line but not part of the handled tally', () => {
    expect(total([ev('auto.scan-checked', 1000, 'items=1;new=0'), ev('auto.idle-dim', 2000)], 7)).toBe(1);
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
