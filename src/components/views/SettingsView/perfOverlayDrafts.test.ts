import { describe, expect, it, vi } from 'vitest';
import { applyDrafts, PerfOverlayDrafts } from './perfOverlayDrafts';
import { stateOf } from './perfOverlayFixtures';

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

describe('applyDrafts', () => {
  it('lays numbers, colors and an item color over the state without touching the original', () => {
    const state = stateOf();
    const drafts = { scalePercent: 150, valueColor: '#112233', 'item:gpu.load': '#445566' };
    const out = applyDrafts(state, drafts);
    expect(out.scalePercent).toBe(150);
    expect(out.valueColor).toBe('#112233');
    expect(out.items.find(i => i.id === 'gpu.load')!.color).toBe('#445566');
    expect(state.valueColor).not.toBe('#112233');
    expect(state.items.find(i => i.id === 'gpu.load')!.color).toBeNull();
  });

  it('returns the same state when there is nothing to apply and ignores an unknown item', () => {
    const state = stateOf();
    expect(applyDrafts(state, {})).toBe(state);
    expect(applyDrafts(state, { 'item:nope': '#000000' }).items).toEqual(state.items);
  });
});
