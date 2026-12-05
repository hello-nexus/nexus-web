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
  /** A modal tagged with this `historyScope` (a drawer or sheet that edits for this history) keeps the shortcut live. */
  scopeTag?: string;
  /**
   * Where the listener sits. A nested editor inside a page with a history of its own uses 'document', which a key
   * reaches before 'window', so the page's listener can see that the key is already taken.
   */
  target?: 'window' | 'document';
}

/** Cmd/Ctrl+Z and Shift+Cmd/Ctrl+Z, gated by the open-modal stack. Handlers are read through refs. */
export function useHistoryShortcut(onUndo: () => void, onRedo: () => void, opts: HistoryShortcutOptions = {}): void {
  const onUndoRef = useRef(onUndo);
  onUndoRef.current = onUndo;
  const onRedoRef = useRef(onRedo);
  onRedoRef.current = onRedo;
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const targetKind = opts.target ?? 'window';

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const o = optsRef.current;
      if (o.enabled === false || e.defaultPrevented) return;
      const mod = isMac ? e.metaKey : e.ctrlKey;
      if (!mod || e.code !== 'KeyZ') return;
      const target = e.target as HTMLElement | null;
      if (target) {
        const textInput = target instanceof HTMLInputElement && !NON_TEXT_INPUTS.has(target.type);
        if (textInput || target.tagName === 'TEXTAREA' || target.isContentEditable) return;
      }
      if (!isActiveHistoryScope(o.scopeRef?.current, o.scopeTag)) return;
      e.preventDefault();
      if (e.shiftKey) onRedoRef.current();
      else onUndoRef.current();
    };
    const host: Window | Document = targetKind === 'document' ? document : window;
    host.addEventListener('keydown', handler as EventListener);
    return () => host.removeEventListener('keydown', handler as EventListener);
  }, [targetKind]);
}

export interface UndoRedoStore<T> {
  read: () => { undo: T[]; redo: T[] } | null;
  write: (stacks: { undo: T[]; redo: T[] }) => void;
  /** Calls `fn` after a write made outside this hook, so a mounted instance adopts it. Returns the unsubscribe. */
  subscribe?: (fn: () => void) => () => void;
}

export interface UseUndoRedoOptions<T = unknown> {
  maxDepth?: number;
  enabled?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  store?: UndoRedoStore<T>;
  /** Limits the shortcut to this editor; omit for a page-level history. */
  scopeRef?: RefObject<HTMLElement | null>;
  /** See `HistoryShortcutOptions.scopeTag`. */
  scopeTag?: string;
  /** See `HistoryShortcutOptions.target`. */
  shortcutTarget?: 'window' | 'document';
  /**
   * Ends the open gesture when the pointer or key that drove it is let go, wherever that is: a
   * control disabled or unmounted mid-drag cannot leave it open. Key-ups are ignored while a pointer
   * is down. The end is deferred so a control's own release handling still sees the gesture.
   */
  closeGesturesOnRelease?: boolean;
}

/** A snapshot, or a function building it: the function runs only when the entry is actually recorded. */
export type SnapshotSource<T> = T | (() => T);

export interface GestureOptions {
  /** Also closes the gesture after this long without another call. For key repeats with no release edge. */
  idleMs?: number;
  /** Names the control being edited. A call with a different key ends the open gesture and starts a new entry. */
  key?: string;
}

/** The state being left, or a function building it from the entry being restored (when what to capture depends on the entry). */
export type CurrentSource<T> = T | ((restored: T) => T);

export interface RestoreHandle<T> {
  undo: (current: CurrentSource<T>) => T | null;
  redo: (current: CurrentSource<T>) => T | null;
}

export interface UseUndoRedoResult<T> {
  push: (snapshot: SnapshotSource<T>) => void;
  /** Removes `snapshot` from the undo stack when it is still the newest entry (same object); false when it is not. */
  discard: (snapshot: T) => boolean;
  /** Like push, but only the first call of an open gesture records; later calls are dropped until endGesture. A number is `idleMs`. */
  pushGesture: (snapshot: SnapshotSource<T>, opts?: number | GestureOptions) => void;
  /** Closes the open gesture so the next pushGesture records again. */
  endGesture: () => void;
  /** No-op (null) while a restore runs. */
  undo: (current: CurrentSource<T>) => T | null;
  redo: (current: CurrentSource<T>) => T | null;
  canUndo: boolean;
  canRedo: boolean;
  reset: () => void;
  /** True while an async restore runs; undo, redo and pushes are ignored until it ends. */
  busy: boolean;
  /**
   * Runs an async restore as one guarded step: `fn` gets the undo/redo that work during it, and any
   * undo, redo or push made from elsewhere meanwhile is dropped. Resolves false when dropped.
   */
  runExclusive: (fn: (h: RestoreHandle<T>) => Promise<void> | void) => Promise<boolean>;
}

