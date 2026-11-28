import { useCallback, useEffect, useRef } from 'react';
import { useUndoRedo, type UndoRedoStore } from '../../hooks/useUndoRedo';
import type { PanelLayout } from '../types';

/** Writes this close together are one gesture (a slider drag saves many times), so they share one entry. */
export const EDIT_COALESCE_MS = 400;

/** Page navigation moves the active page without editing anything, so it is not an edit. */
export function layoutEditsDiffer(a: PanelLayout, b: PanelLayout): boolean {
  if (a === b) return false;
  return JSON.stringify({ ...a, activePageId: undefined }) !== JSON.stringify({ ...b, activePageId: undefined });
}

/** A module-scope store keeps one owner's stacks alive across the page unmounting on navigation. */
export function createHistoryStore<T>(): UndoRedoStore<T> {
  let stacks: { undo: T[]; redo: T[] } | null = null;
  return { read: () => stacks, write: s => { stacks = s; } };
}

/** One store per key (a panel device), created on first use. */
export function keyedHistoryStore<T>(map: Map<string, { undo: T[]; redo: T[] }>, key: string): UndoRedoStore<T> {
  return { read: () => map.get(key) ?? null, write: s => { map.set(key, s); } };
}

interface UseEditHistoryOptions<T> {
  store: UndoRedoStore<T>;
  enabled: boolean;
  /** The state as it is now, taken when an undo or redo swaps it for a stored one. */
  capture: () => T;
  /** Puts a stored state back. Must not record. */
  apply: (snapshot: T) => void;
}

/** useUndoRedo plus coalescing: `record(before)` pushes the pre-edit state once per burst of edits. */
export function useEditHistory<T>({ store, enabled, capture, apply }: UseEditHistoryOptions<T>) {
  const captureRef = useRef(capture);
  captureRef.current = capture;
  const applyRef = useRef(apply);
  applyRef.current = apply;
  const apiRef = useRef<{ undo: (c: T) => T | null; redo: (c: T) => T | null } | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const undoNow = useCallback(() => {
    const restored = apiRef.current?.undo(captureRef.current());
    if (restored !== null && restored !== undefined) applyRef.current(restored);
  }, []);
  const redoNow = useCallback(() => {
    const restored = apiRef.current?.redo(captureRef.current());
    if (restored !== null && restored !== undefined) applyRef.current(restored);
  }, []);

  const history = useUndoRedo<T>({ maxDepth: 50, enabled, onUndo: undoNow, onRedo: redoNow, store });
  apiRef.current = history;
  const { pushGesture, endGesture, reset } = history;

  const record = useCallback((before: T) => {
    pushGesture(before);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => { timerRef.current = null; endGesture(); }, EDIT_COALESCE_MS);
  }, [pushGesture, endGesture]);

  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current); }, []);

  return { record, undo: undoNow, redo: redoNow, reset, canUndo: history.canUndo, canRedo: history.canRedo };
}
