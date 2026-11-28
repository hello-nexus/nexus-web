import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PanelLayout } from '../types';
import { createHistoryStore, EDIT_COALESCE_MS, keyedHistoryStore, layoutEditsDiffer, useEditHistory } from './editHistory';

const layout = (activePageId: string, widgetId = 'a'): PanelLayout => ({
  layoutSchemaVersion: 2,
  surface: 'desktop',
  pages: [{ id: 'p1', widgets: [{ id: widgetId, type: 'clock', size: '4x4', col: 0, row: 0 }] }],
  activePageId,
});

describe('layoutEditsDiffer', () => {
  it('ignores the active page and equal content', () => {
    expect(layoutEditsDiffer(layout('p1'), layout('p2'))).toBe(false);
    expect(layoutEditsDiffer(layout('p1'), layout('p1'))).toBe(false);
  });
  it('sees a changed widget', () => {
    expect(layoutEditsDiffer(layout('p1', 'a'), layout('p1', 'b'))).toBe(true);
  });
});

describe('history stores', () => {
  it('keeps stacks per key', () => {
    const map = new Map<string, { undo: number[]; redo: number[] }>();
    keyedHistoryStore(map, 'x').write({ undo: [1], redo: [] });
    expect(keyedHistoryStore(map, 'x').read()).toEqual({ undo: [1], redo: [] });
    expect(keyedHistoryStore(map, 'y').read()).toBeNull();
    const single = createHistoryStore<number>();
    expect(single.read()).toBeNull();
    single.write({ undo: [2], redo: [] });
    expect(single.read()?.undo).toEqual([2]);
  });
});

describe('useEditHistory', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  function setup() {
    let state = 0;
    const apply = vi.fn((n: number) => { state = n; });
    const hook = renderHook(() => useEditHistory<number>({
      store: createHistoryStore<number>(),
      enabled: true,
      capture: () => state,
      apply,
    }));
    const edit = (to: number) => { act(() => { hook.result.current.record(state); }); state = to; };
    return { hook, edit, apply, get state() { return state; } };
  }

  it('records one entry for edits inside the coalescing window', () => {
    const t = setup();
    t.edit(1); t.edit(2); t.edit(3);
    act(() => { t.hook.result.current.undo(); });
    expect(t.apply).toHaveBeenCalledWith(0);
    expect(t.hook.result.current.canUndo).toBe(false);
  });

  it('starts a new entry once the window has passed', () => {
    const t = setup();
    t.edit(1);
    act(() => { vi.advanceTimersByTime(EDIT_COALESCE_MS + 1); });
    t.edit(2);
    act(() => { t.hook.result.current.undo(); });
    expect(t.apply).toHaveBeenLastCalledWith(1);
    expect(t.hook.result.current.canUndo).toBe(true);
  });

  it('redo restores the state undo left', () => {
    const t = setup();
    t.edit(1);
    act(() => { t.hook.result.current.undo(); });
    act(() => { t.hook.result.current.redo(); });
    expect(t.apply).toHaveBeenLastCalledWith(1);
  });
});
