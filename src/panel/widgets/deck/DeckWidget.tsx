import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { useTranslation } from '../../../lib/i18n';
import { DndContext, PointerSensor, useSensor, useSensors, closestCenter, type DragEndEvent } from '@dnd-kit/core';
import type { WidgetProps } from '../types';
import { DeckGrid, type DeckSlotState } from './DeckGrid';
import { innerGridForSize, fitToGrid, resolveViewSlots, padSlots, emptyDeck } from './deckLayout';
import { useDeckInstance } from './useDeckInstance';
import { executeDeckAction, hasDirectLaunchApp, isPrivilegedDeckAction } from './deckExecutor';
import { ensureListedAppIds } from '../common/listedApps';
import { useDeckLiveState } from './useDeckState';
import { toggleBranchSlot, withPageIndicatorDisplay } from './deckIcons';
import { usePanelPreview } from '../common/PanelPreviewContext';
import { usePanelPagesSafe } from '../../engine/PanelPagesContext';
import { usePanelRestricted } from '../../engine/PanelRestrictedContext';
import { restrictedAllowsDeckAction } from '../../engine/restrictedMode';
import { DECK_PREVIEW_CONFIG } from './deckPreviewData';
import { useRecentApps } from './useRecentApps';
import { paginateRecentApps, stableRecentAppsOrder } from './recentAppsView';
import { RecentAppsGrid } from './RecentAppsGrid';
import { buildPageSwitcherView, switcherPageForActivePage } from './pageSwitcherView';
import { PageSwitcherGrid } from './PageSwitcherGrid';
import type { DeckAction, DeckConfig, DeckSlot } from './types';
import styles from './DeckGrid.module.scss';

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function DeckWidget({ widget, deviceId, selectedSlot, onSelectSlot, editView, onEditViewChange }: WidgetProps) {
  const { t } = useTranslation();
  const preview = usePanelPreview();
  const panelPages = usePanelPagesSafe();
  const restricted = usePanelRestricted();
  const { cols, rows, count } = innerGridForSize(widget.size);
  const editing = typeof onSelectSlot === 'function';
  const instanceId = preview ? null : `widget:${widget.id}`;
  const instance = useDeckInstance(instanceId, 'widget', { cols, rows }, false);
  const preset = instance.preset;
  const target = instance.target;
  const pageSwitcherTarget = instance.pageSwitcherTarget;

  // Recent Apps has no per-key content to fit/edit - every key is the live
  // ring, rendered by RecentAppsGrid instead of the fitToGrid/DndContext path
  // below. Hooks stay unconditional; only the render branches on mode.
  const showRecentApps = !preview && instance.instance?.mode === 'recentApps';
  const showPageSwitcher = !preview && instance.instance?.mode === 'pageSwitcher' && panelPages !== null;
  const recentApps = useRecentApps(showRecentApps);
  // This widget's own display order (stableRecentAppsOrder): a focus change
  // only reorders when the focused app is not on the page being shown, so
  // the page index has to be known here rather than inside RecentAppsGrid.
  const [recentPage, setRecentPage] = useState(0);
  const recentOrderRef = useRef<{ order: string[]; focused: string | null | undefined } | null>(null);
  const recentPages = useMemo(() => {
    const previous = recentOrderRef.current;
    const ordered = stableRecentAppsOrder(
      recentApps.apps, previous?.order ?? null, previous?.focused, recentApps.focusedProcessKey, cols, rows, recentPage);
    // The empty pre-load ring must not count as a first build, or the real
    // one would skip the focused-first seeding.
    if (recentApps.loaded) recentOrderRef.current = { order: ordered.map(a => a.processKey), focused: recentApps.focusedProcessKey };
    return paginateRecentApps(ordered, recentApps.focusedProcessKey, cols, rows);
  }, [recentApps.apps, recentApps.focusedProcessKey, recentApps.loaded, cols, rows, recentPage]);

  // target.cols/rows/keyCount always equal this widget's own inner grid
  // (useDeckInstance is given the same {cols, rows} as instanceGrid), so
  // editing and run mode render the identical fitted size - never the
  // authored grid crammed into this tile. Preview (add-widget catalog) skips
  // the live instance entirely.
  const gridCols = cols;
  const gridRows = rows;
  const gridCount = count;
  const deck: DeckConfig | null = useMemo(() => {
    if (preview) return DECK_PREVIEW_CONFIG;
    if (showPageSwitcher) return pageSwitcherTarget?.config ?? emptyDeck();
    if (editing) return target?.config ?? null;
    if (!preset) return null;
    return fitToGrid({ cols: preset.cols, rows: preset.rows, deck: preset.deck }, { cols, rows, kind: 'widget' });
  }, [preview, showPageSwitcher, pageSwitcherTarget, editing, target, preset, cols, rows]);

  const extraSlots = useMemo(
    () => (showPageSwitcher ? (pageSwitcherTarget?.config.pages[0]?.slots ?? []) : []),
    [showPageSwitcher, pageSwitcherTarget],
  );
  const switcherViewPages = useMemo(
    () => (showPageSwitcher && panelPages
      ? buildPageSwitcherView(panelPages.pages, panelPages.activePageId, extraSlots, cols, rows)
      : []),
    [showPageSwitcher, panelPages, extraSlots, cols, rows],
  );
  const [internalSwitcherPage, setInternalSwitcherPage] = useState(0);

  // Follow the active panel page across overflow switcher pages in run mode.
  useEffect(() => {
    if (!showPageSwitcher || editing) return;
    const next = switcherPageForActivePage(switcherViewPages, panelPages?.activePageId);
    if (next >= 0) setInternalSwitcherPage(next);
  }, [showPageSwitcher, editing, switcherViewPages, panelPages?.activePageId]);

  const live = useDeckLiveState(deck ?? emptyDeck(), !editing && !preview);
  const [internalFolder, setInternalFolder] = useState<number[]>([]);
  const [internalPage, setInternalPage] = useState(0);
  const [flips, setFlips] = useState<Record<string, boolean>>({});
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const controlled = editing && !!editView && !!onEditViewChange;
  const maxPage = showPageSwitcher
    ? Math.max(0, switcherViewPages.length - 1)
    : Math.max(0, (deck?.pages.length ?? 1) - 1);
  const page = clamp(controlled ? editView!.page : (showPageSwitcher ? internalSwitcherPage : internalPage), 0, maxPage);
  const folderPath = controlled ? editView!.folderPath : internalFolder;
  const setFolderPath = (fp: number[]) => (controlled ? onEditViewChange!({ page, folderPath: fp }) : setInternalFolder(fp));
  // Page nav resets folderPath to root (page and folder are orthogonal, but a
  // folder path from one page rarely resolves on another).
  const setPage = (p: number) => {
    const next = clamp(p, 0, maxPage);
    if (controlled) onEditViewChange!({ page: next, folderPath: [] });
    else if (showPageSwitcher) { setInternalSwitcherPage(next); setInternalFolder([]); }
    else { setInternalPage(next); setInternalFolder([]); }
  };

  // In page-switcher mode, extra keys and their folders live on page 0 of pageSwitcherDeck.
  const deckPageForSlots = showPageSwitcher ? 0 : page;
  const resolved = deck ? resolveViewSlots(deck, deckPageForSlots, folderPath, gridCount) : null;
  const inFolder = resolved != null && folderPath.length > 0;
  const slots = resolved ?? (deck ? resolveViewSlots(deck, deckPageForSlots, [], gridCount) : null) ?? padSlots([], gridCount);

  // Reset a stale folder path (folder removed by a resize) in run mode.
  useEffect(() => {
    if (!controlled && deck && resolved == null && folderPath.length > 0) setInternalFolder([]);
  }, [controlled, deck, resolved, folderPath.length]);

  const keyFor = (i: number, keyPage = deckPageForSlots, keyFolder: readonly number[] = folderPath) =>
    `${keyPage}:${keyFolder.join('.')}:${i}`;

  const toggleOn = (action: Extract<DeckAction, { type: 'toggle' }>, key: string): boolean => {
    const liveOn = live.isOn(action.state);
    return liveOn !== undefined ? liveOn : (flips[key] ?? false);
  };

  const targetsOwnPanel = (action: Extract<DeckAction, { type: 'panelPage' }>): boolean =>
    panelPages !== null && (!action.deviceId || action.deviceId === panelPages.deviceId);

  // Reflect pageIndicator counts, toggle live state (run mode), and panelPage
  // selected/missing visual states derived from the panel's current page.
  const { displaySlots, slotStates, slotAriaLabels } = useMemo(() => {
    const withIndicator = withPageIndicatorDisplay(slots, page, deck?.pages.length ?? 1);
    const outStates: (DeckSlotState | undefined)[] = [];
    const outLabels: (string | undefined)[] = [];
    const outSlots = withIndicator.map((s, i) => {
      let decorated = s;
      if (!editing && s.action?.type === 'toggle') {
        const on = toggleOn(s.action, keyFor(i));
        decorated = toggleBranchSlot(s, s.action, on);
      }
      if (decorated.action?.type === 'panelPage' && decorated.action.op === 'goto' && targetsOwnPanel(decorated.action) && panelPages) {
        const pageId = decorated.action.pageId;
        const targetIdx = pageId ? panelPages.pages.findIndex(p => p.id === pageId) : -1;
        if (targetIdx < 0) {
          outStates.push('page-missing');
          outLabels.push(t('panel.settings.deck.panelPage.deleted'));
          return {
            ...decorated,
            label: t('panel.settings.deck.panelPage.deletedShort'),
            title: { ...decorated.title, show: true },
          };
        }
        const targetPage = panelPages.pages[targetIdx];
        const active = targetPage.id === panelPages.activePageId;
        outStates.push(active ? 'page-active' : 'page-inactive');
        outLabels.push(decorated.label || targetPage.label || t('panel.page.numbered', { n: targetIdx + 1 }));
        return decorated;
      }
      outStates.push(undefined);
      outLabels.push(decorated.label || undefined);
      return decorated;
    });
    return { displaySlots: outSlots, slotStates: outStates, slotAriaLabels: outLabels };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slots, flips, live, page, deckPageForSlots, deck, editing, panelPages, t]);

  // A privileged action routes through /panel/deck/dispatch so the service
  // executes the STORED slot server-side instead of taking its parameters
  // (file path / key chord / text / audio file) over the wire. No deviceId
  // (the desktop dashboard's own "My Computer" preview, which has no backing
  // panel device record) keeps every action on its unchanged direct route.
  // Routing of a direct-shaped launchApp key depends on the listed-id set;
  // load it ahead of the press so no press waits on the fetch.
  const hasDirectKey = (showPageSwitcher && !inFolder ? extraSlots : slots)
    .some(s => !!s.action && hasDirectLaunchApp(s.action));
  useEffect(() => {
    if (hasDirectKey) void ensureListedAppIds();
  }, [hasDirectKey]);

  const dispatchAction = (
    action: DeckAction,
    i: number,
    branch?: 'on' | 'off',
    dispatchPage = deckPageForSlots,
    dispatchFolder: readonly number[] = folderPath,
  ) => {
    if (restricted && !restrictedAllowsDeckAction(action)) return;
    if (hasDirectLaunchApp(action)) void ensureListedAppIds();
    if (deviceId && isPrivilegedDeckAction(action)) {
      const location = { deviceId, widgetId: widget.id, page: dispatchPage, folderPath: dispatchFolder, slot: i };
      if (branch) void executeDeckAction(action, location, branch);
      else void executeDeckAction(action, location);
      return;
    }
    void executeDeckAction(action);
  };

  const runSlotPress = (slot: DeckSlot, i: number, pressPage: number, pressFolder: readonly number[]) => {
    if (slot.folder) { setFolderPath([...pressFolder, i]); return; }
    const a = slot.action;
    if (!a) return;
    if (a.type === 'toggle') {
      const key = keyFor(i, pressPage, pressFolder);
      const nextOn = !toggleOn(a, key);
      if (restricted && !restrictedAllowsDeckAction(nextOn ? a.on : a.off)) return;
      if (live.isOn(a.state) === undefined) setFlips(prev => ({ ...prev, [key]: nextOn }));
      dispatchAction(nextOn ? a.on : a.off, i, nextOn ? 'on' : 'off', pressPage, pressFolder);
      return;
    }
    if (a.type === 'page') {
      if (showPageSwitcher || !deck) return;
      const total = deck.pages.length;
      if (a.op === 'next') setPage((page + 1) % total);
      else if (a.op === 'prev') setPage((page - 1 + total) % total);
      else setPage(a.target ?? 0);
      return;
    }
    if (a.type === 'pageIndicator') return;
    if (a.type === 'panelPage' && targetsOwnPanel(a) && panelPages) {
      if (a.op === 'next') panelPages.stepPage(1);
      else if (a.op === 'prev') panelPages.stepPage(-1);
      else if (a.pageId && panelPages.pages.some(p => p.id === a.pageId)) panelPages.goToPageId(a.pageId);
      return;
    }
    dispatchAction(a, i, undefined, pressPage, pressFolder);
  };

  const onCell = (i: number) => {
    if (editing) { onSelectSlot?.(i); return; }
    if (!deck) return;
    runSlotPress(slots[i], i, deckPageForSlots, folderPath);
  };

  const activeTarget = showPageSwitcher ? pageSwitcherTarget : target;
  const onDragEnd = (e: DragEndEvent) => {
    if (!activeTarget) return;
    const from = Number(e.active.id);
    const to = e.over ? Number(e.over.id) : NaN;
    if (!Number.isFinite(from) || !Number.isFinite(to) || from === to) return;
    activeTarget.swapSlots(deckPageForSlots, folderPath, from, to);
  };

  const grid = (
    <DeckGrid
      slots={displaySlots}
      cols={gridCols}
      rows={gridRows}
      selectable={editing}
      dragEnabled={editing}
      selectedIndex={selectedSlot}
      slotStates={slotStates}
      slotAriaLabels={slotAriaLabels}
      onCell={onCell}
    />
  );

  if (showRecentApps) {
    return (
      <div className={styles.root}>
        <RecentAppsGrid
          pages={recentPages}
          cols={cols}
          rows={rows}
          page={recentPage}
          onPageChange={setRecentPage}
          // Recent Apps has nothing to edit per key (the layout is dynamic,
          // not authored), so a tap while arranging the panel must not
          // switch to or launch an app.
          onPress={editing ? () => {} : processKey => { if (!restricted) void recentApps.activate(processKey); }}
          ariaLabel={t('panel.settings.deck.mode.recentApps')}
        />
      </div>
    );
  }

  if (showPageSwitcher && !inFolder && panelPages) {
    const decorateExtraSlot = editing
      ? undefined
      : (slot: DeckSlot, extraIndex: number): DeckSlot => {
          if (slot.action?.type !== 'toggle') return slot;
          const on = toggleOn(slot.action, keyFor(extraIndex, 0, []));
          return toggleBranchSlot(slot, slot.action, on);
        };
    return (
      <div className={styles.root} data-deck-mode="pageSwitcher" data-deck-page={page}>
        <PageSwitcherGrid
          viewPages={switcherViewPages}
          switcherPage={page}
          onSwitcherPageChange={setPage}
          cols={gridCols}
          rows={gridRows}
          selectable={editing}
          selectedIndex={selectedSlot}
          decorateExtraSlot={decorateExtraSlot}
          onSelectCell={onSelectSlot}
          onPressPage={pageId => panelPages.goToPageId(pageId)}
          onPressExtra={(extraIndex, slot) => runSlotPress(slot, extraIndex, 0, [])}
        />
      </div>
    );
  }

  return (
    <div className={styles.root} data-deck-page={page} data-deck-folder={folderPath.join('.')}>
      {inFolder ? (
        <button type="button" className={styles.back} aria-label={t('panel.settings.deck.back')} onClick={e => { e.stopPropagation(); setFolderPath(folderPath.slice(0, -1)); }}>
          {/* eslint-disable-next-line i18next/no-literal-string -- ARIA boolean attribute */}
          <ChevronLeft aria-hidden="true" />
        </button>
      ) : null}
      {editing
        ? <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>{grid}</DndContext>
        : grid}
    </div>
  );
}

export default DeckWidget;
