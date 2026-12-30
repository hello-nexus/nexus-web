import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchPreferences, savePreferences } from '../../api/profiles';
import { actorHeaders, holdRepSave, saveActor, type InputSource } from '../../app/cobrowse/attribution';
import { useTopicCallback } from '../../hooks/useMultiplexSocket';
import type { PanelLayout } from '../types';
import { defaultLayoutForDashboard } from './defaultLayout';
import { broadcastLayoutChanged, onLayoutChanged } from './panelSync';
import { normalizePanelLayout } from './usePanelLayout';
import { useAppsChangedSync } from './useAppsChangedSync';
import { configEditKey, createHistoryStore, layoutEditsDiffer, useEditHistory } from './editHistory';

// Module scope so the dashboard's history survives the tab unmounting on navigation; session only.
interface DashboardEdit { layout: PanelLayout }
const dashboardHistoryStore = createHistoryStore<DashboardEdit>();
// Where the last visit left the layout, so an edit made elsewhere while the tab was closed ends the history.
let dashboardEnd: PanelLayout | null = null;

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
   * over the new one. When `replaced` returns false the layout and history stay.
   */
  replaceFromService: <T>(op: () => Promise<T>, replaced?: (result: T) => boolean) => Promise<T>;
  /** Writes a change the user did not make (a seed), so it is not an entry of the history. */
  setLayoutQuiet: (next: PanelLayout) => void;
  /** Ends the history: the layout was replaced from outside, so earlier states are not its past. */
  resetHistory: () => void;
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
}

/** Resolves false when the save failed. */
function saveLayout(layout: PanelLayout, actor: InputSource): Promise<boolean> {
  return savePreferences({ panel: { dashboardLayout: layout } }, actorHeaders(actor))
    .then(saved => {
      broadcastLayoutChanged();
      return saved !== null;
    })
    .catch(() => false);
}

export function useDashboardLayout(): UseDashboardLayoutResult {
  const [layout, setLayoutState] = useState<PanelLayout>(() => defaultLayoutForDashboard());
  const [loaded, setLoaded] = useState(false);
  // The layout an edit is measured against: the last one applied, which a render has not caught up with yet.
  const latestLayout = useRef(layout);
  const recordEditRef = useRef<((before: DashboardEdit, key?: string) => void) | null>(null);
  const resetHistoryRef = useRef<() => void>(() => undefined);
  const firstFetch = useRef(true);
  // A save in flight or waiting: a read that lands meanwhile shows the layout from before it, which is not a replacement.
  const saving = useRef(0);
  const writeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingWrite = useRef<PanelLayout | null>(null);
  const pendingActor = useRef<InputSource | null>(null);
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
      // A layout that is not the one this history ended on was written by something else: the service, another window, the app.
      const against = firstFetch.current ? dashboardEnd : latestLayout.current;
      firstFetch.current = false;
      if (against && pendingWrite.current === null && saving.current === 0 && layoutEditsDiffer(against, fetched)) resetHistoryRef.current();
      latestLayout.current = fetched;
      dashboardEnd = fetched;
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

  const save = useCallback((next: PanelLayout) => {
    const actor = saveActor(pendingActor.current);
    pendingActor.current = null;
    saving.current++;
    lastSave.current = saveLayout(next, actor).then(saved => {
      saving.current--;
      // A refused rep edit must not stay on screen, or the customer's next save would carry it.
      if (!saved && actor === 'rep') return fetchLayout();
    });
    if (actor === 'rep') holdRepSave(lastSave.current);
  }, [fetchLayout]);

  const commitLayout = useCallback((next: PanelLayout, recordEdit: boolean) => {
    if (replacing.current > 0) return;
    const normalized = collapseToSinglePage(normalizePanelLayout(next, 'desktop'));
    if (recordEdit && layoutEditsDiffer(latestLayout.current, normalized)) {
      recordEditRef.current?.({ layout: latestLayout.current }, configEditKey(latestLayout.current, normalized) ?? undefined);
    }
    latestLayout.current = normalized;
    dashboardEnd = normalized;
    setLayoutState(normalized);
    pendingWrite.current = normalized;
    pendingActor.current = saveActor(pendingActor.current);
    if (writeTimer.current) clearTimeout(writeTimer.current);
    writeTimer.current = setTimeout(() => {
      writeTimer.current = null;
      pendingWrite.current = null;
      save(normalized);
    }, 250);
  }, [save]);

  // Every user edit goes through setLayout; an undo or redo commits without recording.
  const setLayout = useCallback((next: PanelLayout) => commitLayout(next, true), [commitLayout]);
  const setLayoutQuiet = useCallback((next: PanelLayout) => commitLayout(next, false), [commitLayout]);
  const history = useEditHistory<DashboardEdit>({
    store: dashboardHistoryStore,
    enabled: loaded,
    counterpart: () => ({ layout: latestLayout.current }),
    apply: entry => commitLayout(entry.layout, false),
  });
  recordEditRef.current = history.record;
  const { reset: resetHistory } = history;
  resetHistoryRef.current = resetHistory;

  const flush = useCallback(async () => {
    const pending = pendingWrite.current;
    if (writeTimer.current && pending) {
      clearTimeout(writeTimer.current);
      writeTimer.current = null;
      pendingWrite.current = null;
      save(pending);
    }
    await lastSave.current;
  }, [save]);

  const replaceFromService = useCallback(async <T,>(op: () => Promise<T>, replaced?: (result: T) => boolean): Promise<T> => {
    replacing.current++;
    try {
      await flush();
      const result = await op();
      if (replaced && !replaced(result)) return result;
      await fetchLayout();
      // The service replaced the whole layout, so earlier states are not this one's past.
      resetHistory();
      return result;
    } finally {
      replacing.current--;
    }
  }, [flush, fetchLayout, resetHistory]);

  useEffect(() => () => { void flush(); }, [flush]);

  return { layout, loaded, setLayout, setLayoutQuiet, resetHistory, flush, replaceFromService, canUndo: history.canUndo, canRedo: history.canRedo, undo: history.undo, redo: history.redo };
}
