import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PanelLayout } from '../types';
import { pushModalStackEntry, removeModalStackEntry } from '../../components/common/Overlay/modalStack';
import { configEditKey, createHistoryStore, EDIT_REPEAT_IDLE_MS, keyedHistoryStore, layoutEditsDiffer, useEditHistory } from './editHistory';

const layout = (activePageId: string, widgetId = 'a', config: Record<string, number> = {}, extra: Partial<PanelLayout> = {}): PanelLayout => ({
  layoutSchemaVersion: 2,
  surface: 'desktop',
  pages: [{ id: 'p1', widgets: [{ id: widgetId, type: 'clock', size: '4x4', col: 0, row: 0, config }] }],
  activePageId,
  ...extra,
});

describe('layoutEditsDiffer', () => {
  it('ignores the active page, a playlist cursor and equal content', () => {
    expect(layoutEditsDiffer(layout('p1'), layout('p2'))).toBe(false);
    expect(layoutEditsDiffer(layout('p1'), layout('p1'))).toBe(false);
    const playlist = (cursor: number) => layout('p1', 'a', {}, { widgetPlaylist: { enabled: true, interval: 15, shuffle: false, types: ['clock'], order: ['clock'], cursor: { type: 'clock', at: cursor } } });
    expect(layoutEditsDiffer(playlist(1), playlist(2))).toBe(false);
  });
  it('sees a changed widget', () => {
    expect(layoutEditsDiffer(layout('p1', 'a'), layout('p1', 'b'))).toBe(true);
  });
});

