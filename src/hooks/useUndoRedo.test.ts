import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pushModalStackEntry, removeModalStackEntry, resetModalStackForTests } from '../components/common/Overlay/modalStack';
import { useUndoRedo } from './useUndoRedo';

describe('useUndoRedo', () => {
  it('starts with empty stacks', () => {
    const { result } = renderHook(() => useUndoRedo<number>());
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(false);
  });

  it('push makes canUndo true and clears redo', () => {
    const { result } = renderHook(() => useUndoRedo<number>());
    act(() => { result.current.push(1); });
    expect(result.current.canUndo).toBe(true);
    expect(result.current.canRedo).toBe(false);
  });

  it('discard removes the newest entry only when it is the given snapshot', () => {
    const { result } = renderHook(() => useUndoRedo<object>());
    const a = {};
    const b = {};
    act(() => { result.current.push(a); result.current.push(b); });
    let dropped = true;
    act(() => { dropped = result.current.discard(a); });
    expect(dropped).toBe(false);
    act(() => { dropped = result.current.discard(b); });
    expect(dropped).toBe(true);
    let restored: object | null = null;
    act(() => { restored = result.current.undo({}); });
    expect(restored).toBe(a);
  });

  it('discard in the same tick as an undo, a redo or a reset sees the stack they left', () => {
    const { result } = renderHook(() => useUndoRedo<object>());
    const a = {};
    act(() => { result.current.push(a); });
    let dropped = true;
    act(() => { result.current.undo({}); dropped = result.current.discard(a); });
    expect(dropped).toBe(false);
    act(() => { result.current.redo({}); dropped = result.current.discard(a); });
    expect(dropped).toBe(false);
    act(() => { result.current.push(a); result.current.reset(); dropped = result.current.discard(a); });
    expect(dropped).toBe(false);
  });

  it('undo returns the pushed snapshot and enables redo', () => {
    const { result } = renderHook(() => useUndoRedo<number>());
    act(() => { result.current.push(10); });
    let restored: number | null = null;
    act(() => { restored = result.current.undo(99); });
    expect(restored).toBe(10);
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(true);
  });

  it('redo returns the undone state and enables undo again', () => {
    const { result } = renderHook(() => useUndoRedo<number>());
    act(() => { result.current.push(10); });
    act(() => { result.current.undo(99); });
    let restored: number | null = null;
    act(() => { restored = result.current.redo(10); });
    expect(restored).toBe(99);
    expect(result.current.canRedo).toBe(false);
    expect(result.current.canUndo).toBe(true);
  });

  it('push clears the redo stack', () => {
    const { result } = renderHook(() => useUndoRedo<number>());
    act(() => { result.current.push(1); });
    act(() => { result.current.undo(2); });
    expect(result.current.canRedo).toBe(true);
    act(() => { result.current.push(3); });
    expect(result.current.canRedo).toBe(false);
  });

  it('caps the undo stack at maxDepth', () => {
    const { result } = renderHook(() => useUndoRedo<number>({ maxDepth: 3 }));
    act(() => {
      result.current.push(1);
      result.current.push(2);
      result.current.push(3);
      result.current.push(4);
    });
    // Stack should hold at most 3 entries; oldest (1) is dropped
    let v1: number | null = null;
    act(() => { v1 = result.current.undo(99); });
    let v2: number | null = null;
    act(() => { v2 = result.current.undo(99); });
    let v3: number | null = null;
    act(() => { v3 = result.current.undo(99); });
    expect(result.current.canUndo).toBe(false);
    expect([v1, v2, v3]).toEqual([4, 3, 2]);
  });

  it('reset clears both stacks', () => {
    const { result } = renderHook(() => useUndoRedo<number>());
    act(() => { result.current.push(1); result.current.push(2); });
    act(() => { result.current.undo(99); });
    expect(result.current.canUndo).toBe(true);
    expect(result.current.canRedo).toBe(true);
    act(() => { result.current.reset(); });
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(false);
  });

  it('undo on empty stack returns null', () => {
    const { result } = renderHook(() => useUndoRedo<number>());
    let v: number | null = null;
    act(() => { v = result.current.undo(5); });
    expect(v).toBeNull();
  });

  it('redo on empty stack returns null', () => {
    const { result } = renderHook(() => useUndoRedo<number>());
    let v: number | null = null;
    act(() => { v = result.current.redo(5); });
    expect(v).toBeNull();
  });

  it('external store: second mount reads history from first mount', () => {
    let stored: { undo: number[]; redo: number[] } | null = null;
    const store = {
      read: () => stored,
      write: (s: { undo: number[]; redo: number[] }) => { stored = s; },
    };

    const { result: r1 } = renderHook(() => useUndoRedo<number>({ store }));
    act(() => { r1.current.push(10); r1.current.push(20); });

    // Simulate remount: second hook instance reads the store populated by r1.
    const { result: r2 } = renderHook(() => useUndoRedo<number>({ store }));
    expect(r2.current.canUndo).toBe(true);
    let restored: number | null = null;
    act(() => { restored = r2.current.undo(99); });
    expect(restored).toBe(20);
  });

  it('without store the hook still works', () => {
    const { result } = renderHook(() => useUndoRedo<number>());
    act(() => { result.current.push(5); });
    expect(result.current.canUndo).toBe(true);
    let v: number | null = null;
    act(() => { v = result.current.undo(0); });
    expect(v).toBe(5);
  });

  // metaKey+ctrlKey both set so the shortcut fires on either platform branch.
  it('Cmd/Ctrl+Z is inert while disabled (e.g. a modal with its own undo is open)', () => {
    let undos = 0;
    renderHook(() => useUndoRedo<number>({ enabled: false, onUndo: () => { undos++; } }));
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyZ', metaKey: true, ctrlKey: true }));
    });
    expect(undos).toBe(0);
  });

  it('Cmd/Ctrl+Z fires undo, Shift+ fires redo, while enabled', () => {
    let undos = 0;
    let redos = 0;
    renderHook(() => useUndoRedo<number>({ enabled: true, onUndo: () => { undos++; }, onRedo: () => { redos++; } }));
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyZ', metaKey: true, ctrlKey: true }));
    });
    expect(undos).toBe(1);
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyZ', metaKey: true, ctrlKey: true, shiftKey: true }));
    });
    expect(redos).toBe(1);
  });

  describe('gesture coalescing', () => {
    it('records one entry for a multi-step drag and undo restores the pre-drag value', () => {
      const { result } = renderHook(() => useUndoRedo<number>());
      // Multi-step drag: the caller snapshots the current value before each step.
      act(() => { result.current.pushGesture(1); });
      act(() => { result.current.pushGesture(2); });
      act(() => { result.current.pushGesture(3); });
      act(() => { result.current.endGesture(); });
      let restored: number | null = null;
      act(() => { restored = result.current.undo(4); });
      expect(restored).toBe(1);
      expect(result.current.canUndo).toBe(false);
    });

    it('records a new entry per gesture after endGesture', () => {
      const { result } = renderHook(() => useUndoRedo<number>());
      act(() => { result.current.pushGesture(1); });
      act(() => { result.current.pushGesture(2); });
      act(() => { result.current.endGesture(); });
      act(() => { result.current.pushGesture(5); });
      act(() => { result.current.pushGesture(6); });
      act(() => { result.current.endGesture(); });
      let first: number | null = null;
      let second: number | null = null;
      act(() => { first = result.current.undo(9); });
      act(() => { second = result.current.undo(5); });
      expect(first).toBe(5);
      expect(second).toBe(1);
      expect(result.current.canUndo).toBe(false);
    });

    it('a plain push closes an open gesture', () => {
      const { result } = renderHook(() => useUndoRedo<number>());
      act(() => { result.current.pushGesture(1); });
      act(() => { result.current.push(2); });
      act(() => { result.current.pushGesture(3); });
      let restored: number | null = null;
      act(() => { restored = result.current.undo(4); });
      expect(restored).toBe(3);
      act(() => { restored = result.current.undo(3); });
      expect(restored).toBe(2);
      act(() => { restored = result.current.undo(2); });
      expect(restored).toBe(1);
    });
  });
});