const resolve = <T,>(s: SnapshotSource<T>): T => (typeof s === 'function' ? (s as () => T)() : s);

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
  const hasSubscribe = !!opts.store?.subscribe;
  useEffect(() => {
    if (!hasSubscribe) return;
    const adopt = () => {
      const stored = storeRef.current?.read();
      if (stored && stored !== stacksRef.current) { stacksRef.current = stored; setStacks(stored); }
    };
    adopt();
    return storeRef.current?.subscribe?.(adopt);
  }, [hasSubscribe]);

  // The open gesture: its kind, and for a keyed one the control it belongs to.
  const gestureRef = useRef<{ kind: 'edge' | 'idle'; key?: string } | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearIdle = useCallback(() => {
    if (idleTimerRef.current !== null) { clearTimeout(idleTimerRef.current); idleTimerRef.current = null; }
  }, []);
  useEffect(() => clearIdle, [clearIdle]);
  const closeGesture = useCallback(() => { gestureRef.current = null; clearIdle(); }, [clearIdle]);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const record = useCallback((snapshot: T) => {
    // The ref moves with the push so a discard in the same tick still sees the entry.
    const undo = [...stacksRef.current.undo, snapshot];
    if (undo.length > maxDepth) undo.shift();
    const next = { undo, redo: [] };
    stacksRef.current = next;
    setStacks(next);
  }, [maxDepth]);

  const push = useCallback((snapshot: SnapshotSource<T>) => {
    if (busyRef.current) return;
    closeGesture();
    record(resolve(snapshot));
  }, [closeGesture, record]);

  const discard = useCallback((snapshot: T): boolean => {
    if (busyRef.current) return false;
    const s = stacksRef.current;
    if (s.undo[s.undo.length - 1] !== snapshot) return false;
    const next = { undo: s.undo.slice(0, -1), redo: s.redo };
    stacksRef.current = next;
    setStacks(next);
    return true;
  }, []);

  const pushGesture = useCallback((snapshot: SnapshotSource<T>, gestureOpts?: number | GestureOptions) => {
    if (busyRef.current) return;
    const o: GestureOptions = typeof gestureOpts === 'number' ? { idleMs: gestureOpts } : gestureOpts ?? {};
    const kind = o.idleMs !== undefined ? 'idle' : 'edge';
    const open = gestureRef.current;
    if (!open || open.kind !== kind || open.key !== o.key) {
      clearIdle();
      record(resolve(snapshot));
      gestureRef.current = { kind, key: o.key };
    }
    if (o.idleMs !== undefined) {
      clearIdle();
      idleTimerRef.current = setTimeout(() => { gestureRef.current = null; idleTimerRef.current = null; }, o.idleMs);
    }
  }, [clearIdle, record]);

  const endGesture = closeGesture;

  const step = useCallback((direction: 'undo' | 'redo', source: CurrentSource<T>): T | null => {
    closeGesture();
    const s = stacksRef.current;
    const from = direction === 'undo' ? s.undo : s.redo;
    if (from.length === 0) return null;
    const restored = from[from.length - 1];
    const current = typeof source === 'function' ? (source as (r: T) => T)(restored) : source;
    const next = direction === 'undo'
      ? { undo: s.undo.slice(0, -1), redo: [...s.redo, current] }
      : { undo: [...s.undo, current], redo: s.redo.slice(0, -1) };
    stacksRef.current = next;
    setStacks(next);
    return restored;
  }, [closeGesture]);

  const undo = useCallback((current: CurrentSource<T>) => (busyRef.current ? null : step('undo', current)), [step]);
  const redo = useCallback((current: CurrentSource<T>) => (busyRef.current ? null : step('redo', current)), [step]);

  const runExclusive = useCallback(async (fn: (h: RestoreHandle<T>) => Promise<void> | void) => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    try { await fn({ undo: c => step('undo', c), redo: c => step('redo', c) }); } finally { busyRef.current = false; setBusy(false); }
    return true;
  }, [step]);

  const reset = useCallback(() => {
    closeGesture();
    const empty = { undo: [], redo: [] };
    stacksRef.current = empty;
    setStacks(empty);
  }, [closeGesture]);

  const closeOnRelease = opts.closeGesturesOnRelease === true;
  useEffect(() => {
    if (!closeOnRelease) return undefined;
    let pointerDown = false;
    const later = () => { setTimeout(() => setTimeout(closeGesture, 0), 0); };
    const onDown = () => { pointerDown = true; };
    const onPointerEnd = () => { pointerDown = false; later(); };
    const onKeyUp = () => { if (!pointerDown) later(); };
    const onVisibility = () => { if (document.visibilityState === 'hidden') onPointerEnd(); };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointerup', onPointerEnd, true);
    window.addEventListener('pointercancel', onPointerEnd, true);
    window.addEventListener('lostpointercapture', onPointerEnd, true);
    window.addEventListener('blur', onPointerEnd);
    window.addEventListener('keyup', onKeyUp, true);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointerup', onPointerEnd, true);
      window.removeEventListener('pointercancel', onPointerEnd, true);
      window.removeEventListener('lostpointercapture', onPointerEnd, true);
      window.removeEventListener('blur', onPointerEnd);
      window.removeEventListener('keyup', onKeyUp, true);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [closeOnRelease, closeGesture]);

  useHistoryShortcut(() => onUndoRef.current?.(), () => onRedoRef.current?.(), { enabled, scopeRef: opts.scopeRef, scopeTag: opts.scopeTag, target: opts.shortcutTarget });

  return {
    push,
    discard,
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
