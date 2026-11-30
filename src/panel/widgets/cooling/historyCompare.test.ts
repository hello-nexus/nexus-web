import { describe, expect, it } from 'vitest';
import { restoreSlots, sameGroups } from './historyCompare';

describe('sameGroups', () => {
  it('reads the service echo as the stored list: nulls dropped, keys reordered', () => {
    const stored = [{ id: 'g1', name: 'Top', members: ['a', 'b'], after: null, parent: null }];
    const echo = [{ members: ['a', 'b'], name: 'Top', id: 'g1' }];
    expect(sameGroups(stored, echo)).toBe(true);
  });
  it('keeps a pin to the top distinct from never placed, and member order meaningful', () => {
    expect(sameGroups([{ id: 'g', name: 'n', members: [], after: '' }], [{ id: 'g', name: 'n', members: [] }])).toBe(false);
    expect(sameGroups([{ id: 'g', name: 'n', members: ['a', 'b'] }], [{ id: 'g', name: 'n', members: ['b', 'a'] }])).toBe(false);
  });
});

describe('restoreSlots', () => {
  const want = { directions: { a: 'exhaust' as const }, bindings: [{ channelId: 'fan-1', slotKeys: ['a', 'b'] }] };
  const current = { directions: { a: 'intake' as const, c: 'exhaust' as const }, bindings: [{ channelId: 'fan-2', slotKeys: ['a', 'c'] }, { channelId: 'fan-1', slotKeys: ['d'] }] };

  it('restores the touched slot and leaves the others', () => {
    const next = restoreSlots(current, want, ['a']);
    expect(next.directions).toEqual({ a: 'exhaust', c: 'exhaust' });
    expect(next.bindings).toEqual([{ channelId: 'fan-2', slotKeys: ['c'] }, { channelId: 'fan-1', slotKeys: ['d', 'a'] }]);
  });
  it('drops an override the entry did not have, and a binding it emptied', () => {
    const next = restoreSlots({ directions: { a: 'intake' }, bindings: [{ channelId: 'fan-2', slotKeys: ['a'] }] }, { directions: {}, bindings: [] }, ['a']);
    expect(next).toEqual({ directions: {}, bindings: [] });
  });
});
