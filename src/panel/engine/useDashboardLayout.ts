import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchPreferences, savePreferences } from '../../api/profiles';
import { useTopicCallback } from '../../hooks/useMultiplexSocket';
import type { PanelLayout } from '../types';
import { defaultLayoutForDashboard } from './defaultLayout';
import { broadcastLayoutChanged, onLayoutChanged } from './panelSync';
import { normalizePanelLayout } from './usePanelLayout';
import { useAppsChangedSync } from './useAppsChangedSync';
import { createHistoryStore, layoutEditsDiffer, useEditHistory } from './editHistory';

// Module scope so the dashboard's history survives the tab unmounting on navigation; session only.
const dashboardHistoryStore = createHistoryStore<PanelLayout>();

// Dashboard is single-page by design: keep page 0, drop everything after.
// Applied on read so the renderer never sees a multi-page layout, and on
// the input to `savePreferences` so any legacy multi-page widget data
// gets cleaned out the first time the user edits the dashboard. The
// add-widget callsite also passes singlePage:true to appendWidget so
// new writes can never re-introduce multi-page state.
function collapseToSinglePage(layout: PanelLayout): PanelLayout {
  if (layout.pages.length <= 1) return layout;
  return { ...layout, pages: [layout.pages[0]] };
}

export interface UseDashboardLayoutResult {
  layout: PanelLayout;
  loaded: boolean;
  setLayout: (next: PanelLayout) => void;
  /** Resolves once every setLayout so far is written, so a preset switch captures it. */
  flush: () => Promise<void>;
  /**
   * Flushes, runs `op` (which replaces the stored layout service-side) and
   * reloads. Edits made meanwhile are dropped: they would save the old layout
   * over the new one.
   */
  replaceFromService: <T>(op: () => Promise<T>) => Promise<T>;
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
}

function saveLayout(layout: PanelLayout): Promise<void> {
  return savePreferences({ panel: { dashboardLayout: layout } })
    .then(() => broadcastLayoutChanged())
    .catch(() => {});
}

export function useDashboardLayout(): UseDashboardLayoutResult {
  const [layout, setLayoutState] = useState<PanelLayout>(() => defaultLayoutForDashboard());
  const [loaded, setLoaded] = useState(false);
  // The layout an edit is measured against: the last one applied, which a render has not caught up with yet.
  const latestLayout = useRef(layout);
  const recordEditRef = useRef<((before: PanelLayout) => void) | null>(null);
  const writeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingWrite = useRef<PanelLayout | null>(null);
  const lastSave = useRef<Promise<void>>(Promise.resolve());
  // Depth, so overlapping switches keep edits off until the last one lands.
  const replacing = useRef(0);
  // Only the latest fetch applies; an older one resolving late would restore the replaced layout.
  const fetchGeneration = useRef(0);

  const fetchLayout = useCallback(() => {
    const generation = ++fetchGeneration.current;
    return fetchPreferences().then(prefs => {
      if (generation !== fetchGeneration.current) return;
      const next = prefs?.panel?.dashboardLayout ?? defaultLayoutForDashboard();
      const fetched = collapseToSinglePage(normalizePanelLayout(next, 'desktop'));
      latestLayout.current = fetched;
      setLayoutState(fetched);
      setLoaded(true);
    }).catch(() => {
      setLoaded(true);
    });
  }, []);

  useEffect(() => {
    fetchLayout();
    return onLayoutChanged(fetchLayout);
  }, [fetchLayout]);

  useTopicCallback('prefs', true, fetchLayout);
  // The dashboard holds app:<id> placements too (useOemAppSeed puts the OEM
  // bake-in app here), and setLayout persists whatever normalize returned.
  useAppsChangedSync(fetchLayout);

  const commitLayout = useCallback((next: PanelLayout, recordEdit: boolean) => {
    if (replacing.current > 0) return;
    const normalized = collapseToSinglePage(normalizePanelLayout(next, 'desktop'));
    if (recordEdit && layoutEditsDiffer(latestLayout.current, normalized)) recordEditRef.current?.(latestLayout.current);
    latestLayout.current = normalized;
    setLayoutState(normalized);
    pendingWrite.current = normalized;
    if (writeTimer.current) clearTimeout(writeTimer.current);
    writeTimer.current = setTimeout(() => {
      writeTimer.current = null;
      pendingWrite.current = null;
      lastSave.current = saveLayout(normalized);
    }, 250);
  }, []);

  // Every user edit goes through setLayout; an undo or redo commits without recording.
  const setLayout = useCallback((next: PanelLayout) => commitLayout(next, true), [commitLayout]);
  const history = useEditHistory<PanelLayout>({
    store: dashboardHistoryStore,
    enabled: loaded,
    capture: () => latestLayout.current,
    apply: snapshot => commitLayout(snapshot, false),
  });
  recordEditRef.current = history.record;
  const { reset: resetHistory } = history;

  const flush = useCallback(async () => {
    const pending = pendingWrite.current;
    if (writeTimer.current && pending) {
      clearTimeout(writeTimer.current);
      writeTimer.current = null;
      pendingWrite.current = null;
      lastSave.current = saveLayout(pending);
    }
    await lastSave.current;
  }, []);

  const replaceFromService = useCallback(async <T,>(op: () => Promise<T>): Promise<T> => {
    replacing.current++;
    try {
      await flush();
      const result = await op();
      await fetchLayout();
      // The service replaced the whole layout, so earlier states are not this one's past.
      resetHistory();
      return result;
    } finally {
      replacing.current--;
    }
  }, [flush, fetchLayout, resetHistory]);

  useEffect(() => () => { void flush(); }, [flush]);

  return { layout, loaded, setLayout, flush, replaceFromService, canUndo: history.canUndo, canRedo: history.canRedo, undo: history.undo, redo: history.redo };
}
