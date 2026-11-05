import { useCallback, useSyncExternalStore } from 'react';
import { DEV_TOOLS } from '../lib/devTools';

// Same key and JSON format as usePersistentState, but shared live between the page and the search panel.
const KEY = 'nexus.wingman.debug';
const listeners = new Set<() => void>();

function read(): boolean {
  try { return localStorage.getItem(KEY) === 'true'; } catch { return false; }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Wingman debug readouts: on only in DEV_TOOLS builds and only while the per-viewer toggle is on. */
export function useWingmanDebug(): { debug: boolean; enabled: boolean; setEnabled: (on: boolean) => void } {
  const enabled = useSyncExternalStore(subscribe, read, () => false);
  const setEnabled = useCallback((on: boolean) => {
    try { localStorage.setItem(KEY, JSON.stringify(on)); } catch { /* persist best-effort */ }
    listeners.forEach((l) => l());
  }, []);
  return { debug: DEV_TOOLS && enabled, enabled, setEnabled };
}
