import { useState, useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { LayoutGrid, Monitor, Settings as SettingsIcon, Unplug, Trash2 } from 'lucide-react';
import { DndContext, DragOverlay, PointerSensor, useSensor, useSensors, pointerWithin, closestCenter, type DragEndEvent, type DragStartEvent, type CollisionDetection } from '@dnd-kit/core';
import { useTranslation } from '../../../lib/i18n';
import { useUnitPrefs } from '../../../hooks/useUiSettings';
import { localizeNumbers } from '../../../lib/units';
import { useStreamDecks } from '../../../hooks/useStreamDecks';
import type { DeckInstanceMode } from '../../../api/deck';
import { setStreamDeckNav, type StreamDeckInfoScreen, type StreamDeckRingLighting } from '../../../api/streamdeck';
import { useTopicCallback } from '../../../hooks/useMultiplexSocket';
import type { UnifiedDevice } from '../../../hooks/useUnifiedDevices';
import { useConflictApps } from '../../../hooks/useConflictApps';
import { useDeckInstance } from '../../../panel/widgets/deck/useDeckInstance';
import { useRecentApps } from '../../../panel/widgets/deck/useRecentApps';
import { buildRecentAppsView, type RecentAppsViewKey } from '../../../panel/widgets/deck/recentAppsView';
import { DeckInstanceEditor, deckFitNote } from '../../../panel/widgets/deck/DeckInstanceEditor';
import { DeckPresetToolbar, modeOnPick } from '../../../panel/widgets/deck/DeckPresetToolbar';
import { takePendingDeckEditorTarget, onDeckOpenEditor } from '../../../panel/widgets/deck/deckOpenEditorNav';
import { DeckGrid } from '../../../panel/widgets/deck/DeckGrid';
import { DeckDevicePreview } from '../../../panel/widgets/deck/DeckDevicePreview';
import { DeckDialInspector, DeckDialDragPreview } from '../../../panel/widgets/deck/DeckDialInspector';
import { assignDialAction, parseDialDndId, parseDialPickId } from '../../../panel/widgets/deck/deckDials';
import { DeckKeyInspector, DeckDefaultTitleSettings, DeckActionDragPreview, slotForPickerKind, type DeckPickerKind } from '../../../panel/widgets/deck/DeckKeyInspector';
import { DeckPageStrip } from '../../../panel/widgets/deck/DeckPageStrip';
import { padSlots, pageHasContent, countBoundFolder, MAX_DECK_PAGES, pageKeysOffFor, turnsWithoutPageKeys } from '../../../panel/widgets/deck/deckLayout';
import { withPageIndicatorDisplay } from '../../../panel/widgets/deck/deckIcons';
import { resolveTargetDials, resolveTargetView, slotCountAtDepth } from '../../../panel/widgets/deck/deckTarget';
import { isLocalhostUnreachable } from '../../../api/service';
import type { DeckDialActionType, DeckSlot } from '../../../panel/widgets/deck/types';
import { ConfirmModal } from '../../common/ConfirmModal/ConfirmModal';
import { Notice } from '../../common/Notice/Notice';
import { ElgatoImportModal } from './ElgatoImportModal';
import { StarterPresetsModal } from './StarterPresetsModal';
import { ViewHeader } from '../../common/ViewHeader/ViewHeader';
import type { TabDef } from '../../common/Tabs/Tabs';
import { EmptyState } from '../../common/EmptyState/EmptyState';
import { EditableText } from '../../common/Editable/EditableText';
import { SettingRow, SettingSelect, SettingSlider, SettingToggle } from '../../common/SettingRow/SettingRow';
import { SettingsBlock, SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { StreamDeckDialScreenSection } from './StreamDeckDialScreenSection';
import { ChipGroup } from '../../common/ChipGroup/ChipGroup';
import { ConflictAppCard } from '../../common/ConflictAppCard/ConflictAppCard';
import { Button } from '../../common/Button/Button';
import styles from './StreamDeckDevicePage.module.scss';
import { useReportDeviceWaiting } from './deviceDetecting';
import { GalleonKeyboardLightingSection } from './GalleonKeyboardLightingSection';
import { useScrollTopOnChange } from '../../../hooks/useScrollTopOnChange';

const PICKER_KEYS = 'keys';
const PICKER_DIALS = 'dials';

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

// Resolve the drop to the key under the pointer (so an assigned/reordered key
// lands where the cursor is, matching the hover highlight), not the nearest
// cell center of the dragged element - which, for a wide picker row, sits off
// to the side and dropped onto the wrong key.
const dropCollision: CollisionDetection = args => {
  const p = pointerWithin(args);
  return p.length > 0 ? p : closestCenter(args);
};

type StreamDeckTab = 'customize' | 'settings';

const ORIENTATION_OPTIONS = [0, 90, 180, 270] as const;
const SLEEP_AFTER_OPTIONS = [0, 60, 300, 600, 900, 1800] as const;
const INFO_SCREEN_MODES: readonly StreamDeckInfoScreen[] = ['clock', 'page', 'off'];
const RING_LIGHTING_MODES: readonly StreamDeckRingLighting[] = ['lighting', 'adjusting', 'off'];

// Placeholder DeckSlot for one Recent Apps ring key, so DeckGrid's liveTiles
// path renders the service's own key image once pushed (a slot with no
// action/icon/folder reads as "empty" and skips liveSrc entirely) - the
// generic icon shown here is only what's visible before the first frame.
function recentKeyToPlaceholderSlot(key: RecentAppsViewKey): DeckSlot {
  if (key.kind === 'app') return { icon: { kind: 'lucide', value: 'AppWindow' } };
  if (key.kind === 'navNext') return { action: { type: 'page', op: 'next' } };
  if (key.kind === 'navPrev') return { action: { type: 'page', op: 'prev' } };
  return {};
}

function PageShell({ children }: { children: ReactNode }) {
  return (
    <div className={styles.page}>
      {/* eslint-disable-next-line i18next/no-literal-string -- brand name */}
      <ViewHeader title="Elgato Stream Deck" />
      <div className={`${styles.pageBody} pageBody`}>{children}</div>
    </div>
  );
}

interface StreamDeckDevicePageProps {
  device: UnifiedDevice;
  controlDevice: (id: string, nextEnabled: boolean) => Promise<unknown>;
}

/**
 * Routed device page for one physical Stream Deck, in the standard device-page
 * split: the Customize tab has the top-aligned deck preview with page-number
 * pagination and the shared key inspector on the left and, on the right, the
 * mode section above the action picker (the preset dropdown sits in the page
 * header rail, across both tabs); the
 * Settings tab has device prefs on the left and a read-only preview of the
 * same grid on the right. Each connected/persisted deck gets its own sidebar
 * entry (see useUnifiedDevices), so `device` always identifies exactly one
 * deck by serial - there is no in-page deck picker.
 */
export function StreamDeckDevicePage({ device }: StreamDeckDevicePageProps) {
  const { t } = useTranslation();
  const { numberFormat } = useUnitPrefs();
  const {
    decks, loaded, rename, setBrightness, setOrientation, setSleepAfterSeconds, setSleepWhenLocked, setInfoScreen,
    setDialScreenBackground, setDialScreenBackgroundImage, setDialScreenSplit, setPageKeys, setRingLighting, setRingShowLevel,
  } = useStreamDecks(true);
  const serial = device.streamdeckSerial ?? null;
  const [page, setPageState] = useState(0);
  const [folderPath, setFolderPathState] = useState<number[]>([]);
  const [selectedSlot, setSelectedSlotState] = useState(0);
  const [selectedDial, setSelectedDialState] = useState<number | null>(null);
  // Written with the state so a nav frame or hold-to-edit handled before the next commit sees the latest values.
  const navRef = useRef<{ page: number; folderPath: number[] }>({ page: 0, folderPath: [] });
  const selectedDialRef = useRef<number | null>(null);
  const setPage = useCallback((next: number) => { navRef.current.page = next; setPageState(next); }, []);
  const setFolderPath = useCallback((next: number[]) => { navRef.current.folderPath = next; setFolderPathState(next); }, []);
  const setSelectedDial = useCallback((next: number | null) => { selectedDialRef.current = next; setSelectedDialState(next); }, []);
  const [dialEntry, setDialEntry] = useState(0);
  const [pendingFlashSlot, setPendingFlashSlot] = useState<number | null>(null);
  const [pendingFlashDial, setPendingFlashDial] = useState<number | null>(null);
  const previewStageRef = useRef<HTMLDivElement | null>(null);
  const [brightnessDraft, setBrightnessDraft] = useState<number | null>(null);
  const [tab, setTab] = useState<StreamDeckTab>('customize');
  const scrollRef = useScrollTopOnChange<HTMLDivElement>(tab);
  const [activeDragKind, setActiveDragKind] = useState<DeckPickerKind | null>(null);
  const [activeDragDial, setActiveDragDial] = useState<DeckDialActionType | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<{ index: number; count: number } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [startersOpen, setStartersOpen] = useState(false);
  const dragSensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const deck = decks.find(d => d.serial === serial) ?? null;
  useReportDeviceWaiting(!deck);
  const instanceId = serial ? `streamdeck:${serial}` : null;
  // A model with no key screens (the pedal) has no format; its keys are inputs, never page nav.
  const pageKeysOff = deck ? pageKeysOffFor(deck) : undefined;
  const instanceGrid = useMemo(
    () => ({ cols: deck?.cols ?? 0, rows: deck?.rows ?? 0, dials: deck?.encoders ?? 0, pageNav: deck?.format !== '', pageKeysOff }),
    // pageKeysOff is a fresh object per render; its fields are the identity
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [deck?.cols, deck?.rows, deck?.encoders, deck?.format, pageKeysOff?.swipe, pageKeysOff?.encoders],
  );
  const instance = useDeckInstance(instanceId, 'physical', instanceGrid, tab === 'customize');
  // Offered only while another way to turn pages exists, so Off can never strand the deck on a page.
  const pageKeysCapability = deck ? pageKeysOffFor({ ...deck, pageKeys: 'off' }) : undefined;
  // A service from before page keys and dial screen backgrounds reports neither and ignores both.
  const knowsPageKeys = deck?.pageKeys != null;
  const offersPageKeys = knowsPageKeys && !!pageKeysCapability
    && (pageKeysCapability.swipe || (instance.preset?.deck.pages ?? []).some(p => turnsWithoutPageKeys(p, pageKeysCapability)));
  const target = instance.target;

  // Key and dial selection are mutually exclusive.
  const setSelectedSlot = useCallback((i: number) => { setSelectedSlotState(i); setSelectedDial(null); setDialEntry(0); }, [setSelectedDial]);
  const selectDial = useCallback((i: number) => { setSelectedDial(i); setDialEntry(0); }, [setSelectedDial]);

  // Recent Apps has no authored preset content to render - every key comes
  // from the live ring, painted server-side and pushed over streamdeckTiles
  // like every other key; the desktop preview mirrors buildRecentAppsView
  // only to know how many pages there are and which keys are nav vs blank.
  const recentAppsMode = instance.instance?.mode === 'recentApps';
  const recentApps = useRecentApps(recentAppsMode);
  const recentPages = useMemo(
    () => buildRecentAppsView(recentApps.apps, recentApps.focusedProcessKey, deck?.cols ?? 0, deck?.rows ?? 0),
    [recentApps.apps, recentApps.focusedProcessKey, deck?.cols, deck?.rows],
  );
  const [recentPage, setRecentPage] = useState(0);
  const recentMaxPage = Math.max(0, recentPages.length - 1);
  useEffect(() => { if (recentPage > recentMaxPage) setRecentPage(recentMaxPage); }, [recentPage, recentMaxPage]);

  // Seeds the initial view from the deck summary's own live page/folder
  // (same fields the 'nav' frame carries) so the editor opens on whatever
  // the hardware is actually showing - page 3, inside a folder - instead of
  // always page 0. One-shot: only the FIRST summary this page instance sees
  // seeds anything, so the deck list's frequent 'streamdeck'-topic-driven
  // refreshes (press events, other decks' brightness, ...) never re-seed
  // over the user's own navigation. Below, the 'nav' frame subscription runs
  // unconditionally on every frame, so a hardware press after this seed has
  // run always wins. A press whose frame arrives before the deck summary's
  // first GET resolves is a known gap: this effect still fires once `deck`
  // loads and unconditionally overwrites page/folderPath with that (by then
  // stale) summary snapshot.
  const seededNavRef = useRef(false);
  useEffect(() => {
    if (seededNavRef.current || !deck) return;
    seededNavRef.current = true;
    if (typeof deck.currentPage === 'number') setPage(deck.currentPage);
    if (Array.isArray(deck.folderPath)) setFolderPath(deck.folderPath);
  }, [deck, setPage, setFolderPath]);

  // A blank-key hold-to-edit that navigated here (or fired while already on
  // this deck) selects the held key on the Customize tab, and pulses it once
  // the grid has rendered. Marks the nav seed done so the summary's live
  // page/folder can't clobber the held target when `deck` loads afterward.
  const applyEditorTarget = useCallback(() => {
    if (!serial) return;
    const editTarget = takePendingDeckEditorTarget(serial);
    if (!editTarget) return;
    seededNavRef.current = true;
    setTab('customize');
    setPage(editTarget.page);
    setFolderPath(editTarget.folderPath);
    if (editTarget.dialIndex != null) {
      setSelectedDial(editTarget.dialIndex);
      setDialEntry(0);
      setPendingFlashDial(editTarget.dialIndex);
      return;
    }
    setSelectedSlot(editTarget.keyIndex);
    setPendingFlashSlot(editTarget.keyIndex);
  }, [serial, setSelectedSlot, setPage, setFolderPath, setSelectedDial]);
  useEffect(() => {
    applyEditorTarget();
    return onDeckOpenEditor(applyEditorTarget);
  }, [applyEditorTarget]);

  // Live per-key tile frames the service renders for this deck (the same
  // pixels pushed to the hardware), keyed `${page}:${slotPath}` (slotPath per
  // deckTarget.slotPathAt) to a data URI -
  // handed to DeckGrid's liveTiles so the preview is pixel-identical to the
  // physical key by construction rather than approximated in CSS. Frames for
  // a different deck's serial are dropped. clearLiveTiles resets the map
  // wherever the config's topology changes client-side (undo/redo/reset/
  // preset load), so a reordered or deleted slot can never show a frame keyed
  // at the old shape; the subscription itself is gated to the Customize tab,
  // since the grid it feeds isn't mounted on Settings.
  const [liveTiles, setLiveTiles] = useState<Map<string, string>>(new Map());
  const clearLiveTiles = useCallback(() => setLiveTiles(new Map()), []);
  // A mode switch (Custom/Recent Apps) repaints every key with
  // different content at the same page:slotPath keys - clear so a stale
  // frame from the previous mode can never show through the new one. The
  // ref skips the initial undefined -> first-loaded-mode transition, which
  // has nothing stale to clear.
  const lastModeRef = useRef(instance.instance?.mode);
  useEffect(() => {
    if (lastModeRef.current !== undefined && lastModeRef.current !== instance.instance?.mode) clearLiveTiles();
    lastModeRef.current = instance.instance?.mode;
  }, [instance.instance?.mode, clearLiveTiles]);
  useTopicCallback('streamdeckTiles', !isLocalhostUnreachable() && !!serial && tab === 'customize', useCallback((data: unknown) => {
    const f = data as { serial?: string; page?: number; slotPath?: string; mime?: string; data?: string };
    if (f.serial !== serial || typeof f.page !== 'number' || typeof f.slotPath !== 'string' || typeof f.data !== 'string') return;
    const key = `${f.page}:${f.slotPath}`;
    const src = `data:${f.mime || 'image/jpeg'};base64,${f.data}`;
    setLiveTiles(prev => {
      if (prev.get(key) === src) return prev;
      const next = new Map(prev);
      next.set(key, src);
      if (f.slotPath === 'info') next.set('info', src);
      return next;
    });
  }, [serial]));

  // Pulse the held key once the grid has rendered it (target loaded), so a
  // hold-to-edit arrival draws the eye to the selected key.
  useEffect(() => {
    if (pendingFlashSlot == null || !target) return;
    const cell = previewStageRef.current?.querySelector<HTMLElement>(`[data-deck-slot-index="${pendingFlashSlot}"]`);
    if (!cell) return;
    setPendingFlashSlot(null);
    cell.animate?.(
      [{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }],
      { duration: 480, iterations: 2, easing: 'ease-in-out' },
    );
  }, [pendingFlashSlot, target]);

  useEffect(() => {
    if (pendingFlashDial == null || !target) return;
    const segment = previewStageRef.current?.querySelector<HTMLElement>(`[data-deck-dial-index="${pendingFlashDial}"], [data-deck-knob-index="${pendingFlashDial}"]`);
    if (!segment) return;
    setPendingFlashDial(null);
    segment.animate?.(
      [{ transform: 'scale(1)' }, { transform: 'scale(1.06)' }, { transform: 'scale(1)' }],
      { duration: 480, iterations: 2, easing: 'ease-in-out' },
    );
  }, [pendingFlashDial, target]);

  // The key and dial pickers each render their own Keys/Dials switch, so a
  // switch that swaps the picker hands focus to the copy that replaced it.
  const pickerTabsFocusRef = useRef(false);
  useEffect(() => {
    if (!pickerTabsFocusRef.current) return;
    pickerTabsFocusRef.current = false;
    const checked = [...document.querySelectorAll<HTMLElement>(`.${styles.pickerTabs} [aria-checked="true"]`)];
    checked.find(el => !el.closest('[hidden]'))?.focus();
  }, [selectedDial]);

  const { conflicts } = useConflictApps(!!deck?.conflictAppId);
  const activeConflict = deck?.conflictAppId ? conflicts.find(c => c.id === deck.conflictAppId) : undefined;

  // A preset's config is applied server-side (activation resets nav to page
  // 0); useDeckInstance.activate already refetches the new preset's config.
  const onDeckPresetLoad = useCallback(async (id: string, mode?: DeckInstanceMode) => {
    await instance.activate(id, mode);
    clearLiveTiles();
    setPage(0);
    setFolderPath([]);
    setSelectedSlot(0);
  }, [instance, clearLiveTiles, setSelectedSlot, setPage, setFolderPath]);

  // Deleting the active preset promotes the first remaining one server-side;
  // re-render from page 1 so the view shows the promoted preset rather than
  // the deleted one's stale config.
  const onDeckPresetDelete = useCallback(async (id: string) => {
    const wasActive = instance.instance?.activePresetId === id;
    await instance.deletePreset(id);
    if (wasActive) {
      setPage(0);
      setFolderPath([]);
      setSelectedSlot(0);
      clearLiveTiles();
    }
  }, [instance, clearLiveTiles, setSelectedSlot, setPage, setFolderPath]);

  const handleUndoDeck = useCallback(() => { clearLiveTiles(); instance.undo(); }, [instance, clearLiveTiles]);
  const handleRedoDeck = useCallback(() => { clearLiveTiles(); instance.redo(); }, [instance, clearLiveTiles]);
  const handleDeckReset = useCallback(() => { clearLiveTiles(); instance.reset(); }, [instance, clearLiveTiles]);

  // DeckDefaultTitleSettings (Settings tab) commits through the same
  // instance as the Customize tab's key editor, so a tab switch mid-burst
  // must close it - otherwise an edit on the other tab lands inside a burst
  // anchored on an unrelated field's pre-edit config.
  const handleTabChange = useCallback((next: StreamDeckTab) => {
    instance.endEditBurst();
    setTab(next);
  }, [instance]);

  // Follow the physical deck's navigation: pressing prev/next page, go-to-page,
  // or entering/leaving a folder on the hardware broadcasts a `nav` frame, so
  // the editor moves to the same page/folder the deck is showing.
  useTopicCallback('streamdeck', !isLocalhostUnreachable() && !!serial, useCallback((data: unknown) => {
    const f = data as { kind?: string; serial?: string; page?: number; folderPath?: number[] };
    if (f.kind !== 'nav' || f.serial !== serial) return;
    const nextFolder = Array.isArray(f.folderPath) ? f.folderPath : [];
    const moved = (typeof f.page === 'number' && f.page !== navRef.current.page)
      || nextFolder.join('.') !== navRef.current.folderPath.join('.');
    if (typeof f.page === 'number') {
      setPage(f.page);
      if (recentAppsMode) setRecentPage(f.page);
    }
    setFolderPath(nextFolder);
    // A nav frame that changes nothing (around a long touch) keeps the dial a hold-to-edit just opened.
    if (moved || selectedDialRef.current == null) setSelectedSlot(0);
  }, [serial, recentAppsMode, setSelectedSlot, setPage, setFolderPath]));

  // Mirror an editor-initiated nav onto the hardware (desktop -> device). Only
  // user actions call this; the `nav`-frame subscription above (device ->
  // desktop) sets state without pushing, so the two directions never echo.
  const pushNav = useCallback((p: number, fp: readonly number[]) => {
    if (serial) void setStreamDeckNav(serial, p, fp);
  }, [serial]);
  const onSelectPage = (next: number) => { setPage(next); setFolderPath([]); setSelectedSlot(0); setDialEntry(0); pushNav(next, []); };
  const onEnterFolder = (next: number[]) => { setFolderPath(next); setSelectedSlot(0); pushNav(page, next); };

  // Recent Apps has its own local page index (buildRecentAppsView's auto
  // pagination, not an authored page), but the service still keys its
  // streamdeckTiles pushes off the deck's CURRENT page, so browsing here has
  // to push nav the same way a Custom-mode page change does or the tiles for
  // the newly selected page never arrive.
  const goToRecentPage = (next: number) => { setRecentPage(next); pushNav(next, []); };

  // /streamdeck/* is .LocalhostOnly(); a remote-paired session (or a browser
  // reaching the dashboard over the relay) would otherwise sit on this page
  // forever with useStreamDecks refusing to fetch and `loaded` never true.
  if (isLocalhostUnreachable()) {
    return (
      <PageShell>
        <EmptyState icon={<Monitor size={40} />} title={t('devices.streamdeck.desktopOnly')} />
      </PageShell>
    );
  }

  if (!loaded) {
    return (
      <PageShell>
        <div className={styles.loading}>{t('common.loading')}</div>
      </PageShell>
    );
  }

  if (!deck) {
    return (
      <PageShell>
        <EmptyState icon={<Unplug size={40} />} title={t('devices.streamdeck.notConnected')} />
      </PageShell>
    );
  }

  const brightnessValue = brightnessDraft ?? deck.brightness ?? 60;
  const inFolder = folderPath.length > 0;
  const pageCount = target ? target.config.pages.length : 1;
  const viewCount = target ? slotCountAtDepth(target, folderPath.length) : 0;
  const viewSlots = withPageIndicatorDisplay(
    target ? (resolveTargetView(target, page, folderPath) ?? padSlots([], viewCount)) : [],
    page,
    pageCount,
  );
  const encoders = deck.encoders ?? 0;
  const dialSel = selectedDial != null && selectedDial < encoders ? selectedDial : null;
  const viewDials = target ? resolveTargetDials(target, page, folderPath) : [];
  const selSlot = clamp(selectedSlot, 0, Math.max(0, viewCount - 1));
  const selectedBound = dialSel == null && !!(viewSlots[selSlot]?.action || viewSlots[selSlot]?.folder);

  // First click selects a key; clicking an already-selected folder key enters
  // it, and clicking an already-selected page-nav key (next/prev/goto)
  // navigates the editor to that page, clamped like the physical deck's own
  // page-nav handling (StreamDeckConnectionWorker.HandlePageAction). Going
  // back is the grid's Back key.
  const onCellClick = (i: number) => {
    const slot = viewSlots[i];
    if (i === selSlot && dialSel == null) {
      if (slot?.folder) { onEnterFolder([...folderPath, i]); return; }
      if (slot?.action?.type === 'page') {
        const a = slot.action;
        const rawNext = a.op === 'next' ? page + 1 : a.op === 'prev' ? page - 1 : (a.target ?? page);
        onSelectPage(clamp(rawNext, 0, pageCount - 1));
        return;
      }
    }
    setSelectedSlot(i);
  };

  const onBack = () => { const next = folderPath.slice(0, -1); setFolderPath(next); setSelectedSlot(0); pushNav(page, next); };
  const onDragStart = (e: DragStartEvent) => {
    const id = String(e.active.id);
    setActiveDragKind(id.startsWith('pick:') ? (id.slice('pick:'.length) as DeckPickerKind) : null);
    setActiveDragDial(parseDialPickId(id));
  };
  const onDragCancel = () => { setActiveDragKind(null); setActiveDragDial(null); };
  const onDragEnd = (e: DragEndEvent) => {
    onDragCancel();
    if (!target) return;
    const activeId = String(e.active.id);
    const overDial = e.over ? parseDialDndId(String(e.over.id)) : null;
    const pickedDial = parseDialPickId(activeId);
    if (pickedDial) {
      if (overDial == null || overDial >= encoders) return;
      target.updateDial(page, folderPath, overDial, assignDialAction(viewDials[overDial] ?? {}, 0, pickedDial));
      selectDial(overDial);
      return;
    }
    const fromDial = parseDialDndId(activeId);
    if (fromDial != null) {
      if (overDial != null && overDial !== fromDial) target.swapDials(page, folderPath, fromDial, overDial);
      return;
    }
    if (overDial != null) return;
    const to = e.over ? Number(e.over.id) : NaN;
    if (!Number.isFinite(to)) return;
    // An action dragged from the picker (`pick:<kind>`) assigns to that slot;
    // otherwise a cell was dragged onto another cell to reorder.
    if (activeId.startsWith('pick:')) {
      const kind = activeId.slice('pick:'.length) as DeckPickerKind;
      target.updateSlot(page, folderPath, to, slotForPickerKind(kind, viewSlots[to] ?? {}, target.config.defaultTitleStyle));
      setSelectedSlot(to);
      return;
    }
    const from = Number(activeId);
    if (!Number.isFinite(from) || from === to) return;
    target.swapSlots(page, folderPath, from, to);
  };

  const clearSlot = (i: number) => { if (target) target.updateSlot(page, folderPath, i, {}); };
  const requestDelete = (i: number) => {
    const s = viewSlots[i];
    const count = s?.folder ? countBoundFolder(s.folder) : 0;
    if (count > 0) setDeleteConfirm({ index: i, count });
    else clearSlot(i);
  };

  const fitNote = deckFitNote(instance.preset, instanceGrid, 'physical', t);

  // Decks with dials split the action list into Keys and Dials. The switch
  // mirrors the selection; picking a list with nothing of its kind selected
  // selects one (the first dial, or the last-selected key).
  const pickerTabs = encoders > 0 ? (
    <ChipGroup
      className={styles.pickerTabs}
      ariaLabel={t('panel.settings.deck.pickerTabs.aria')}
      options={[
        { key: PICKER_KEYS, label: t('panel.settings.deck.pickerTabs.keys') },
        { key: PICKER_DIALS, label: t('panel.settings.deck.pickerTabs.dials') },
      ]}
      activeKey={dialSel != null ? PICKER_DIALS : PICKER_KEYS}
      onChange={next => {
        pickerTabsFocusRef.current = !!document.activeElement?.closest(`.${styles.pickerTabs}`);
        if (next === PICKER_DIALS) { if (dialSel == null) selectDial(0); } else setSelectedDial(null);
      }}
    />
  ) : undefined;

  const instanceEditor = (
    <DeckInstanceEditor
      deck={instance}
      instanceId={deck.instanceId}
      instanceGrid={instanceGrid}
      kind="physical"
      page={page}
      onPageChange={onSelectPage}
      folderPath={folderPath}
      onFolderPathChange={onEnterFolder}
      selectedSlot={selectedSlot}
      onSelectedSlotChange={setSelectedSlot}
      // eslint-disable-next-line i18next/no-literal-string -- PanelSurface enum value
      surface="desktop"
      desktopEditor
      // eslint-disable-next-line i18next/no-literal-string -- render-mode enum value
      bodyMode="headerRail"
    />
  );

  const presetRail = (
    <DeckPresetToolbar
      rail
      deck={instance}
      instanceId={deck.instanceId}
      desktopActions
      activatePreset={(id, mode) => void onDeckPresetLoad(id, mode)}
      onDelete={id => void onDeckPresetDelete(id)}
      onUndo={handleUndoDeck}
      onRedo={handleRedoDeck}
      onReset={handleDeckReset}
      onImport={() => setImportOpen(true)}
      onImportStarters={() => setStartersOpen(true)}
    />
  );

  const TABS: TabDef[] = [
    { key: 'customize', label: t('devices.streamdeck.tab.customize'), icon: <LayoutGrid size={14} /> },
    { key: 'settings', label: t('devices.streamdeck.tab.settings'), icon: <SettingsIcon size={14} /> },
  ];

  return (
    <div className={styles.page}>
      <ViewHeader
        title={deck.displayName}
        tabs={TABS}
        activeTab={tab}
        onTabChange={k => handleTabChange(k as StreamDeckTab)}
        tabActions={presetRail}
      />
      <div ref={scrollRef} className={`${styles.pageBody} pageBody`}>
        <GalleonKeyboardLightingSection serial={serial} />
        {deck.warning && (
          <SettingsBlock>
            <Notice tone="warning" role="status">{t('devices.streamdeck.elgatoConflict')}</Notice>
          </SettingsBlock>
        )}
        {activeConflict && <SettingsBlock><ConflictAppCard conflict={activeConflict} /></SettingsBlock>}

        {tab === 'customize' ? (
          // One DndContext and one split for every mode (inert in Recent Apps,
          // which has no draggables), so the right column never remounts on a
          // mode switch and the control that committed it keeps focus.
          <DndContext sensors={dragSensors} collisionDetection={dropCollision} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={onDragCancel}>
            <div className={styles.customizeSplit}>
              {recentAppsMode ? (
                <div className={styles.leftCol}>
                  <div className={styles.previewTop}>
                    <SettingsSection
                      title={t('devices.streamdeck.preview')}
                      className={styles.previewSection}
                      footer={(
                        <div className={styles.pageRow}>
                          <div className={styles.pageRowSide} />
                          <DeckPageStrip
                            numbered
                            readOnly
                            pageCount={recentPages.length}
                            currentPage={recentPage}
                            onSelectPage={goToRecentPage}
                          />
                          <div className={`${styles.pageRowSide} ${styles.pageRowRight}`} />
                        </div>
                      )}
                    >
                      <div className={styles.previewStage}>
                        <DeckGrid
                          slots={(recentPages[recentPage] ?? []).map(recentKeyToPlaceholderSlot)}
                          cols={deck.cols}
                          rows={deck.rows}
                          square
                          selectable={false}
                          onCell={i => {
                            const key = recentPages[recentPage]?.[i];
                            if (key?.kind === 'navNext') goToRecentPage(Math.min(recentPage + 1, recentMaxPage));
                            else if (key?.kind === 'navPrev') goToRecentPage(Math.max(recentPage - 1, 0));
                          }}
                          liveTiles={liveTiles}
                          page={recentPage}
                          folderPath={[]}
                        />
                      </div>
                    </SettingsSection>
                  </div>
                </div>
              ) : (
              <div className={styles.leftCol}>
                <div className={styles.previewTop}>
                  <SettingsSection
                    title={t('devices.streamdeck.preview')}
                    className={styles.previewSection}
                    footer={target ? (
                      <div className={styles.pageRow}>
                        <div className={styles.pageRowSide} />
                        <DeckPageStrip
                          numbered
                          pageCount={pageCount}
                          currentPage={page}
                          onSelectPage={onSelectPage}
                          addDisabled={target.authoredPageCount >= MAX_DECK_PAGES}
                          onAddPage={() => { const added = target.addPage(); if (added >= 0) onSelectPage(added); }}
                          onRemoveCurrentPage={() => onSelectPage(target.removePage(page))}
                          currentPageHasContent={pageHasContent(target.config.pages[page] ?? { slots: [] })}
                          removeCount={target.removePageKeyCount(page)}
                          canRemove={target.authoredPageCount > 1}
                        />
                        <div className={`${styles.pageRowSide} ${styles.pageRowRight}`}>
                          {selectedBound && (
                            <button type="button" className={styles.pageRowBtn} onClick={() => requestDelete(selSlot)} aria-label={t('common.delete')}>
                              <Trash2 size={16} />
                            </button>
                          )}
                        </div>
                      </div>
                    ) : undefined}
                  >
                    <div className={styles.previewStage} ref={previewStageRef}>
                      {target && (
                        <DeckDevicePreview
                          deck={deck}
                          dials={viewDials}
                          selectedDial={dialSel}
                          onSelectDial={selectDial}
                          grid={{
                            slots: viewSlots,
                            cols: target.cols,
                            rows: target.rows,
                            square: true,
                            selectable: true,
                            dragEnabled: true,
                            selectedIndex: dialSel == null ? selSlot : -1,
                            onCell: onCellClick,
                            backCell: inFolder ? { onBack, ariaLabel: t('panel.settings.deck.back') } : undefined,
                            onDeleteSlot: requestDelete,
                            liveTiles,
                            page,
                            folderPath,
                          }}
                        />
                      )}
                      {fitNote && <p className={styles.fitNote}>{fitNote}</p>}
                    </div>
                  </SettingsSection>
                </div>

                <div className={styles.editorPane}>
                  {target && dialSel != null ? (
                    <DeckDialInspector
                      target={target}
                      page={page}
                      folderPath={folderPath}
                      selectedDial={dialSel}
                      entryIndex={dialEntry}
                      onEntryIndexChange={setDialEntry}
                      // eslint-disable-next-line i18next/no-literal-string -- PanelSurface enum value
                      surface="desktop"
                      desktopEditor
                      // eslint-disable-next-line i18next/no-literal-string -- render-part enum value
                      part="editor"
                      deckScreen={deck.screen}
                    />
                  ) : target ? (
                    <DeckKeyInspector
                      target={target}
                      page={page}
                      folderPath={folderPath}
                      onFolderPathChange={onEnterFolder}
                      selectedSlot={selectedSlot}
                      onSelectedSlotChange={setSelectedSlot}
                      // eslint-disable-next-line i18next/no-literal-string -- PanelSurface enum value
                      surface="desktop"
                      desktopEditor
                      // eslint-disable-next-line i18next/no-literal-string -- render-part enum value
                      part="editor"
                      gridEntersFolders
                      onDeleteSlot={() => requestDelete(selSlot)}
                    />
                  ) : instance.error ? (
                    <Notice
                      tone="critical"
                      role="alert"
                      actions={<Button type="button" size="sm" tone="neutral" onClick={instance.retry}>{t('panel.settings.deck.rail.retry')}</Button>}
                    >
                      {t('panel.settings.deck.rail.loadFailed')}
                    </Notice>
                  ) : (
                    <div className={styles.loading}>{t('panel.settings.deck.rail.loadingConfig')}</div>
                  )}
                </div>
              </div>
              )}

              <div className={styles.pickerPane}>
                {instanceEditor}
                {!recentAppsMode && target && (
                  // Hidden, not unmounted, while a dial is selected, so its search and collapsed groups survive a dial/key switch.
                  <div className={styles.pickerSlot} hidden={dialSel != null}>
                  <DeckKeyInspector
                    target={target}
                    page={page}
                    folderPath={folderPath}
                    onFolderPathChange={onEnterFolder}
                    selectedSlot={selectedSlot}
                    onSelectedSlotChange={setSelectedSlot}
                    // eslint-disable-next-line i18next/no-literal-string -- PanelSurface enum value
                    surface="desktop"
                    desktopEditor
                    // eslint-disable-next-line i18next/no-literal-string -- render-part enum value
                    part="picker"
                    pickerHeaderAction={pickerTabs}
                  />
                  </div>
                )}
                {!recentAppsMode && target && dialSel != null && (
                  <DeckDialInspector
                    target={target}
                    page={page}
                    folderPath={folderPath}
                    selectedDial={dialSel}
                    entryIndex={dialEntry}
                    onEntryIndexChange={setDialEntry}
                    // eslint-disable-next-line i18next/no-literal-string -- PanelSurface enum value
                    surface="desktop"
                    desktopEditor
                    // eslint-disable-next-line i18next/no-literal-string -- render-part enum value
                    part="picker"
                    pickerHeaderAction={pickerTabs}
                  />
                )}
              </div>
            </div>
            <DragOverlay dropAnimation={null}>
              {activeDragKind ? <DeckActionDragPreview kind={activeDragKind} /> : activeDragDial ? <DeckDialDragPreview type={activeDragDial} /> : null}
            </DragOverlay>
          </DndContext>
        ) : (
          <div className={styles.settingsFull}>
            <SettingsSection>
              <SettingRow label={t('devices.streamdeck.deviceName')}>
                <EditableText
                  value={deck.name}
                  onCommit={next => void rename(deck.serial, next)}
                  maxLength={40}
                  ariaLabel={t('devices.streamdeck.deviceName')}
                />
              </SettingRow>
              <SettingSelect
                label={t('devices.streamdeck.orientation')}
                value={String(deck.orientation ?? 0)}
                options={ORIENTATION_OPTIONS.map(degrees => ({
                  value: String(degrees),
                  label: degrees === 0
                    ? t('devices.streamdeck.orientationStandard')
                    : t('devices.streamdeck.orientationDegrees', { n: degrees }),
                }))}
                onChange={v => void setOrientation(deck.serial, Number(v))}
              />
              <SettingSelect
                label={t('devices.streamdeck.sleepAfter')}
                value={String(deck.sleepAfterSeconds ?? 0)}
                options={SLEEP_AFTER_OPTIONS.map(seconds => ({
                  value: String(seconds),
                  label: seconds === 0
                    ? t('devices.streamdeck.sleepAfterNever')
                    : t('devices.streamdeck.sleepAfterMinutes', { n: seconds / 60 }),
                }))}
                onChange={v => void setSleepAfterSeconds(deck.serial, Number(v))}
              />
              {deck.screen?.kind === 'infoScreen' && (
                <SettingSelect
                  label={t('devices.streamdeck.infoScreen')}
                  value={deck.infoScreen ?? 'clock'}
                  options={INFO_SCREEN_MODES.map(mode => ({ value: mode, label: t(`devices.streamdeck.infoScreen.${mode}`) }))}
                  onChange={v => void setInfoScreen(deck.serial, v as StreamDeckInfoScreen)}
                />
              )}
              {deck.ringLighting != null && (
                <SettingSelect
                  label={t('devices.streamdeck.ringLighting')}
                  value={deck.ringLighting}
                  options={RING_LIGHTING_MODES.map(mode => ({ value: mode, label: t(`devices.streamdeck.ringLighting.${mode}`) }))}
                  onChange={v => void setRingLighting(deck.serial, v as StreamDeckRingLighting)}
                />
              )}
              {deck.ringLighting === 'lighting' && (
                <SettingToggle
                  label={t('devices.streamdeck.ringShowLevel')}
                  checked={deck.ringShowLevel ?? false}
                  onChange={v => void setRingShowLevel(deck.serial, v)}
                />
              )}
              {offersPageKeys && (
                <SettingToggle
                  label={t('devices.streamdeck.pageKeys')}
                  description={t('devices.streamdeck.pageKeys.description')}
                  checked={deck.pageKeys !== 'off'}
                  onChange={v => void setPageKeys(deck.serial, v ? 'auto' : 'off')}
                />
              )}
              {target && target.dialCount > 0 && (
                <SettingToggle
                  label={t('devices.streamdeck.sameDials')}
                  description={target.hasKeptDials ? t('devices.streamdeck.sameDials.kept') : t('devices.streamdeck.sameDials.description')}
                  checked={target.dialsShared}
                  onChange={v => target.setDialsShared(v)}
                />
              )}
              <SettingToggle
                label={t('devices.streamdeck.sleepWhenLocked')}
                checked={deck.sleepWhenLocked ?? true}
                onChange={v => void setSleepWhenLocked(deck.serial, v)}
              />
              <SettingSlider
                editable
                trackFill
                label={t('devices.streamdeck.brightness')}
                value={brightnessValue}
                min={0}
                max={100}
                step={1}
                formatValue={v => localizeNumbers(`${Math.round(v)}%`, numberFormat)}
                ariaLabel={t('devices.streamdeck.brightness')}
                onChange={(v, commit) => {
                  setBrightnessDraft(Math.round(v));
                  if (commit) void setBrightness(deck.serial, Math.round(v));
                }}
                onCommit={v => {
                  void setBrightness(deck.serial, Math.round(v));
                  setBrightnessDraft(null);
                }}
              />
              {deck.firmwareVersion && (
                <SettingRow label={t('devices.streamdeck.firmware')}>
                  <span className={styles.readOnlyValue}>{deck.firmwareVersion}</span>
                </SettingRow>
              )}
              <SettingRow label={t('devices.streamdeck.serialNumber')}>
                <span className={styles.readOnlyValue}>{deck.serial}</span>
              </SettingRow>
            </SettingsSection>
            {knowsPageKeys && (
              <StreamDeckDialScreenSection
                deck={deck}
                onBackgroundChange={hex => void setDialScreenBackground(deck.serial, hex)}
                onBackgroundImageChange={id => setDialScreenBackgroundImage(deck.serial, id)}
                onSplitChange={split => void setDialScreenSplit(deck.serial, split)}
              />
            )}
            {target && <DeckDefaultTitleSettings target={target} />}
          </div>
        )}
      </div>
      <ConfirmModal
        open={!!deleteConfirm}
        title={t('panel.settings.deck.deleteFolder.title')}
        message={t('panel.settings.deck.deleteFolder.body', { count: deleteConfirm?.count ?? 0 })}
        destructive
        onConfirm={() => { if (deleteConfirm) clearSlot(deleteConfirm.index); setDeleteConfirm(null); }}
        onCancel={() => setDeleteConfirm(null)}
      />
      {serial && (
        <ElgatoImportModal
          open={importOpen}
          onClose={() => setImportOpen(false)}
          deckCols={deck.cols}
          deckRows={deck.rows}
          existingPresetNames={instance.presets.map(p => p.name)}
          onImported={id => void onDeckPresetLoad(id, modeOnPick(instance))}
        />
      )}
      {serial && (
        <StarterPresetsModal
          open={startersOpen}
          onClose={() => setStartersOpen(false)}
          presetCount={instance.presets.length}
          addedTemplateIds={instance.presets.flatMap(p => (p.templateId ? [p.templateId] : []))}
          onImported={id => void onDeckPresetLoad(id, modeOnPick(instance))}
        />
      )}
    </div>
  );
}

export default StreamDeckDevicePage;
