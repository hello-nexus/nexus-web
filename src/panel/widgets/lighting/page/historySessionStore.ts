import type { UndoRedoStore } from '../../../../hooks/useUndoRedo';

const stores = new Set<{ clear: () => void }>();

/**
 * Module-scope store so a page's undo/redo history survives its unmount on
 * navigation. Session-only; not persisted to storage. Assumes one mounted page
 * per store - two concurrent instances would share and clobber the history.
 */
export function createHistorySessionStore<T>(): UndoRedoStore<T> {
  let stacks: { undo: T[]; redo: T[] } | null = null;
  stores.add({ clear: () => { stacks = null; } });
  return {
    read: () => stacks,
    write: s => { stacks = s; },
  };
}

/** Drops every kept history; for tests, which share this module's state. */
export function clearHistorySessionStoresForTests(): void {
  for (const s of stores) s.clear();
}
