import { useCallback, useEffect, useRef } from 'react';
import { useHistoryShortcut, useUndoRedo, type UndoRedoStore } from '../../hooks/useUndoRedo';
import { PANEL_EDITOR_SHEET_HISTORY_SCOPE } from '../editor/sheetHistoryScope';
import type { PanelLayout } from '../types';

/** A repeated edit of one thing (a slider saving its widget's config on every move) closes after this much quiet. */
export const EDIT_REPEAT_IDLE_MS = 300;

// Moving between pages and stepping a playlist are not edits of the layout.
function comparable(layout: PanelLayout): string {
  return JSON.stringify({
    ...layout,
    activePageId: undefined,
    widgetPlaylist: layout.widgetPlaylist ? { ...layout.widgetPlaylist, cursor: undefined } : undefined,
  });
}

export function layoutEditsDiffer(a: PanelLayout, b: PanelLayout): boolean {
  return a !== b && comparable(a) !== comparable(b);
}

/** The widget whose config is the only thing `b` changes from `a`, as an edit key; null for any other edit. */
export function configEditKey(a: PanelLayout, b: PanelLayout): string | null {
  if (a.pages.length !== b.pages.length) return null;
  if (JSON.stringify({ ...a, pages: undefined }) !== JSON.stringify({ ...b, pages: undefined })) return null;
  let changed: string | null = null;
  for (let p = 0; p < a.pages.length; p++) {
    const pa = a.pages[p];
    const pb = b.pages[p];
    if (pa.id !== pb.id || pa.widgets.length !== pb.widgets.length) return null;
    for (let w = 0; w < pa.widgets.length; w++) {
      const wa = pa.widgets[w];
      const wb = pb.widgets[w];
      if (JSON.stringify(wa) === JSON.stringify(wb)) continue;
      if (wa.id !== wb.id || JSON.stringify({ ...wa, config: undefined }) !== JSON.stringify({ ...wb, config: undefined }) || changed) return null;
      // A repeated save is a slider or typing; a switch flipped twice is two edits.
      const flags = Object.keys({ ...wa.config, ...wb.config }).every(k => typeof (wa.config ?? {})[k] === 'boolean' || typeof (wb.config ?? {})[k] === 'boolean' || JSON.stringify((wa.config ?? {})[k]) === JSON.stringify((wb.config ?? {})[k]));
      if (flags) return null;
      changed = `config:${wa.id}`;
    }
  }
  return changed;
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
  /** The state now, for the same parts of it the entry holds: what the opposite stack keeps so the step can be taken back. */
  counterpart: (entry: T) => T;
  /** Puts a stored entry back. Must not record. */
  apply: (entry: T) => void;
}

/**
 * useUndoRedo over entries that each hold only the parts of the state their edit touched. One `record` is one
 * entry; only a keyed repeat (same key, no idle gap) folds into the entry before it.
 */
export function useEditHistory<T extends object>({ store, enabled, counterpart, apply }: UseEditHistoryOptions<T>) {
  const counterpartRef = useRef(counterpart);
  counterpartRef.current = counterpart;
  const applyRef = useRef(apply);
  applyRef.current = apply;
  const apiRef = useRef<{ undo: (c: T) => T | null; redo: (c: T) => T | null } | null>(null);
  const lastKey = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const history = useUndoRedo<T>({ maxDepth: 50, enabled: false, store });
  apiRef.current = history;
  const { push, reset: resetStacks } = history;

  const closeRepeat = useCallback(() => {
    lastKey.current = null;
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
  }, []);

  const record = useCallback((before: T, key?: string) => {
    if (key && key === lastKey.current) {
      if (timer.current) clearTimeout(timer.current);
    } else {
      push(before);
    }
    if (!key) { closeRepeat(); return; }
    lastKey.current = key;
    timer.current = setTimeout(closeRepeat, EDIT_REPEAT_IDLE_MS);
  }, [push, closeRepeat]);

  const step = useCallback((direction: 'undo' | 'redo') => {
    closeRepeat();
    // The opposite stack holds this object by reference, so it is filled in once the entry is known.
    const current = {} as T;
    const entry = apiRef.current?.[direction](current);
    if (!entry) return;
    Object.assign(current, counterpartRef.current(entry));
    applyRef.current(entry);
  }, [closeRepeat]);
  const undo = useCallback(() => step('undo'), [step]);
  const redo = useCallback(() => step('redo'), [step]);
  const reset = useCallback(() => { closeRepeat(); resetStacks(); }, [closeRepeat, resetStacks]);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  // Page-level: any open modal mutes it, except a surface tagged for this history. A nested editor with a history of
  // its own (an open Deck) listens on `document` and takes the key first; the shortcut hook then sees it taken.
  useHistoryShortcut(undo, redo, { enabled, scopeTag: PANEL_EDITOR_SHEET_HISTORY_SCOPE });

  return { record, undo, redo, reset, canUndo: history.canUndo, canRedo: history.canRedo };
}