describe('configEditKey', () => {
  it('names the one widget whose config alone changed', () => {
    expect(configEditKey(layout('p1', 'a', { v: 1 }), layout('p1', 'a', { v: 2 }))).toBe('config:a');
  });
  it('does not name a switch flipped back and forth, which is two edits', () => {
    const flag = (on: boolean) => layout('p1', 'a', { on } as never);
    expect(configEditKey(flag(false), flag(true))).toBeNull();
  });
  it('is null for any other edit', () => {
    expect(configEditKey(layout('p1', 'a'), layout('p1', 'b'))).toBeNull();
    const moved = layout('p1', 'a', { v: 1 });
    moved.pages[0].widgets[0] = { ...moved.pages[0].widgets[0], col: 4, config: { v: 2 } };
    expect(configEditKey(layout('p1', 'a', { v: 1 }), moved)).toBeNull();
    expect(configEditKey(layout('p1', 'a'), layout('p1', 'a'))).toBeNull();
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

interface Entry { a?: number; b?: number }

describe('useEditHistory', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  // Two slices of state; an entry holds only the slices its edit touched.
  function setup(enabled = true) {
    const state = { a: 0, b: 0 };
    const apply = vi.fn((entry: Entry) => { Object.assign(state, entry); });
    const hook = renderHook((props: { enabled: boolean }) => useEditHistory<Entry>({
      store: createHistoryStore<Entry>(),
      enabled: props.enabled,
      counterpart: entry => Object.fromEntries(Object.keys(entry).map(k => [k, state[k as 'a' | 'b']])) as Entry,
      apply,
    }), { initialProps: { enabled } });
    return { state, apply, hook };
  }

  it('makes every record its own entry, however close together', () => {
    const t = setup();
    act(() => { t.hook.result.current.record({ a: 0 }); t.state.a = 1; });
    act(() => { t.hook.result.current.record({ a: 1 }); t.state.a = 2; });
    act(() => t.hook.result.current.undo());
    expect(t.state.a).toBe(1);
    act(() => t.hook.result.current.undo());
    expect(t.state.a).toBe(0);
    expect(t.hook.result.current.canUndo).toBe(false);
  });

  it('folds a keyed repeat into one entry until it goes idle', () => {
    const t = setup();
    for (const v of [1, 2, 3]) act(() => { t.hook.result.current.record({ a: v - 1 }, 'config:x'); t.state.a = v; });
    act(() => { vi.advanceTimersByTime(EDIT_REPEAT_IDLE_MS + 1); });
    act(() => { t.hook.result.current.record({ a: 3 }, 'config:x'); t.state.a = 4; });
    act(() => t.hook.result.current.undo());
    expect(t.state.a).toBe(3);
    act(() => t.hook.result.current.undo());
    expect(t.state.a).toBe(0);
    expect(t.hook.result.current.canUndo).toBe(false);
  });

  it('does not fold a keyed edit into a different one', () => {
    const t = setup();
    act(() => { t.hook.result.current.record({ a: 0 }, 'config:x'); t.state.a = 1; });
    act(() => { t.hook.result.current.record({ a: 1 }, 'config:y'); t.state.a = 2; });
    act(() => t.hook.result.current.undo());
    expect(t.state.a).toBe(1);
  });

  it('writes back only the slice an entry holds, and redoes the same slice', () => {
    const t = setup();
    act(() => { t.hook.result.current.record({ a: 0 }); t.state.a = 1; });
    t.state.b = 9;
    act(() => t.hook.result.current.undo());
    expect(t.apply).toHaveBeenCalledWith({ a: 0 });
    expect(t.state).toEqual({ a: 0, b: 9 });
    t.state.b = 10;
    act(() => t.hook.result.current.redo());
    expect(t.apply).toHaveBeenLastCalledWith({ a: 1 });
    expect(t.state).toEqual({ a: 1, b: 10 });
  });

  it('reset empties both stacks', () => {
    const t = setup();
    act(() => { t.hook.result.current.record({ a: 0 }); t.state.a = 1; });
    act(() => t.hook.result.current.undo());
    act(() => t.hook.result.current.reset());
    expect(t.hook.result.current.canUndo).toBe(false);
    expect(t.hook.result.current.canRedo).toBe(false);
  });

  describe('the keyboard', () => {
    // Events start at the body, so a nested editor's listener on `document` sees them before this one on `window`.
    const press = (init: KeyboardEventInit, target: EventTarget = document.body, prevent = false) => {
      const e = new KeyboardEvent('keydown', { code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true, ...init });
      if (prevent) document.addEventListener('keydown', ev => ev.preventDefault(), { once: true });
      act(() => { target.dispatchEvent(e); });
    };

    it('undoes on Ctrl+Z, redoes on Ctrl+Shift+Z, and leaves text fields alone', () => {
      const t = setup();
      act(() => { t.hook.result.current.record({ a: 0 }); t.state.a = 1; });
      const field = document.createElement('input');
      document.body.appendChild(field);
      press({}, field);
      expect(t.state.a).toBe(1);
      press({});
      expect(t.state.a).toBe(0);
      press({ shiftKey: true });
      expect(t.state.a).toBe(1);
      field.remove();
    });

    const modal = (historyScope?: string) => pushModalStackEntry({ id: 'm', containerRef: { current: document.createElement('div') }, trapFocus: false, historyScope, onEscape: () => false, onEnter: () => false });
    afterEach(() => removeModalStackEntry('m'));

    it('is muted by an open modal, and live over the editor sheet it is tagged for', () => {
      const t = setup();
      act(() => { t.hook.result.current.record({ a: 0 }); t.state.a = 1; });
      modal();
      press({});
      expect(t.state.a).toBe(1);
      removeModalStackEntry('m');
      modal('panel-editor-sheet');
      press({});
      expect(t.state.a).toBe(0);
    });

    it('stays live with focus on a range, checkbox, radio or button, but not a text field', () => {
      const t = setup();
      const redoable = () => { act(() => { t.hook.result.current.record({ a: 0 }); t.state.a = 1; }); };
      for (const type of ['range', 'checkbox', 'radio', 'button']) {
        redoable();
        const input = document.createElement('input');
        input.type = type;
        document.body.appendChild(input);
        press({}, input);
        expect(t.state.a).toBe(0);
        input.remove();
      }
      redoable();
      const text = document.createElement('input');
      document.body.appendChild(text);
      press({}, text);
      expect(t.state.a).toBe(1);
      text.remove();
    });

    it('stays out when disabled, or when another listener already took the key', () => {
      const t = setup(false);
      act(() => { t.hook.result.current.record({ a: 0 }); t.state.a = 1; });
      press({});
      expect(t.state.a).toBe(1);
      t.hook.rerender({ enabled: true });
      press({}, document.body, true);
      expect(t.state.a).toBe(1);
      press({});
      expect(t.state.a).toBe(0);
    });
  });
});
