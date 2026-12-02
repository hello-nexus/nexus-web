import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PLACEMENT_TTL_MS, enqueuePlacement, pendingPlacements, resetPlacementQueueForTests, subscribePlacements, takeExpiredPlacements, takePlacement,
} from './wingmanPlacementQueue';

beforeEach(() => { resetPlacementQueueForTests(); });

describe('wingman placement queue', () => {
  it('keeps one entry per request id', () => {
    enqueuePlacement({ requestId: 'a', appId: 'local.wingman.cpu' });
    enqueuePlacement({ requestId: 'a', appId: 'local.wingman.cpu' });
    enqueuePlacement({ requestId: 'b', appId: 'local.wingman.gpu', size: '4x2' });
    expect(pendingPlacements().map(r => r.requestId)).toEqual(['a', 'b']);
  });

  it('hands a request to exactly one taker', () => {
    enqueuePlacement({ requestId: 'a', appId: 'local.wingman.cpu' });
    expect(takePlacement('a')).toBe(true);
    expect(takePlacement('a')).toBe(false);
    expect(pendingPlacements()).toEqual([]);
  });

  it('drops a request after its lifetime', () => {
    const now = 1_000_000;
    enqueuePlacement({ requestId: 'a', appId: 'local.wingman.cpu' }, now);
    expect(pendingPlacements(now + PLACEMENT_TTL_MS - 1)).toHaveLength(1);
    expect(pendingPlacements(now + PLACEMENT_TTL_MS)).toHaveLength(0);
    expect(takePlacement('a', now + PLACEMENT_TTL_MS)).toBe(false);
  });

  it('sees a request another window stored through shared storage', () => {
    window.localStorage.setItem('nexus.wingman.placeQueue', JSON.stringify([{ requestId: 'x', appId: 'local.wingman.cpu', at: Date.now() }]));
    expect(takePlacement('x')).toBe(true);
    expect(JSON.parse(window.localStorage.getItem('nexus.wingman.placeQueue') ?? '[]')).toEqual([]);
  });

  it('notifies subscribers on a change in this window', () => {
    const fn = vi.fn();
    const off = subscribePlacements(fn);
    enqueuePlacement({ requestId: 'a', appId: 'local.wingman.cpu' });
    expect(fn).toHaveBeenCalledTimes(1);
    off();
    enqueuePlacement({ requestId: 'b', appId: 'local.wingman.cpu' });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('refuses a request that another window already took', () => {
    enqueuePlacement({ requestId: 'a', appId: 'local.wingman.cpu' });
    takePlacement('a');
    enqueuePlacement({ requestId: 'a', appId: 'local.wingman.cpu' });
    expect(pendingPlacements()).toEqual([]);
  });

  it('returns and removes expired requests once', () => {
    const now = 1_000_000;
    enqueuePlacement({ requestId: 'old', appId: 'local.wingman.cpu' }, now);
    enqueuePlacement({ requestId: 'fresh', appId: 'local.wingman.gpu' }, now + PLACEMENT_TTL_MS - 1);
    expect(takeExpiredPlacements(now + PLACEMENT_TTL_MS).map(r => r.requestId)).toEqual(['old']);
    expect(takeExpiredPlacements(now + PLACEMENT_TTL_MS)).toEqual([]);
  });

  it('keeps an expired request for takeExpiredPlacements when another one is queued or taken', () => {
    const now = 1_000_000;
    enqueuePlacement({ requestId: 'old', appId: 'local.wingman.cpu' }, now);
    enqueuePlacement({ requestId: 'fresh', appId: 'local.wingman.gpu' }, now + PLACEMENT_TTL_MS + 1);
    expect(takePlacement('fresh', now + PLACEMENT_TTL_MS + 2)).toBe(true);
    expect(takeExpiredPlacements(now + PLACEMENT_TTL_MS + 2).map(r => r.requestId)).toEqual(['old']);
  });
});