describe('history shortcut', () => {
  const press = (target: EventTarget, shift = false) => {
    const e = new KeyboardEvent('keydown', { code: 'KeyZ', ctrlKey: true, metaKey: true, shiftKey: shift, bubbles: true, cancelable: true });
    target.dispatchEvent(e);
    return e;
  };
  afterEach(() => { resetModalStackForTests(); document.body.innerHTML = ''; });

  const setup = (scopeRef?: { current: HTMLElement | null }) => {
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    renderHook(() => useUndoRedo<number>({ onUndo, onRedo, scopeRef }));
    return { onUndo, onRedo };
  };

  it('fires undo and redo from the window', () => {
    const { onUndo, onRedo } = setup();
    press(document.body);
    press(document.body, true);
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onRedo).toHaveBeenCalledTimes(1);
  });

  it('fires from range and checkbox inputs but not text inputs or textareas', () => {
    const { onUndo } = setup();
    const range = document.createElement('input'); range.type = 'range';
    const check = document.createElement('input'); check.type = 'checkbox';
    const text = document.createElement('input'); text.type = 'text';
    const area = document.createElement('textarea');
    document.body.append(range, check, text, area);
    press(range); press(check);
    expect(onUndo).toHaveBeenCalledTimes(2);
    press(text); press(area);
    expect(onUndo).toHaveBeenCalledTimes(2);
  });

  it('a page-level history is muted while any modal is open', () => {
    const { onUndo } = setup();
    const modal = document.createElement('div');
    document.body.append(modal);
    pushModalStackEntry({ id: 'm', containerRef: { current: modal }, trapFocus: false, onEscape: () => false, onEnter: () => false });
    press(document.body);
    expect(onUndo).not.toHaveBeenCalled();
    removeModalStackEntry('m');
    press(document.body);
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it('a scoped history stays live only while its own modal is on top', () => {
    const own = document.createElement('div');
    const other = document.createElement('div');
    document.body.append(own, other);
    const { onUndo } = setup({ current: own });
    pushModalStackEntry({ id: 'own', containerRef: { current: own }, trapFocus: false, onEscape: () => false, onEnter: () => false });
    press(document.body);
    expect(onUndo).toHaveBeenCalledTimes(1);
    pushModalStackEntry({ id: 'other', containerRef: { current: other }, trapFocus: false, onEscape: () => false, onEnter: () => false });
    press(document.body);
    expect(onUndo).toHaveBeenCalledTimes(1);
  });
});

describe('idle gesture close and busy guard', () => {
  it('closes a gesture after the idle window so the next burst records again', () => {
    vi.useFakeTimers();
    try {
      const { result } = renderHook(() => useUndoRedo<number>());
      act(() => { result.current.pushGesture(1, 600); });
      act(() => { vi.advanceTimersByTime(300); result.current.pushGesture(2, 600); });
      act(() => { vi.advanceTimersByTime(300); result.current.pushGesture(3, 600); });
      act(() => { vi.advanceTimersByTime(700); });
      act(() => { result.current.pushGesture(4, 600); });
      let restored: number | null = null;
      act(() => { restored = result.current.undo(5); });
      expect(restored).toBe(4);
      act(() => { restored = result.current.undo(4); });
      expect(restored).toBe(1);
      act(() => { restored = result.current.undo(1); });
      expect(restored).toBeNull();
    } finally { vi.useRealTimers(); }
  });

  it('runExclusive drops a second request while the first restore runs', async () => {
    const { result } = renderHook(() => useUndoRedo<number>());
    let release: () => void = () => {};
    const gate = new Promise<void>(r => { release = r; });
    const second = vi.fn();
    let first!: Promise<boolean>;
    act(() => { first = result.current.runExclusive(() => gate); });
    expect(result.current.busy).toBe(true);
    let ran = true;
    await act(async () => { ran = await result.current.runExclusive(second); });
    expect(ran).toBe(false);
    expect(second).not.toHaveBeenCalled();
    await act(async () => { release(); await first; });
    expect(result.current.busy).toBe(false);
  });
});

describe('enforced busy guard, gesture kinds and keys, lazy snapshots', () => {
  it('undo, redo and pushes are ignored while a restore runs, but the restore itself can step', async () => {
    const { result } = renderHook(() => useUndoRedo<number>());
    act(() => { result.current.push(1); result.current.push(2); });
    let release: () => void = () => {};
    const gate = new Promise<void>(r => { release = r; });
    let inside: number | null = null;
    let run!: Promise<boolean>;
    act(() => { run = result.current.runExclusive(async h => { inside = h.undo(3); await gate; }); });
    expect(inside).toBe(2);
    let outside: number | null = 0;
    act(() => { outside = result.current.undo(9); });
    expect(outside).toBeNull();
    act(() => { result.current.push(7); result.current.pushGesture(8); });
    await act(async () => { release(); await run; });
    let restored: number | null = null;
    act(() => { restored = result.current.undo(0); });
    expect(restored).toBe(1);
    act(() => { restored = result.current.undo(0); });
    expect(restored).toBeNull();
  });

  it('an idle gesture and an edge gesture do not merge', () => {
    const { result } = renderHook(() => useUndoRedo<number>());
    act(() => { result.current.pushGesture(1, 600); });
    act(() => { result.current.pushGesture(2); });
    let restored: number | null = null;
    act(() => { restored = result.current.undo(3); });
    expect(restored).toBe(2);
    act(() => { restored = result.current.undo(2); });
    expect(restored).toBe(1);
  });

  it('a different gesture key starts a new entry; the same key stays one', () => {
    const { result } = renderHook(() => useUndoRedo<number>());
    act(() => { result.current.pushGesture(1, { key: 'a' }); result.current.pushGesture(2, { key: 'a' }); });
    act(() => { result.current.pushGesture(3, { key: 'b' }); });
    let restored: number | null = null;
    act(() => { restored = result.current.undo(9); });
    expect(restored).toBe(3);
    act(() => { restored = result.current.undo(9); });
    expect(restored).toBe(1);
    act(() => { restored = result.current.undo(9); });
    expect(restored).toBeNull();
  });

  it('builds a lazy snapshot only when the entry is recorded', () => {
    const { result } = renderHook(() => useUndoRedo<number>());
    const build = vi.fn(() => 5);
    act(() => { result.current.pushGesture(build); result.current.pushGesture(build); result.current.pushGesture(build); });
    expect(build).toHaveBeenCalledTimes(1);
    act(() => { result.current.endGesture(); result.current.pushGesture(build); });
    expect(build).toHaveBeenCalledTimes(2);
  });

  it('a modal tagged with the history scope keeps the shortcut live', () => {
    const onUndo = vi.fn();
    renderHook(() => useUndoRedo<number>({ onUndo, scopeTag: 'drawer' }));
    const el = document.createElement('div');
    pushModalStackEntry({ id: 'd', containerRef: { current: el }, trapFocus: false, historyScope: 'drawer', onEscape: () => false, onEnter: () => false });
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyZ', ctrlKey: true, metaKey: true, cancelable: true }));
    expect(onUndo).toHaveBeenCalledTimes(1);
    removeModalStackEntry('d');
    pushModalStackEntry({ id: 'x', containerRef: { current: el }, trapFocus: false, historyScope: 'other', onEscape: () => false, onEnter: () => false });
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyZ', ctrlKey: true, metaKey: true, cancelable: true }));
    expect(onUndo).toHaveBeenCalledTimes(1);
    resetModalStackForTests();
  });
});

describe('closeGesturesOnRelease', () => {
  const settle = () => act(async () => { await new Promise(r => setTimeout(r, 20)); });
  const undoAll = (result: { current: ReturnType<typeof useUndoRedo<number>> }) => {
    const out: (number | null)[] = [];
    for (let i = 0; i < 3; i++) act(() => { out.push(result.current.undo(9)); });
    return out;
  };

  it('ends the gesture when the pointer is let go anywhere, so the next edit records', async () => {
    const { result } = renderHook(() => useUndoRedo<number>({ closeGesturesOnRelease: true }));
    act(() => { result.current.pushGesture(1, { key: 'a' }); });
    act(() => { window.dispatchEvent(new Event('pointerdown')); window.dispatchEvent(new Event('pointerup')); });
    await settle();
    act(() => { result.current.pushGesture(2, { key: 'a' }); });
    expect(undoAll(result)).toEqual([2, 1, null]);
  });

  it('ignores a key-up while a pointer is down, but not after it is released', async () => {
    const { result } = renderHook(() => useUndoRedo<number>({ closeGesturesOnRelease: true }));
    act(() => { result.current.pushGesture(1, { key: 'a' }); });
    act(() => { window.dispatchEvent(new Event('pointerdown')); window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift' })); });
    await settle();
    act(() => { result.current.pushGesture(2, { key: 'a' }); });
    expect(undoAll(result)).toEqual([1, null, null]);
    act(() => { window.dispatchEvent(new Event('pointerup')); });
    await settle();
  });

  it('does nothing without the option', async () => {
    const { result } = renderHook(() => useUndoRedo<number>());
    act(() => { result.current.pushGesture(1, { key: 'a' }); });
    act(() => { window.dispatchEvent(new Event('pointerup')); });
    await settle();
    act(() => { result.current.pushGesture(2, { key: 'a' }); });
    expect(undoAll(result)).toEqual([1, null, null]);
  });

  it.each([
    ['pointercancel', () => window.dispatchEvent(new Event('pointercancel'))],
    ['lostpointercapture', () => window.dispatchEvent(new Event('lostpointercapture'))],
    ['the page being hidden', () => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    }],
  ])('a pointer-up that never arrives does not leave key-ups ignored: %s', async (_name, lose) => {
    const { result } = renderHook(() => useUndoRedo<number>({ closeGesturesOnRelease: true }));
    act(() => { window.dispatchEvent(new Event('pointerdown')); });
    act(() => { lose(); });
    await settle();
    act(() => { result.current.pushGesture(1, { key: 'a' }); });
    act(() => { window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowRight' })); });
    await settle();
    act(() => { result.current.pushGesture(2, { key: 'a' }); });
    expect(undoAll(result)).toEqual([2, 1, null]);
  });
});
