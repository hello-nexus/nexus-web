import { describe, expect, it, vi } from 'vitest';
import { PerfOverlayDrafts } from './perfOverlayDrafts';

describe('PerfOverlayDrafts', () => {
  it('replaces the snapshot on every change and notifies subscribers', () => {
    const store = new PerfOverlayDrafts();
    const listener = vi.fn();
    const off = store.subscribe(listener);
    const first = store.getSnapshot();
    store.set('offsetX', 40);
    expect(store.getSnapshot()).toEqual({ offsetX: 40 });
    expect(store.getSnapshot()).not.toBe(first);
    store.clear('offsetX');
    expect(store.getSnapshot()).toEqual({});
    expect(listener).toHaveBeenCalledTimes(2);
    off();
    store.set('offsetY', 1);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('stays quiet when there is nothing to clear', () => {
    const store = new PerfOverlayDrafts();
    const listener = vi.fn();
    store.subscribe(listener);
    store.clear('scalePercent');
    store.clearAll();
    expect(listener).not.toHaveBeenCalled();
    store.set('scalePercent', 120);
    store.set('plateOpacity', 30);
    store.clearAll();
    expect(store.getSnapshot()).toEqual({});
  });
});
