import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { isApplePlatform } from '../lib/platform';
import { isActiveHistoryScope } from '../components/common/Overlay/modalStack';

const isMac = isApplePlatform();

// Controls that take no typed text keep the history shortcut; text fields keep their own undo.
const NON_TEXT_INPUTS = new Set(['range', 'checkbox', 'radio', 'button']);

export interface HistoryShortcutOptions {
  enabled?: boolean;
  /** Element of the editor the history belongs to. Omit for a page-level history, which any open modal mutes. */
  scopeRef?: RefObject<HTMLElement | null>;
}

/** Cmd/Ctrl+Z and Shift+Cmd/Ctrl+Z, gated by the open-modal stack. Handlers are read through refs. */
export function useHistoryShortcut(onUndo: () => void, onRedo: () => void, opts: HistoryShortcutOptions = {}): void {
  const onUndoRef = useRef(onUndo);
  onUndoRef.current = onUndo;
  const onRedoRef = useRef(onRedo);
  onRedoRef.current = onRedo;
  const enabledRef = useRef(opts.enabled ?? true);
  enabledRef.current = opts.enabled ?? true;
  const scopeRefRef = useRef(opts.scopeRef);
  scopeRefRef.current = opts.scopeRef;

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!enabledRef.current) return;
      const mod = isMac ? e.metaKey : e.ctrlKey;
      if (!mod || e.code !== 'KeyZ') return;
      const target = e.target as HTMLElement | null;
      if (target) {
        const textInput = target instanceof HTMLInputElement && !NON_TEXT_INPUTS.has(target.type);
        if (textInput || target.tagName === 'TEXTAREA' || target.isContentEditable) return;
      }
      if (!isActiveHistoryScope(scopeRefRef.current?.current)) return;
      e.preventDefault();
      if (e.shiftKey) onRedoRef.current();
      else onUndoRef.current();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);
}

export interface UndoRedoStore<T> {
  read: () => { undo: T[]; redo: T[] } | null;
  write: (stacks: { undo: T[]; redo: T[] }) => void;
}

export interface UseUndoRedoOptions<T = unknown> {
  maxDepth?: number;
  enabled?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  store?: UndoRedoStore<T>;
  /** Limits the shortcut to this editor; omit for a page-level history. */
  scopeRef?: RefObject<HTMLElement | null>;
}

export interface UseUndoRedoResult<T> {
  push: (snapshot: T) => void;
  /** Like push, but only the first call of an open gesture records; later calls are dropped until endGesture.
   *  With `idleMs` the gesture also closes after that long without another call (key repeats). */
  pushGesture: (snapshot: T, idleMs?: number) => void;
  /** Closes the open gesture so the next pushGesture records again. */
  endGesture: () => void;
  undo: (current: T) => T | null;
  redo: (current: T) => T | null;
  canUndo: boolean;
  canRedo: boolean;
  reset: () => void;
  /** True while an async restore runs; undo/redo requests are dropped until it ends. */
  busy: boolean;
  /** Runs an async restore as one guarded step: undo/redo requests made meanwhile are dropped. Returns false when dropped. */
  runExclusive: (fn: () => Promise<void> | void) => Promise<boolean>;
}

export function useUndoRedo<T>(opts: UseUndoRedoOptions<T> = {}): UseUndoRedoResult<T> {
  const { maxDepth = 50, enabled = true, onUndo, onRedo } = opts;
  const [stacks, setStacks] = useState<{ undo: T[]; redo: T[] }>(() => opts.store?.read() ?? { undo: [], redo: [] });
  const stacksRef = useRef(stacks);
  stacksRef.current = stacks;
  const onUndoRef = useRef(onUndo);
  onUndoRef.current = onUndo;
  const onRedoRef = useRef(onRedo);
  onRedoRef.current = onRedo;
  const storeRef = useRef(opts.store);
  storeRef.current = opts.store;
  useEffect(() => { storeRef.current?.write(stacks); }, [stacks]);

  const gestureOpenRef = useRef(false);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearIdle = useCallback(() => {
    if (idleTimerRef.current !== null) { clearTimeout(idleTimerRef.current); idleTimerRef.current = null; }
  }, []);
  useEffect(() => clearIdle, [clearIdle]);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const push = useCallback((snapshot: T) => {
    gestureOpenRef.current = false;
    clearIdle();
    setStacks(prev => {
      const next = [...prev.undo, snapshot];
      if (next.length > maxDepth) next.shift();
      return { undo: next, redo: [] };
    });
  }, [maxDepth, clearIdle]);

  const pushGesture = useCallback((snapshot: T, idleMs?: number) => {
    if (!gestureOpenRef.current) {
      push(snapshot);
      gestureOpenRef.current = true;
    }
    if (idleMs !== undefined) {
      clearIdle();
      idleTimerRef.current = setTimeout(() => { gestureOpenRef.current = false; idleTimerRef.current = null; }, idleMs);
    }
  }, [push, clearIdle]);

  const endGesture = useCallback(() => { gestureOpenRef.current = false; clearIdle(); }, [clearIdle]);

  const runExclusive = useCallback(async (fn: () => Promise<void> | void) => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    try { await fn(); } finally { busyRef.current = false; setBusy(false); }
    return true;
  }, []);

  const undo = useCallback((current: T): T | null => {
    gestureOpenRef.current = false;
    clearIdle();
    const s = stacksRef.current;
    if (s.undo.length === 0) return null;
    const restored = s.undo[s.undo.length - 1];
    setStacks({ undo: s.undo.slice(0, -1), redo: [...s.redo, current] });
    return restored;
  }, [clearIdle]);

  const redo = useCallback((current: T): T | null => {
    gestureOpenRef.current = false;
    clearIdle();
    const s = stacksRef.current;
    if (s.redo.length === 0) return null;
    const restored = s.redo[s.redo.length - 1];
    setStacks({ undo: [...s.undo, current], redo: s.redo.slice(0, -1) });
    return restored;
  }, [clearIdle]);

  const reset = useCallback(() => {
    gestureOpenRef.current = false;
    clearIdle();
    setStacks({ undo: [], redo: [] });
  }, [clearIdle]);

  useHistoryShortcut(() => onUndoRef.current?.(), () => onRedoRef.current?.(), { enabled, scopeRef: opts.scopeRef });

  return {
    push,
    pushGesture,
    endGesture,
    undo,
    redo,
    canUndo: stacks.undo.length > 0,
    canRedo: stacks.redo.length > 0,
    reset,
    busy,
    runExclusive,
  };
}
