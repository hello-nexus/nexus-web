import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Ban, CheckCheck, ChevronsDownUp, ChevronsUpDown, Eye, EyeOff, Fan, FolderPlus, Gauge, Power, Unplug } from 'lucide-react';
import { Button } from '../../../components/common/Button/Button';
import { HoverTooltip } from '../../../components/common/HoverTooltip/HoverTooltip';
import { usePersistentState, usePersistentIdSet } from '../../../hooks/usePersistentState';
import { pluralKey } from '../../../lib/pluralKey';
import { Badge } from '../../../components/common/Badge/Badge';
import { FanStripIndicators } from './page/FanStripIndicators';
import { PaneExpandButton, PaneStrip, PaneTitleButton, usePaneToggleFocus } from '../../../components/common/PaneCollapse/PaneCollapse';
import {
  getNp50ConnectionState,
  np50HubModeFromName,
  setNp50LiveCoolingMode,
  setNp50FirmwareControl,
  NP50_LIVE_MODE_SOFTWARE,
} from '../../../api/np50';
import {
  setMiniHubLiveCoolingMode,
  MINIHUB_LIVE_MODE_MOTHERBOARD,
  MINIHUB_LIVE_MODE_SOFTWARE,
} from '../../../api/minihub';
import {
  getQSeriesState,
  setQSeriesControlMode,
  QSERIES_MODE_SOFTWARE,
  QSERIES_MODE_MOTHERBOARD,
  QSERIES_MODE_FIRMWARE,
} from '../../../api/qseries';
import {
  fetchFanChannels, fetchTemperatureSources, fetchCurves,
  setFanSpeed, releaseFanAuto, renameFan, setFanPin, setFanControlled, setFanRole, setFanOffset,
  fetchCoolingPresets, createCoolingPreset, updateCoolingPreset, deleteCoolingPreset,
  activateCoolingPreset, exportCoolingPreset, importCoolingPreset, type CoolingPreset,
  startCalibration, fetchCalibrationResults, fetchProfiles, applyProfile,
  resetPresetCurve, isFanUnresponsive,
  type FanChannel, type FanRole, type TemperatureSource,
  type FanCalibration,
  saveFanGroups,
} from '../../../api/cooling';
import { identifyLianLiWirelessFan } from '../../../api/lianli-wireless';
import { WIRELESS_DEVICE_PREFIX } from '../lighting/page/firmwareChains';
import { useCoolingRealtime } from '../../../hooks/useCooling';
import { useCoolingCurves } from '../../../hooks/useCoolingCurves';
import { useThermalGuard } from '../../../hooks/useThermalGuard';
import { useCurveSave } from '../../../hooks/useCurveSave';
import { useTopicCallback } from '../../../hooks/useMultiplexSocket';
import { useSensors } from '../../../hooks/useSensors';
import type { ServiceState } from '../../../hooks/useServiceState';
import type { ConnectionState } from '../../../hooks/useServiceStatus';
import { useTranslation } from '../../../lib/i18n';
import { ViewSwitch } from '../../../components/common/ViewSwitch/ViewSwitch';
import { useUiSettings } from '../../../hooks/useUiSettings';
import { publishControlSync, subscribeControlSync } from '../../../lib/controlSync';
import { ViewHeader } from '../../../components/common/ViewHeader/ViewHeader';
import { PresetToolbar } from '../../../components/common/PresetToolbar/PresetToolbar';
import { useToastSafe } from '../../../components/common/Toast/Toast';
import { presetImportErrorKey } from '../../../api/presetTransfer';
import { IconLabelButton } from '../../../components/common/IconLabelButton/IconLabelButton';
import { Coachmark } from '../../../components/common/Coachmark/Coachmark';
import { useOnboardingHint } from '../../../hooks/useOnboardingHint';
import { AdvancedModeCta } from '../../../components/common/AdvancedModeCta/AdvancedModeCta';
import { ModeMenu, MODE_MENU_TAB_KEY } from '../../../components/common/ModeMenu/ModeMenu';
import { usePageModeMenu } from '../../../components/common/ModeMenu/usePageModeMenu';
import { DeviceCountSummary } from '../../../components/common/DeviceCountSummary/DeviceCountSummary';
import { Notice } from '../../../components/common/Notice/Notice';
import { ErrorBoundary } from '../../../components/common/ErrorBoundary/ErrorBoundary';
import { useUndoRedo } from '../../../hooks/useUndoRedo';
import { AirflowHost, type AirflowHistoryApi } from './case3d/AirflowHost';
import { restoreSlots, sameGroups } from './historyCompare';
import { ConfirmModal } from '../../../components/common/ConfirmModal/ConfirmModal';
import { FirmwareRecoveryBanner } from '../../../components/common/FirmwareRecoveryBanner/FirmwareRecoveryBanner';
import { useFirmwareRecoveryFlow } from '../../../hooks/useFirmwareRecovery';
import { type SortableRowArgs } from '../../../components/common/SortableList/SortableList';
import { GroupedSortableList } from '../../../components/common/SortableList/GroupedSortableList';
import { type Arrangement } from '../../../components/common/SortableList/groupedDrag';
import { DeviceGroupIcon } from '../../../components/common/DeviceGroupIcon/DeviceGroupIcon';
import { type GroupMove } from '../../../components/common/DeviceCanvas/groupMenuItems';
import {
  addGroup, applyArrangement, arrangementOf, canGroupIn, containingGroupKeys, groupedRows, groupNamesOf, groupOf, groupRows, groupsIn, hardwareContainerOf,
  MAX_DEVICE_GROUPS, moveBlock, removeGroup, renameGroup, type DeviceGroup,
} from '../../../lib/deviceGroups';
import { matchesAllWords } from '../../../search/match';
import { RailSearchButton, RailSearchField, useRailSearch } from '../../../components/common/RailSearch/RailSearch';
import { FanGroupHeader } from './page/FanGroupHeader';
import { coolingFanAnchor, coolingGroupAnchor } from '../../../lib/pageAnchors';
import { useRevealForAnchors } from '../../../search/scroll';
import { COOLING_FAN_INTENT_MS, onCoolingFanRequested, takeCoolingFan } from '../../../lib/coolingFanIntent';
import { ServiceRequired } from '../../../components/views/ServiceRequired';
import { ThermalGuardPanel } from './page/ThermalGuardPanel';
import { hazardMessages, isManagedCurve, latestError, newGuardError, type GuardErrorState } from './page/guardUtils';
import { FanCard, type FanBulkSelection, type FanCardHubMode } from './page/FanCard';
import { CurveCard } from './page/CurveEditor';
import { CurveSelector } from './page/CurveSelector';
import { fanDeviceGroupName, MOTHERBOARD_BLOCK_ID, blockIdOf } from './page/deviceGroupName';
import { useSystemSpecs } from '../../../hooks/useSystemSpecs';
import { COOLING_MODES, isCoolingModeKey, type CoolingModeKey } from './page/coolingModes';
import { loadCoolingCache, saveCoolingCache } from './coolingCache';
import { resolveCpuTempSensor, defaultCurveSourceId } from '../../../lib/tempSensorResolver';
import { curveDefsFromApi, curveDefToApi, MAX_CURVES, newCurve, type CurveDef, type FanState } from '../../../types/cooling';
import { ImportDialog, availableImportSources } from '../../../components/common/ImportCenter/ImportDialog';
import { setFanSpeedBounded } from './boundedFanWrite';
import styles from './CoolingPage.module.scss';

/**
 * Cooling tab composer. State + transactional handlers live here; rendering is
 * delegated to a pinned CurveCard (the selected curve's editor + graph, with
 * the curve-selector buttons nested inside it) and FanCard (the fan grid).
 * Selecting a curve drives the hero card and highlights the fans bound to it;
 * fans bind to a curve through each fan card's mode dropdown.
 */

const CoolingCase3D = lazy(() => import('./case3d/CoolingCase3D').then(m => ({ default: m.CoolingCase3D })));

// Fills the setup record's case layout through an invisible Build when it is missing or out of date.
const CoolingAutoResolve = lazy(() => import('./case3d/CoolingAutoResolve').then(m => ({ default: m.CoolingAutoResolve })));

const FAN_PANE_ID = 'cooling-fan-pane';
const VIEW_2D = '2d' as const;
const VIEW_3D = '3d' as const;

interface CoolingViewProps {
  serviceOnline: boolean;
  serviceState: ServiceState;
  connectionState?: ConnectionState;
  activeProfileId?: string;
  /** Host OS from /ping, as the lighting page takes it. Empty until the ping resolves, which keeps a Windows-only entry from flashing in on other hosts. */
  platform?: string;
}

/** Field groups an entry can touch. Undo and redo restore only the groups the entry recorded, so an edit made elsewhere since is never reverted by an unrelated entry. */
type HistoryGroup = 'config' | 'offsets' | 'flags' | 'names' | 'layout' | 'mount' | 'rail' | 'eye';
const AIRFLOW_GROUPS: readonly HistoryGroup[] = ['layout', 'mount'];
/** No group named means the curve configuration. */
const entryGroups = (groups: HistoryGroup[]): HistoryGroup[] => (groups.length > 0 ? groups : ['config']);

/** The whole cooling configuration the page can change, captured in full; `touched` says which parts this entry restores.
 *  config: curve library, what drives each fan, manual duties, active mode. One stack covers the page because,
 *  unlike lighting, there is no separate modal editor with its own history. */
interface CoolingHistorySnapshot {
  curves: CurveDef[];
  fanStates: Record<string, FanState>;
  manualSpeeds: Record<string, number>;
  offsets: Record<string, number>;
  mode: CoolingModeKey | null;
  /** Per fan: the pin, Nexus Control and role switches. */
  flags: Record<string, FanFlags>;
  names: NameState;
  /** Page-level edits, held by refs the page assigns below the state they read. */
  extras: HistoryExtras;
  touched: HistoryGroup[];
  /** Fans (device blocks for names, fan slots for the layout) the entry is about; the groups it records restore only these, and a control toggle's config restore covers only these fans' curve membership and duty. Null means every one. */
  ids: string[] | null;
  /** The rail as it should read when this entry is applied. A rail that has moved on since is left alone, not reverted. */
  railAfter?: { groups: DeviceGroup[]; order: string[] };
}

interface FanFlags { pinned: boolean; controlled: boolean; role: FanRole }

/** Whether each fan and each device block carries a user rename, and the name it shows. */
interface NameState {
  fans: Record<string, { name: string; renamed: boolean }>;
  blocks: Record<string, { name: string | null | undefined; renamed: boolean }>;
}

/** The Airflow view's layout and radiator mount (null / undefined while unloaded, which restores nothing), the fan rail's order and groups, and the eye. */
interface HistoryExtras {
  layout: AirflowHistoryApi['layout'];
  radiatorMount: string | null | undefined;
  fanOrder: string[];
  fanGroups: DeviceGroup[];
  showUncontrolled: boolean;
}

const CALIBRATE_HINT_ID = 'cooling-calibrate';
const CALIBRATE_HINT_SELECTOR = `[data-coachmark="${CALIBRATE_HINT_ID}"]`;
const UNRESPONSIVE_HINT_ID = 'cooling-unresponsive';
const UNRESPONSIVE_HINT_SELECTOR = `[data-coachmark="${UNRESPONSIVE_HINT_ID}"]`;
const HIDDEN_FANS_HINT_ID = 'cooling-hidden-fans';
const HIDDEN_FANS_HINT_SELECTOR = UNRESPONSIVE_HINT_SELECTOR;

// Module scope so the history survives CoolingPage's unmount on navigation.
// Session-only; assumes one mounted CoolingPage, as the lighting page does.
let coolingHistoryStacks: { undo: CoolingHistorySnapshot[]; redo: CoolingHistorySnapshot[] } | null = null;
// The profile the stored history belongs to; null until a page has mounted.
let historyProfile: string | null = null;
export const resetCoolingHistoryForTests = () => { coolingHistoryStacks = null; historyProfile = null; };
/** Whether the airflow reads an entry needs have answered. A failed read counts as answered: its entry is then popped and its airflow part skipped, rather than blocking the stack. */
const airflowReady = (air: AirflowHistoryApi | null, touched: HistoryGroup[]) => (
  !touched.some(g => AIRFLOW_GROUPS.includes(g)) || !!air?.settled
);
const historyTouchesAirflow = () => !!coolingHistoryStacks && [...coolingHistoryStacks.undo, ...coolingHistoryStacks.redo].some(e => e.touched.some(g => AIRFLOW_GROUPS.includes(g)));
const coolingHistoryListeners = new Set<() => void>();
const coolingHistoryStore = {
  read: () => coolingHistoryStacks,
  write: (s: { undo: CoolingHistorySnapshot[]; redo: CoolingHistorySnapshot[] }) => {
    if (coolingHistoryStacks === s) return;
    coolingHistoryStacks = s;
    coolingHistoryListeners.forEach(fn => fn());
  },
  subscribe: (fn: () => void) => { coolingHistoryListeners.add(fn); return () => { coolingHistoryListeners.delete(fn); }; },
};

// Swapped in for the curve editor's mutating callbacks while it is inert.
// `pointer-events: none` stops the mouse; a keyboard user still reaches the
// controls, so this is what actually keeps the edit from landing.
const noopCurveEdit = () => {};

/** The rail's select rule: a fan the user can drive and see as a card. */
const isSelectableFan = (c: FanChannel) => !(c.readOnly ?? false)
  && c.classification !== 'Fixed'
  && c.controlled !== false;

/** The fans a preset retargets (skipping pinned ones), or with `includePinned` the ones Off hands back. */
const presetReach = (channels: readonly FanChannel[], includePinned = false): Set<string> => new Set(channels
  .filter(ch => (includePinned || !ch.pinned) && ch.controlled !== false && !ch.readOnly
    && ch.classification !== 'Fixed')
  .map(ch => ch.id));

export function CoolingPage({ serviceOnline, serviceState, connectionState, activeProfileId, platform = '' }: CoolingViewProps) {
  const { t, language } = useTranslation();
  const toast = useToastSafe();
  const recovery = useFirmwareRecoveryFlow(serviceOnline);
  const thermalGuard = useThermalGuard(serviceOnline);
  const { save: saveCurveBody, error: saveError } = useCurveSave();
  // A fan write the service refused or could not take (null, or busy), shown where the other cooling errors show.
  // It stays until the next write for a fan replaces it: realtime pushes move the duty continuously and must not retire it.
  const [fanWriteError, setFanWriteError] = useState<GuardErrorState | null>(null);
  const fanWriteSeqRef = useRef<Record<string, number>>({});
  /** Starts a write for a fan; its result counts only while no newer write for the same fan has started. */
  const beginFanWrite = useCallback((fanId: string) => {
    const seq = (fanWriteSeqRef.current[fanId] ?? 0) + 1;
    fanWriteSeqRef.current[fanId] = seq;
    const finish = (res: unknown): boolean => {
      const ok = !!res && !(res as { error?: boolean }).error;
      if (fanWriteSeqRef.current[fanId] !== seq) return ok;
      setFanWriteError(ok ? null : newGuardError(t('cooling.fan.error.write')));
      return ok;
    };
    /** False once a newer write for the fan has started, so a superseded refusal undoes nothing. */
    finish.isCurrent = () => fanWriteSeqRef.current[fanId] === seq;
    return finish;
  }, [t]);
  const hazardByFan = useMemo(() => hazardMessages(thermalGuard.guard?.hazards, t), [thermalGuard.guard?.hazards, t]);
  const guardPanel = (
    <ThermalGuardPanel
      guard={thermalGuard.guard}
      onUndo={() => { void thermalGuard.undo(); }}
      onKeep={() => { void thermalGuard.keep(); }}
      onRestore={() => { void thermalGuard.restore(); }}
      restoring={thermalGuard.restoring}
      error={latestError(saveError, thermalGuard.error, fanWriteError)}
    />
  );
  const recoveryBanner = (
    <FirmwareRecoveryBanner item={recovery.item} status={recovery.status} startedType={recovery.startedType} onRecover={recovery.request} onChoose={recovery.requestChoose} />
  );
  // Seed every primary slice from localStorage so subsequent visits to this
  // route paint cards immediately instead of flashing an empty fan list for
  // the duration of the /cooling/fans+curves+sources+profiles round-trip.
  // First-ever visit returns EMPTY (nothing cached yet); the live fetch
  // then populates and writes back. See coolingCache.ts for the contract.
  const cachedSeed = useMemo(() => loadCoolingCache(), []);
  const [channels, setChannels] = useState<FanChannel[]>(() => cachedSeed.channels);
  const [sources, setSources] = useState<TemperatureSource[]>(() => cachedSeed.sources);
  const [curves, setCurves] = useState<CurveDef[]>(() => cachedSeed.curves);
  const [fanStates, setFanStates] = useState<Record<string, FanState>>(() => cachedSeed.fanStates);
  const [calibrationResults, setCalibrationResults] = useState<FanCalibration[] | null>(null);
  // Seeded from the cache so the active preset tab on the header doesn't
  // flash unselected on every revisit. The live fetch refreshes it.
  const [activeMode, setActiveMode] = useState<CoolingModeKey | null>(() => cachedSeed.activeMode);
  // Per-hub live cooling mode keyed by FanChannel.deviceId (e.g.
  // 'np50:1A2B3C', 'minihub:XYZ'). NP50 can report its own mode; MiniHub
  // can't, so we cache what we last set. Drives the per-fan dropdown
  // display and the auto-switch behaviour when the user picks BIOS / FW /
  // Manual on any one fan of a hub. Seeded from the same persistent
  // cache so the per-fan dropdowns don't blink to a default on visit.
  const [hubModes, setHubModes] = useState<Record<string, FanCardHubMode>>(() => cachedSeed.hubModes);
  // The hub-mode polls below skip while this page's own hub write is fresh,
  // so a read already in flight cannot put the pre-switch mode back.
  const hubModeLockUntilRef = useRef(0);
  const writeHubMode = useCallback((deviceId: string, kind: FanCardHubMode) => {
    hubModeLockUntilRef.current = Date.now() + 4000;
    setHubModes(prev => ({ ...prev, [deviceId]: kind }));
  }, []);
  // Per-group collapse state for the fan grid, persisted across restarts. Keyed
  // by rail block id (a device id or the board's synthetic one), by user-group
  // id. Every group starts expanded.
  const [collapsedFanGroups, setCollapsedFanGroups] = usePersistentState<string[]>('cooling.collapsedFanGroups', []);
  const railSearch = useRailSearch();
  const [fansCollapsed, setFansCollapsed] = usePersistentState('nexus.cooling.fansCollapsed', false);
  const fansFocus = usePaneToggleFocus();
  // A jump to a fan group opens the column first when it is collapsed.
  useRevealForAnchors(id => id.startsWith('cooling-group:'), () => setFansCollapsed(false));
  // A search opens every group, so a match is never folded away.
  const isFanGroupCollapsed = (key: string) => !railSearch.active && collapsedFanGroups.includes(key);
  const toggleFanGroup = (key: string) =>
    setCollapsedFanGroups(prev => prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]);
  const activeCoolingProfileRef = useRef('');
  // After an optimistic preset change (user click or Off-guard) we lock the
  // displayed preset for a short window so a stale `/cooling/profiles` poll or
  // refetch doesn't snap the UI back to the prior value mid-transition.
  const presetLockUntilRef = useRef(0);
  // While the user is actively editing a curve (dragging a point, nudging a
  // slider) the service echoes our own save back on the `cooling` topic; a
  // refetch mid-gesture would clobber the in-progress edit. Bump this on every
  // curve edit and ignore topic-echo refreshes until it lapses.
  const curveEditLockUntilRef = useRef(0);

  // Optimistic calibration lock: the server flag arrives via the cooling
  // broadcast, but the user needs the fan rail dimmed + locked the instant
  // they click Calibrate - not a broadcast round-trip later. The local flag
  // bridges that gap and hands off to the server flag (or expires after 10 s
  // if the start never confirms, so a failed start can't wedge the page).
  const [calStarting, setCalStarting] = useState(false);
  const [calConfirmOpen, setCalConfirmOpen] = useState(false);
  const serverCalibrating = serviceState.cooling?.calibrating ?? false;
  const calibrating = serverCalibrating || calStarting;
  // The calibration progress and results live in the fan column, so a run opens it.
  const calibrationVisible = calibrating || calibrationResults !== null;
  useEffect(() => {
    if (calibrationVisible) setFansCollapsed(false);
  }, [calibrationVisible, setFansCollapsed]);
  useEffect(() => {
    if (!calStarting) return;
    if (serverCalibrating) { setCalStarting(false); return; }
    const id = setTimeout(() => setCalStarting(false), 10_000);
    return () => clearTimeout(id);
  }, [calStarting, serverCalibrating]);

  const realtimeData = useCoolingRealtime(serviceOnline);
  const curveCalcs = useCoolingCurves(serviceOnline);
  const sensors = useSensors(serviceOnline);
  const { settings, update: updateUi } = useUiSettings();
  const cpuTemp = resolveCpuTempSensor(sensors.cpu, settings.preferredCpuTempSensorId);

  const simpleDashboard = settings.coolingDashboardMode === 'simple';
  // Off / simple / advanced live behind the first tab (see modeTabs). The
  // popover anchors on the tab row, which is why the ref sits on the element
  // wrapping the header rather than on the tab itself.
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const modeMenuAnchorRef = useRef<HTMLDivElement | null>(null);
  const closeModeMenu = useCallback(() => setModeMenuOpen(false), []);
  const setDashboardMode = useCallback((next: 'simple' | 'advanced') => {
    updateUi({ coolingDashboardMode: next });
  }, [updateUi]);

  // The curve whose graph + editor the hero card shows; a row of buttons inside
  // the card selects it. Selecting also highlights the fans bound to it. Seeded
  // from the cached curves so a revisit paints the hero card immediately.
  const [selectedCurveId, setSelectedCurveId] = usePersistentState<string | null>(
    'nexus.cooling.selectedCurve', cachedSeed.curves[0]?.id ?? null);

  const refreshCoolingConfig = useCallback(async () => {
    if (!serviceOnline) return;
    const [fans, temps, saved, profiles] = await Promise.all([
      fetchFanChannels(),
      fetchTemperatureSources(),
      fetchCurves(),
      fetchProfiles(),
    ]);

    if (profiles?.active) {
      // Honour the optimistic-lock window: if the user just changed the preset
      // locally, ignore stale server values until the lock expires.
      if (Date.now() < presetLockUntilRef.current) {
        // Skip - locally-set preset wins for another beat.
      } else {
        activeCoolingProfileRef.current = profiles.active;
        if (isCoolingModeKey(profiles.active)) setActiveMode(profiles.active);
      }
    }

    if (fans?.channels) setChannels(fans.channels);
    if (fans) setFanGroupsState(fans.groups ?? []);

    // fanStates joins the fan list with the curve outputs, so it can only be
    // rebuilt when BOTH fetches land - fetchService returns null on any non-2xx.
    // Rebuilding from a null curves response drops every curve and binding, and
    // the next edit persists that empty set back to the service, wiping the
    // presets. An empty curves array is a legitimate state and still rebuilds.
    if (fans?.channels && saved?.curves) {
      const restored: Record<string, FanState> = {};
      for (const ch of fans.channels) {
        if (ch.mode === 'Manual') {
          restored[ch.id] = { softwareControl: true, curveId: null };
        }
      }

      setCurves(curveDefsFromApi(saved));
      for (const c of saved.curves) {
        for (const out of c.outputs ?? []) {
          restored[out.id] = { softwareControl: true, curveId: c.id };
        }
      }

      setFanStates(restored);
    }
    if (temps?.sources) setSources(temps.sources);
  }, [serviceOnline]);

  // Persist the cached slices on every change so the next visit to this
  // route paints from the last-good snapshot. JSON.stringify + a single
  // localStorage write per slice change is sub-ms - no debounce needed
  // since these slices only mutate on real events (refresh, user edit,
  // profile switch, hot-plug).
  useEffect(() => {
    saveCoolingCache({ channels, curves, sources, fanStates, activeMode, hubModes });
  }, [channels, curves, sources, fanStates, activeMode, hubModes]);

  // Re-runs on profile switch so the curves/fan assignments reflect the new
  // profile's persisted config.
  useEffect(() => {
    refreshCoolingConfig();
  }, [refreshCoolingConfig, activeProfileId]);

  // Seed hubModes from whatever the NP50 hub currently reports. Only NP50
  // exposes a read endpoint for its cooling mode; MiniHub stays at 'software'
  // until the user picks BIOS on one of its fans, which is the same default
  // assumption the curve engine makes anyway. Re-runs when an NP50 fan
  // appears so a hot-plug doesn't leave the dropdown blank.
  const hasNp50Fan = useMemo(
    () => channels.some(c => c.deviceId?.startsWith('np50:')),
    [channels],
  );
  useEffect(() => {
    if (!serviceOnline || !hasNp50Fan) return;
    let cancelled = false;
    (async () => {
      const state = await getNp50ConnectionState();
      if (cancelled || !state?.deviceId) return;
      const kind = np50HubModeFromName(state.coolingMode);
      if (!kind) return;
      setHubModes(prev => ({ ...prev, [state.deviceId]: kind }));
    })();
    return () => { cancelled = true; };
  }, [serviceOnline, hasNp50Fan]);

  // Poll the Q-series cooler's reported control mode (Software/Motherboard/
  // Firmware) on the NP50 poll's cadence, so its fan cards follow a hand-back
  // the service makes on its own - the last curve unbound, a cooling reset, a
  // profile switch - not just the modes this page sets.
  const hasQSeriesPump = useMemo(
    () => channels.some(c => c.deviceId?.startsWith('qseries:')),
    [channels],
  );
  useEffect(() => {
    if (!serviceOnline || !hasQSeriesPump) return;
    let cancelled = false;
    const tick = async () => {
      const s = await getQSeriesState();
      if (cancelled || !s?.connected || !s.deviceId) return;
      if (Date.now() < hubModeLockUntilRef.current) return;
      const kind = s.controlMode === QSERIES_MODE_SOFTWARE ? 'software'
        : s.controlMode === QSERIES_MODE_FIRMWARE ? 'firmware'
        : 'motherboard';
      setHubModes(prev => prev[s.deviceId] === kind ? prev : { ...prev, [s.deviceId]: kind });
    };
    void tick();
    const id = window.setInterval(tick, 3000);
    return () => { cancelled = true; window.clearInterval(id); };
  }, [serviceOnline, hasQSeriesPump]);

  useEffect(() => subscribeControlSync(event => {
    if (event.domain !== 'cooling') return;
    const next = event.activePreset ?? event.activeProfile;
    if (next) {
      activeCoolingProfileRef.current = next;
      if (isCoolingModeKey(next)) setActiveMode(next);
    }
    refreshCoolingConfig();
  }), [refreshCoolingConfig]);

  // Cross-window profile detection: every profile switch broadcasts on the
  // `prefs` topic, so we refetch the active profile when the topic fires
  // instead of polling fetchProfiles() every second. The preset/curve-edit
  // lock gates still apply so a mid-transition push from our own mutation
  // doesn't repaint stale state.
  useTopicCallback('prefs', serviceOnline, () => {
    if (Date.now() < presetLockUntilRef.current) return;
    if (Date.now() < curveEditLockUntilRef.current) return;
    void (async () => {
      const profiles = await fetchProfiles();
      const next = profiles?.active ?? '';
      if (!next || next === activeCoolingProfileRef.current) return;
      activeCoolingProfileRef.current = next;
      refreshCoolingConfig();
    })();
  });

  // Anything that mutates the cooling config (per-fan Manual / BIOS, curve
  // edits, dropdown bind, preset apply) lands a "cooling" topic push from the
  // service. The widget already listens on this topic; the main view needs
  // the same wiring or the preset chip stays selected on Silent/Balanced/
  // Turbo even after the backend has derived ActivePreset=custom from the
  // per-fan change. The preset + curve-edit lock gates guard against
  // optimistic-update races (e.g. a point drag bouncing back mid-gesture).
  useTopicCallback('cooling', serviceOnline, () => {
    if (Date.now() < presetLockUntilRef.current) return;
    if (Date.now() < curveEditLockUntilRef.current) return;
    refreshCoolingConfig();
  });

  // Keep the curve sources' temperature values live so the select labels and
  // the graph's temperature dot track real-time sensor readings. The
  // `cooling-curves` topic streams inputTemperature per active curve at ~1 Hz,
  // so we merge those readings into the existing sources list instead of
  // refetching /cooling/sources every second. Sources that aren't driving any
  // curve keep their last-fetched value until a mutation triggers a refresh.
  useEffect(() => {
    if (!curveCalcs?.calculations?.length) return;
    setSources(prev => {
      if (prev.length === 0) return prev;
      const updates = new Map<string, number>();
      for (const calc of curveCalcs.calculations) {
        if (calc.inputSensorId && Number.isFinite(calc.inputTemperature)) {
          updates.set(calc.inputSensorId, calc.inputTemperature);
        }
      }
      if (updates.size === 0) return prev;
      let changed = false;
      const next = prev.map(s => {
        const v = updates.get(s.id);
        if (v == null || v === s.value) return s;
        changed = true;
        return { ...s, value: v };
      });
      return changed ? next : prev;
    });
  }, [curveCalcs]);

  // Poll the NP50 connection-state endpoint on a coarse cadence (~3 s) so
  // FanCard's hubMode prop reflects whatever the hub is actually in. Single
  // hub for now; once the service supports multiple, this becomes a fan-out
  // over each connected NP50. MiniHub has no read-back command - we cache
  // hubModes locally on PUT instead.
  useEffect(() => {
    if (!serviceOnline) return;
    let cancelled = false;
    const tick = async () => {
      const conn = await getNp50ConnectionState();
      if (cancelled || !conn || !conn.connected || !conn.deviceId) return;
      if (Date.now() < hubModeLockUntilRef.current) return;
      const kind = np50HubModeFromName(conn.coolingMode);
      if (!kind) return;
      setHubModes(prev => prev[conn.deviceId] === kind ? prev : { ...prev, [conn.deviceId]: kind });
    };
    void tick();
    const id = window.setInterval(tick, 3000);
    return () => { cancelled = true; window.clearInterval(id); };
  }, [serviceOnline]);

  useEffect(() => {
    if (!realtimeData?.coolingComponents) return;
    const map = new Map<string, { rpm: number; speed: number }>();
    for (const comp of realtimeData.coolingComponents)
      for (const dev of comp.devices)
        map.set(dev.id, { rpm: dev.rpm ?? 0, speed: dev.speed ?? 0 });
    setChannels(prev => prev.map(ch => {
      const live = map.get(ch.id);
      return live ? { ...ch, rpm: live.rpm, dutyPercent: live.speed } : ch;
    }));
  }, [realtimeData]);

  // Show calibration results ONLY on a fresh running -> complete transition
  // observed during this mount. Without the running-prev guard, navigating
  // back to the cooling view after a previous calibration would re-display
  // the persisted "complete" result every time. Calibration results are
  // transient feedback; they live on screen between calibration end and
  // either user dismiss or first navigation away.
  const prevCalStateRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    const cur = serviceState.cooling?.calibrationState;
    if (cur === 'complete' && prevCalStateRef.current === 'running') {
      fetchFanChannels().then(fans => { if (fans?.channels) setChannels(fans.channels); });
      fetchCalibrationResults().then(r => { if (r?.calibrations) setCalibrationResults(r.calibrations); });
    }
    prevCalStateRef.current = cur;
  }, [serviceState.cooling?.calibrationState]);

  // ── Handlers ──────────────────────────────────────────────────────────────

  // ── Saved presets ─────────────────────────────────────────────────────────
  // Live write-through, matching the lighting page: there is no Save button, so
  // every configuration change re-captures into whichever preset is loaded.
  const [presets, setPresets] = useState<CoolingPreset[]>([]);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const activePresetIdRef = useRef<string | null>(null);
  useEffect(() => { activePresetIdRef.current = activePresetId; }, [activePresetId]);

  const loadPresets = useCallback(async () => {
    const res = await fetchCoolingPresets();
    if (!res) return;
    setPresets(res.presets);
    setActivePresetId(res.activeId);
  }, []);

  useEffect(() => {
    if (!serviceOnline) return;
    void loadPresets();
  }, [serviceOnline, loadPresets]);

  // ── Undo / redo ───────────────────────────────────────────────────────────
  // Latest-value refs so a snapshot taken inside a callback reads current
  // state rather than the closure's.
  const curvesRef = useRef(curves);
  const fanStatesRef = useRef(fanStates);
  const channelsRef = useRef(channels);
  const activeModeRef = useRef(activeMode);
  useEffect(() => { curvesRef.current = curves; }, [curves]);
  useEffect(() => { fanStatesRef.current = fanStates; }, [fanStates]);
  useEffect(() => { channelsRef.current = channels; }, [channels]);
  useEffect(() => { activeModeRef.current = activeMode; }, [activeMode]);

  const extrasRef = useRef<() => HistoryExtras>(() => ({ layout: null, radiatorMount: undefined, fanOrder: [], fanGroups: [], showUncontrolled: true }));
  const applyExtrasRef = useRef<(snap: CoolingHistorySnapshot) => Promise<void>>(async () => {});
  const railPendingRef = useRef<CoolingHistorySnapshot | null>(null);
  // A press that had to wait for the airflow state; any later edit cancels it, so it never undoes work made after the press.
  const retryHistoryRef = useRef<'undo' | 'redo' | null>(null);
  // The airflow state lives in AirflowHost; it mounts once the view is shown (or an entry needs it) and stays for the page's life.
  const airflowRef = useRef<AirflowHistoryApi | null>(null);
  const [airflowWanted, setAirflowWanted] = useState(() => settings.coolingView3d || historyTouchesAirflow());

  const captureHistory = useCallback((touched: HistoryGroup[] = [], ids: string[] | null = null): CoolingHistorySnapshot => {
    const manualSpeeds: Record<string, number> = {};
    const offsets: Record<string, number> = {};
    const flags: Record<string, FanFlags> = {};
    const names: NameState = { fans: {}, blocks: {} };
    for (const ch of channelsRef.current) {
      names.fans[ch.id] = { name: ch.name, renamed: ch.originalName != null };
      const block = blockIdOf(ch);
      if (!(block in names.blocks)) names.blocks[block] = { name: ch.deviceName, renamed: block === MOTHERBOARD_BLOCK_ID ? !!ch.deviceName : ch.originalDeviceName != null };
      flags[ch.id] = { pinned: ch.pinned === true, controlled: ch.controlled !== false, role: ch.role ?? 'none' };
      if (fanStatesRef.current[ch.id]?.softwareControl && !fanStatesRef.current[ch.id]?.curveId) {
        manualSpeeds[ch.id] = ch.dutyPercent ?? 0;
      }
      if (ch.offset) offsets[ch.id] = ch.offset;
    }
    return {
      // Deep-copied: a later point drag mutates the live curve objects, which
      // would otherwise rewrite the snapshot already on the stack.
      curves: structuredClone(curvesRef.current),
      fanStates: structuredClone(fanStatesRef.current),
      manualSpeeds,
      offsets,
      mode: activeModeRef.current,
      flags,
      names,
      extras: structuredClone(extrasRef.current()),
      touched,
      ids,
    };
  }, []);

  const pushCurvesRef = useRef<((d: CurveDef[], st: Record<string, FanState>) => Promise<unknown>) | null>(null);
  const saveActivePresetRef = useRef<(() => Promise<void>) | null>(null);

  const runExclusiveRef = useRef<ReturnType<typeof useUndoRedo<CoolingHistorySnapshot>>['runExclusive']>(async () => false);
  const pushHistoryRef = useRef<((s: CoolingHistorySnapshot) => void) | null>(null);
  const discardHistoryRef = useRef<((s: CoolingHistorySnapshot) => boolean) | null>(null);
  // Captures now and returns the push, so a change can be recorded only once it has happened.
  const prepareHistory = useCallback((groups: HistoryGroup[], ids: string[] | null): (() => void) => {
    retryHistoryRef.current = null;
    const touched = entryGroups(groups);
    if (touched.some(g => AIRFLOW_GROUPS.includes(g))) setAirflowWanted(true);
    const snap = captureHistory(touched, ids);
    return () => {
      // An entry that would capture an unloaded airflow state could restore nothing, and its redo would be empty.
      if (touched.includes('layout') && !snap.extras.layout) return;
      if (touched.includes('mount') && snap.extras.radiatorMount === undefined) return;
      if (touched.includes('rail')) railPendingRef.current = snap;
      pushHistoryRef.current?.(snap);
    };
  }, [captureHistory]);
  const recordHistory = useCallback((groups: HistoryGroup[], ids: string[] | null) => prepareHistory(groups, ids)(), [prepareHistory]);
  const pushHistory = useCallback((...groups: HistoryGroup[]) => recordHistory(groups, null), [recordHistory]);
  /** An entry about specific fans: undo and redo leave every other fan as it is. */
  const pushHistoryFor = useCallback((ids: string[], ...groups: HistoryGroup[]) => recordHistory(groups, ids), [recordHistory]);
  const pushHistoryGestureRef = useRef<((s: CoolingHistorySnapshot) => void) | null>(null);
  const pushHistoryGesture = useCallback(() => {
    retryHistoryRef.current = null;
    pushHistoryGestureRef.current?.(captureHistory(['config']));
  }, [captureHistory]);
  // Mode first (it rewrites assignments), then the curve library and
  // assignments the snapshot actually recorded, then the per-fan values.
  // Only the groups the entry touched are written, and only where they differ.
  const applyHistory = useCallback(async (snap: CoolingHistorySnapshot) => {
    const has = (g: HistoryGroup) => snap.touched.includes(g);
    const mine = (id: string) => !snap.ids || snap.ids.includes(id);
    // Raw writers only: a restore never records itself.
    if (has('flags')) {
      for (const ch of channelsRef.current) {
        const want = snap.flags[ch.id];
        if (!want || !mine(ch.id)) continue;
        if ((ch.pinned === true) !== want.pinned) await setFanPin(ch.id, want.pinned);
        if ((ch.controlled !== false) !== want.controlled) await setFanControlled(ch.id, want.controlled);
        if ((ch.role ?? 'none') !== want.role) await setFanRole(ch.id, want.role);
      }
    }
    if (has('names')) {
      for (const ch of channelsRef.current) {
        const want = snap.names.fans[ch.id];
        if (!want || !mine(ch.id)) continue;
        if (want.renamed !== (ch.originalName != null) || (want.renamed && want.name !== ch.name)) await renameFan(ch.id, want.renamed ? want.name : '');
      }
      const seen = new Set<string>();
      for (const ch of channelsRef.current) {
        const block = blockIdOf(ch);
        if (seen.has(block) || !mine(block)) continue;
        seen.add(block);
        const want = snap.names.blocks[block];
        if (!want) continue;
        const renamed = block === MOTHERBOARD_BLOCK_ID ? !!ch.deviceName : ch.originalDeviceName != null;
        if (want.renamed !== renamed || (want.renamed && want.name !== ch.deviceName)) await renameFan(block, want.renamed ? (want.name ?? '') : '');
      }
    }
    if (has('config')) {
      if (snap.mode && snap.mode !== activeModeRef.current) {
        setActiveMode(snap.mode);
        activeCoolingProfileRef.current = snap.mode;
        presetLockUntilRef.current = Date.now() + 1500;
        publishControlSync({ domain: 'cooling', activePreset: snap.mode });
        await applyProfile(snap.mode, 'undo');
      }
      if (snap.ids) {
        // A control toggle: only these fans' curve membership and manual duty come back, against the curves as they are now.
        const nextStates = { ...fanStatesRef.current };
        for (const id of snap.ids) {
          const was = snap.fanStates[id];
          if (was && (was.curveId === null || curvesRef.current.some(c => c.id === was.curveId))) nextStates[id] = was;
          else delete nextStates[id];
        }
        setFanStates(nextStates);
        await pushCurvesRef.current?.(curvesRef.current, nextStates);
        for (const id of snap.ids) {
          if (id in snap.manualSpeeds) await setFanSpeed(id, snap.manualSpeeds[id], { source: 'undo' });
        }
      } else {
        setCurves(snap.curves);
        setFanStates(snap.fanStates);
        await pushCurvesRef.current?.(snap.curves, snap.fanStates);
        for (const [fanId, duty] of Object.entries(snap.manualSpeeds)) {
          await setFanSpeed(fanId, duty, { source: 'undo' });
        }
      }
    }
    if (has('offsets')) {
      for (const ch of channelsRef.current) {
        if (!mine(ch.id)) continue;
        const want = snap.offsets[ch.id] ?? 0;
        if ((ch.offset ?? 0) !== want) await setFanOffset(ch.id, want);
      }
    }
    await applyExtrasRef.current(snap);
    await refreshCoolingConfig();
    void saveActivePresetRef.current?.();
  }, [refreshCoolingConfig]);

  // Restores run through the hook's runExclusive: while one runs, undo, redo and pushes are dropped and the toolbar buttons are disabled.

  const runHistory = useCallback(async (direction: 'undo' | 'redo') => {
    if (pendingSpeedWritesRef.current > 0) return;
    const stacks = coolingHistoryStore.read();
    const next = direction === 'undo' ? stacks?.undo.at(-1) : stacks?.redo.at(-1);
    if (!next) return;
    // An airflow entry popped before its reads answer would restore nothing and leave an empty redo, so it stays on the stack,
    // the load is started, and the press runs once the host reports it has settled.
    if (!airflowReady(airflowRef.current, next.touched)) {
      retryHistoryRef.current = direction;
      setAirflowWanted(true);
      return;
    }
    retryHistoryRef.current = null;
    await runExclusiveRef.current(async h => {
      // The entry that lands on the opposite stack must restore the same fans and groups and expect the rail this one restores to,
      // so it is built from the entry being popped.
      const leaving = (restored: CoolingHistorySnapshot): CoolingHistorySnapshot => ({
        ...captureHistory(restored.touched, restored.ids),
        railAfter: { groups: restored.extras.fanGroups, order: restored.extras.fanOrder },
      });
      const restored = direction === 'undo' ? h.undo(leaving) : h.redo(leaving);
      if (restored) await applyHistory(restored);
    });
  }, [captureHistory, applyHistory]);
  const handleUndo = useCallback(() => runHistory('undo'), [runHistory]);
  const handleRedo = useCallback(() => runHistory('redo'), [runHistory]);
  const runHistoryRef = useRef(runHistory);
  runHistoryRef.current = runHistory;
  const onAirflowSettled = useCallback(() => {
    const waiting = retryHistoryRef.current;
    retryHistoryRef.current = null;
    if (waiting) void runHistoryRef.current(waiting);
  }, []);

  const {
    push: pushHistorySnapshot,
    discard: discardHistorySnapshot,
    pushGesture: pushHistoryGestureSnapshot,
    endGesture: endHistoryGesture,
    runExclusive,
    busy: historyBusy,
    reset: resetHistory,
    canUndo,
    canRedo,
  } = useUndoRedo<CoolingHistorySnapshot>({
    maxDepth: 50,
    onUndo: handleUndo,
    onRedo: handleRedo,
    store: coolingHistoryStore,
    closeGesturesOnRelease: true,
  });
  runExclusiveRef.current = runExclusive;

  // History holds a profile's curves and fan state, so it does not carry across a profile switch.
  useEffect(() => {
    if (historyProfile !== null && historyProfile !== (activeProfileId ?? '')) resetHistory();
    historyProfile = activeProfileId ?? '';
  }, [activeProfileId, resetHistory]);
  pushHistoryRef.current = pushHistorySnapshot;
  discardHistoryRef.current = discardHistorySnapshot;
  pushHistoryGestureRef.current = pushHistoryGestureSnapshot;

  // Fired after any change the preset stores. The service captures live state,
  // so this needs no payload - and it is a no-op when no preset is loaded.
  const saveActivePreset = useCallback(async () => {
    const id = activePresetIdRef.current;
    if (!id) return;
    await updateCoolingPreset(id, { saveCurrent: true });
  }, []);
  saveActivePresetRef.current = saveActivePreset;

  const handlePresetLoad = useCallback(async (id: string) => {
    setActivePresetId(id);
    await activateCoolingPreset(id);
    await refreshCoolingConfig();
    await loadPresets();
  }, [refreshCoolingConfig, loadPresets]);

  const handlePresetCreate = useCallback(async (name: string, opts: { fresh: boolean }) => {
    const res = await createCoolingPreset(name, opts.fresh);
    if (!res || res.error) {
      return { error: true, msg: res?.msg };
    }
    await loadPresets();
    return { error: false };
  }, [loadPresets]);

  const handlePresetLoadWithHistory = useCallback(async (id: string) => {
    pushHistory('config', 'offsets');
    await handlePresetLoad(id);
  }, [pushHistory, handlePresetLoad]);

  const handlePresetRename = useCallback(async (id: string, name: string) => {
    await updateCoolingPreset(id, { name });
    await loadPresets();
  }, [loadPresets]);

  const handlePresetDelete = useCallback(async (id: string) => {
    await deleteCoolingPreset(id);
    await loadPresets();
  }, [loadPresets]);

  const pushCurves = useCallback((defs: CurveDef[], states: Record<string, FanState>) => {
    const apiCurves = defs.map(c => curveDefToApi(
      c,
      Object.entries(states).filter(([, st]) => st.curveId === c.id).map(([fanId]) => ({ id: fanId, type: 'Fan' })),
    ));
    return saveCurveBody({ globalSpeedModifier: 1, curves: apiCurves })
      .then(res => { void saveActivePreset(); return res; });
  }, [saveActivePreset, saveCurveBody]);
  pushCurvesRef.current = pushCurves;

  // Issue rule: when cooling is Off, the user changing any fan setting other
  // than reverting to BIOS Control snaps the active tab to Custom. We do the
  // tab switch first so the curve writes that follow land in the right
  // preset state, then refetch via the WebSocket "cooling" push that the
  // service emits after applyProfile.
  const exitOffToCustomIfNeeded = useCallback(async (): Promise<boolean> => {
    if (activeCoolingProfileRef.current !== 'off') return false;
    setActiveMode('custom');
    activeCoolingProfileRef.current = 'custom';
    presetLockUntilRef.current = Date.now() + 1500;
    publishControlSync({ domain: 'cooling', activePreset: 'custom' });
    await applyProfile('custom', 'exit-off');
    return true;
  }, []);

  // The change that made the Off tab snap to Custom was refused, so the tab goes back to Off.
  const revertExitOff = useCallback(async () => {
    setActiveMode('off');
    activeCoolingProfileRef.current = 'off';
    presetLockUntilRef.current = Date.now() + 1500;
    publishControlSync({ domain: 'cooling', activePreset: 'off' });
    await applyProfile('off', 'undo');
  }, []);

  const handleModeChange = useCallback(async (key: string) => {
    if (!isCoolingModeKey(key)) return;
    // Pressing a preset (header tab or a Silent/Balanced/Turbo curve button)
    // also shows that preset's curve in the hero graph.
    const presetCurve = curves.find(c => c.preset === key);
    if (presetCurve) setSelectedCurveId(presetCurve.id);
    if (key === activeMode) return;
    pushHistory();
    setActiveMode(key);
    activeCoolingProfileRef.current = key;
    presetLockUntilRef.current = Date.now() + 1500;
    publishControlSync({ domain: 'cooling', activePreset: key });
    await applyProfile(key);
    refreshCoolingConfig();
    void saveActivePreset();
  }, [activeMode, curves, refreshCoolingConfig, setSelectedCurveId, saveActivePreset, pushHistory]);

  const toggleSoftwareControl = useCallback(async (fanId: string, enabled: boolean) => {
    // Captured now, recorded only once the service has taken the change.
    const record = prepareHistory([], null);
    const finish = beginFanWrite(fanId);
    if (enabled) {
      // Enabling software control is a non-BIOS user change; honour the Off-guard.
      const switched = await exitOffToCustomIfNeeded();
      const nextStates = { ...fanStates, [fanId]: { softwareControl: true, curveId: null } };
      setFanStates(nextStates);
      // A refused write leaves the fan on BIOS control, so the card goes back and nothing is recorded.
      if (finish(await setFanSpeed(fanId, 50, { source: 'seed', target: 'manual' }))) {
        record();
      } else {
        setFanStates(prev => { const next = { ...prev }; delete next[fanId]; return next; });
        if (switched && finish.isCurrent()) await revertExitOff();
      }
    } else {
      // Disabling software control means BIOS Control - allowed in Off, no tab switch.
      // The card changes only once the service has released the fan: until then it still holds the manual speed.
      if (finish(await releaseFanAuto(fanId))) {
        record();
        const nextStates = { ...fanStates };
        delete nextStates[fanId];
        setFanStates(nextStates);
        await pushCurves(curves, nextStates);
      }
    }
    const fans = await fetchFanChannels();
    if (fans?.channels) setChannels(fans.channels);
  }, [fanStates, curves, pushCurves, exitOffToCustomIfNeeded, revertExitOff, prepareHistory, beginFanWrite]);

  const assignCurve = useCallback(async (fanId: string, curveId: string | null) => {
    pushHistory();
    if (curveId !== null) await exitOffToCustomIfNeeded();
    setFanStates(prev => ({ ...prev, [fanId]: { ...prev[fanId], curveId } }));
    await pushCurves(curves, { ...fanStates, [fanId]: { ...fanStates[fanId], curveId } });
  }, [fanStates, curves, pushCurves, exitOffToCustomIfNeeded, pushHistory]);

  /**
   * One duty bar drag. Its entry is pushed at release, scoped to the fan, so history order follows the gestures.
   * When every write of the drag is refused the entry is discarded again (if still newest) and an Off tab the drag moved to Custom goes back.
   */
  type SpeedDrag = {
    snap: CoolingHistorySnapshot; pending: number; accepted: boolean; ended: boolean; settled: boolean;
    switched: boolean; last: { isCurrent: () => boolean } | null;
  };
  const speedDragsRef = useRef<Record<string, SpeedDrag>>({});
  // Drags with writes in flight: undo and redo wait for them, so a restore never races a drag's own write.
  const pendingSpeedWritesRef = useRef(0);
  const [pendingSpeedWrites, setPendingSpeedWrites] = useState(0);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  const settleSpeedDrag = useCallback(async (g: SpeedDrag) => {
    if (!g.ended || g.pending > 0 || g.settled) return;
    g.settled = true;
    if (g.accepted) return;
    if (!mountedRef.current) {
      // No hook of this instance is left to discard, so the stored entry is dropped here (a remounted hook adopts the change) and the Off tab still goes back.
      const s = coolingHistoryStore.read();
      if (!s || s.undo.at(-1) !== g.snap) return;
      coolingHistoryStore.write({ undo: s.undo.slice(0, -1), redo: s.redo });
      if (g.switched && g.last?.isCurrent() && activeCoolingProfileRef.current === 'custom') await revertExitOff().catch(() => {});
      return;
    }
    // Only a drag whose entry is still the newest (no later edit, undo or redo) gives the Off tab back.
    if (!discardHistoryRef.current?.(g.snap)) return;
    if (g.switched && g.last?.isCurrent() && activeCoolingProfileRef.current === 'custom') {
      await revertExitOff().catch(() => {});
    }
  }, [revertExitOff]);
  const beginSpeedStep = useCallback((id: string): SpeedDrag => {
    let g = speedDragsRef.current[id];
    if (!g || g.ended) {
      retryHistoryRef.current = null;
      g = {
        snap: captureHistory(['config'], [id]), pending: 0, accepted: false, ended: false, settled: false,
        switched: false, last: null,
      };
      speedDragsRef.current[id] = g;
    }
    g.pending += 1;
    pendingSpeedWritesRef.current += 1;
    setPendingSpeedWrites(pendingSpeedWritesRef.current);
    return g;
  }, [captureHistory]);
  const endSpeedDrag = useCallback((id: string) => {
    const g = speedDragsRef.current[id];
    if (!g || g.ended) return;
    g.ended = true;
    pushHistoryRef.current?.(g.snap);
    void settleSpeedDrag(g);
  }, [settleSpeedDrag]);

  // A duty bar drag calls this repeatedly; the steps share one entry until the card reports the release.
  const handleSpeedChange = useCallback(async (id: string, speed: number) => {
    const drag = beginSpeedStep(id);
    const finish = beginFanWrite(id);
    drag.last = finish;
    let written = false;
    const wasOff = activeCoolingProfileRef.current === 'off';
    try {
      await exitOffToCustomIfNeeded();
      written = finish(await setFanSpeedBounded(id, speed));
    } catch {
      finish(null);
    } finally {
      // Set even when the switch itself threw after moving the tab, so the failure still gives Off back.
      if (wasOff && activeCoolingProfileRef.current === 'custom') drag.switched = true;
      drag.pending -= 1;
      pendingSpeedWritesRef.current -= 1;
      if (mountedRef.current) setPendingSpeedWrites(pendingSpeedWritesRef.current);
      if (written) drag.accepted = true;
      void settleSpeedDrag(drag);
    }
    const fans = await fetchFanChannels();
    if (fans?.channels) setChannels(fans.channels);
    if (written) void saveActivePreset();
  }, [exitOffToCustomIfNeeded, saveActivePreset, beginSpeedStep, settleSpeedDrag, beginFanWrite]);

  const { specs } = useSystemSpecs(serviceOnline);
  // The board's block has no hardware name; the spec sheet's board model stands in.
  const boardBlockName = specs?.motherboard || t('cooling.fan.motherboardGroup');

  // `id` is a channel id, a group header's device id, or the board's block id.
  // An empty name clears the rename and the header falls back to what it carries.
  const handleRename = useCallback(async (id: string, name: string) => {
    // A rename that lands on what is already stored records nothing; the same text on a hardware name is still a rename.
    const fan = channelsRef.current.find(c => c.id === id);
    const block = fan ? undefined : channelsRef.current.find(c => (id === MOTHERBOARD_BLOCK_ID ? !c.deviceId : c.deviceId === id));
    const unchanged = fan
      ? (name === '' ? fan.originalName == null : name === fan.name && fan.originalName != null)
      : block
        ? (name === '' ? (id === MOTHERBOARD_BLOCK_ID ? !block.deviceName : block.originalDeviceName == null) : name === block.deviceName && (id === MOTHERBOARD_BLOCK_ID || block.originalDeviceName != null))
        : true;
    if (!unchanged) pushHistoryFor([id], 'names');
    await renameFan(id, name);
    setChannels(prev => prev.map(ch => {
      if (ch.id === id) {
        return name === ''
          ? { ...ch, name: ch.originalName ?? ch.name, originalName: undefined }
          : { ...ch, name, originalName: ch.originalName ?? ch.name };
      }
      if (ch.deviceId === id) {
        return name === ''
          ? { ...ch, deviceName: ch.originalDeviceName ?? ch.deviceName, originalDeviceName: undefined }
          : { ...ch, deviceName: name, originalDeviceName: ch.originalDeviceName ?? ch.deviceName ?? undefined };
      }
      // The board block's rename rides deviceName on every one of its fans.
      if (id === MOTHERBOARD_BLOCK_ID && !ch.deviceId) {
        return { ...ch, deviceName: name === '' ? undefined : name };
      }
      return ch;
    }));
  }, [pushHistoryFor]);

  // Same call and same busy window as the wireless controller page's Identify.
  const [identifyingChains, setIdentifyingChains] = useState<Record<string, boolean>>({});
  const handleIdentifyChain = useCallback((mac: string) => {
    setIdentifyingChains(prev => (prev[mac] ? prev : { ...prev, [mac]: true }));
    void identifyLianLiWirelessFan(mac).catch(() => false).finally(() => {
      setIdentifyingChains(prev => {
        const next = { ...prev };
        delete next[mac];
        return next;
      });
    });
  }, []);

  const writePin = useCallback(async (id: string, pinned: boolean) => {
    setChannels(prev => prev.map(ch => ch.id === id ? { ...ch, pinned } : ch));
    await setFanPin(id, pinned);
    const fans = await fetchFanChannels();
    if (fans?.channels) setChannels(fans.channels);
  }, []);
  // True when writing this value would change any of these fans, so a press that changes nothing records nothing.
  const flagWouldChange = useCallback((ids: string[], key: 'pinned' | 'controlled', value: boolean) => (
    channelsRef.current.some(c => ids.includes(c.id) && (key === 'pinned' ? c.pinned === true : c.controlled !== false) !== value)
  ), []);
  const handleTogglePin = useCallback(async (id: string, pinned: boolean) => {
    if (flagWouldChange([id], 'pinned', pinned)) pushHistoryFor([id], 'flags');
    await writePin(id, pinned);
  }, [pushHistoryFor, writePin, flagWouldChange]);

  // Nexus Control on/off for one channel. The service releases the fan to the
  // motherboard on the way off, so the refetch is what brings its mode back as
  // BIOS; the optimistic write just keeps the card from flickering first.
  const writeControlled = useCallback(async (id: string, controlled: boolean) => {
    setChannels(prev => prev.map(ch => ch.id === id ? { ...ch, controlled } : ch));
    await setFanControlled(id, controlled);
    const fans = await fetchFanChannels();
    if (fans?.channels) setChannels(fans.channels);
  }, []);
  const handleSetFanControlled = useCallback(async (id: string, controlled: boolean) => {
    // Control off also detaches the fan from its curve and drops its manual duty service-side, so the entry restores the configuration too.
    if (flagWouldChange([id], 'controlled', controlled)) pushHistoryFor([id], 'flags', 'config');
    await writeControlled(id, controlled);
  }, [pushHistoryFor, writeControlled, flagWouldChange]);

  // Simple mode's one-click claim. Sequential rather than parallel: each write
  // re-derives the active preset service-side, and concurrent writes would race
  // that derivation.
  const claimAllFans = useCallback(async () => {
    const unclaimed = channels.filter(ch => ch.controlled === false).map(ch => ch.id);
    if (unclaimed.length > 0) pushHistoryFor(unclaimed, 'flags', 'config');
    for (const ch of channels) {
      if (ch.controlled === false) await setFanControlled(ch.id, true);
    }
    const fans = await fetchFanChannels();
    if (fans?.channels) setChannels(fans.channels);
  }, [channels, pushHistoryFor]);

  // Counts Nexus Control, not "currently driven": the Off preset legitimately
  // drives nothing, and a summary that read 0/6 there would put a claim button
  // in front of a user who chose Off on purpose. Nexus Control off is the only
  // state the claim button can resolve, so it is the one the count tracks.
  const controlledFanCount = useMemo(
    () => channels.filter(ch => ch.controlled !== false).length,
    [channels],
  );

  const handleSetRole = useCallback(async (id: string, role: FanRole) => {
    if ((channelsRef.current.find(c => c.id === id)?.role ?? 'none') !== role) pushHistoryFor([id], 'flags');
    setChannels(prev => prev.map(ch => ch.id === id ? { ...ch, role } : ch));
    await setFanRole(id, role);
    const fans = await fetchFanChannels();
    if (fans?.channels) setChannels(fans.channels);
  }, [pushHistoryFor]);

  // Multi-select: a mode change on a selected card is applied to every selected
  // fan, so a curve can be assigned to a group in one action. Declared here
  // because the curve-creation paths below clear it.
  const [selectedFanIds, setSelectedFanIds] = usePersistentIdSet('nexus.cooling.selectedFans');
  // A view that threw (no WebGL, a failed chunk) falls back to the curves for this visit; choosing Airflow again retries.
  const [case3dFailed, setCase3dFailed] = useState(false);
  const view3d = settings.coolingView3d && !case3dFailed;
  useEffect(() => { if (view3d) setAirflowWanted(true); }, [view3d]);
  const setView3d = useCallback((next: boolean) => { setCase3dFailed(false); updateUi({ coolingView3d: next }); }, [updateUi]);

  // A device page's jump to one of its fans: select it once it is listed, which opens its curve.
  const fanIntentRef = useRef<string | null>(null);
  const [fanIntentTick, setFanIntentTick] = useState(0);
  useEffect(() => {
    let expiry: ReturnType<typeof setTimeout> | undefined;
    // A fan that never shows up is dropped when the request itself would have expired.
    const hold = (id: string) => {
      fanIntentRef.current = id;
      clearTimeout(expiry);
      expiry = setTimeout(() => { fanIntentRef.current = null; }, COOLING_FAN_INTENT_MS);
    };
    const id = takeCoolingFan();
    if (id) hold(id);
    // A fan requested while this page is already open reselects in place.
    const off = onCoolingFanRequested(() => {
      const next = takeCoolingFan();
      if (next) {
        hold(next);
        setFanIntentTick((n) => n + 1);
      }
    });
    return () => { off(); clearTimeout(expiry); };
  }, []);
  useEffect(() => {
    const id = fanIntentRef.current;
    if (!id || !Object.hasOwn(fanStates, id)) return;
    fanIntentRef.current = null;
    setSelectedFanIds(new Set([id]));
  }, [fanStates, setSelectedFanIds, fanIntentTick]);

  const addCurve = useCallback((): string => {
    if (curves.length >= MAX_CURVES) return '';
    pushHistory();
    const id = `curve-${Date.now()}`;
    const c = newCurve(id);
    // Default to the CPU temp (the sensor pinned in cooling settings), never
    // sources[0] - on Linux that's often a motherboard SuperIO channel.
    c.sourceId = defaultCurveSourceId(sources, cpuTemp?.id);
    // Append so new curves land at the end of the selector list.
    const next = [...curves, c];
    setCurves(next);
    // Show the new curve in the hero card right away. Dropping the fan
    // selection is what makes that work at all: the editor follows what the
    // selection wears, and a new curve binds no fan - so a surviving selection
    // would leave the editor greyed out, or sat on the fans' own curve.
    setSelectedFanIds(new Set());
    setSelectedCurveId(id);
    pushCurves(next, fanStates);
    return id;
  }, [cpuTemp?.id, curves, fanStates, pushCurves, pushHistory, setSelectedCurveId, setSelectedFanIds, sources]);

  // BIOS = release control; 'manual' = software control, no curve; curve id =
  // bind that curve; 'fw' = NP50 only, switches the whole hub to its EEPROM
  // Static mode. Keeps the full transition atomic.
  //
  // For external-hub fans (NP50 / MiniHub) the per-fan dropdown also drives
  // the *hub* cooling mode: BIOS flips the hub to Motherboard passthrough,
  // FW Control flips an NP50 to Static, and Manual/Curve guarantees the hub
  // is in Software so Nexus can actually drive frames into it. This auto-
  // switch matches how the hardware works - there's a single cooling mode
  // byte per hub, not per fan.
  const setFanMode = useCallback(async (fanId: string, value: string) => {
    const channel = channels.find(c => c.id === fanId);
    const deviceId = channel?.deviceId ?? null;
    const isNp50 = !!deviceId && deviceId.startsWith('np50:');
    const isMiniHub = !!deviceId && deviceId.startsWith('minihub:');
    const isQSeries = !!deviceId && deviceId.startsWith('qseries:');

    // NP50 has no motherboard "BIOS" hand-off of its own, so both 'fw' and the
    // 'bios' value mean "hand the hub back to firmware control" (Static @
    // device-page % or Motherboard PWM - the service reads the EEPROM defaults
    // to decide). Release the fan first - the backend flips the hub to
    // motherboard once its last software channel is released - then re-pin
    // firmware so we end in the device-page standalone mode rather than
    // motherboard.
    if ((value === 'fw' || value === 'bios') && isNp50 && deviceId) {
      const wasSw = fanStates[fanId]?.softwareControl ?? false;
      if (wasSw) await toggleSoftwareControl(fanId, false);
      await setNp50FirmwareControl();
      writeHubMode(deviceId, 'firmware');
      return;
    }

    // Q-series pump: FW Control = the cooler's onboard firmware temperature
    // curve (distinct from BIOS/motherboard, which the pump also offers).
    if (value === 'fw' && isQSeries && deviceId) {
      const wasSw = fanStates[fanId]?.softwareControl ?? false;
      if (wasSw) await toggleSoftwareControl(fanId, false);
      await setQSeriesControlMode(QSERIES_MODE_FIRMWARE);
      writeHubMode(deviceId, 'firmware');
      return;
    }

    if (value === 'bios') {
      if (isMiniHub && deviceId) {
        await setMiniHubLiveCoolingMode(MINIHUB_LIVE_MODE_MOTHERBOARD);
        writeHubMode(deviceId, 'motherboard');
      }
      if (isQSeries && deviceId) {
        await setQSeriesControlMode(QSERIES_MODE_MOTHERBOARD);
        writeHubMode(deviceId, 'motherboard');
      }
      const wasSw = fanStates[fanId]?.softwareControl ?? false;
      if (wasSw) await toggleSoftwareControl(fanId, false);
      return;
    }

    // 'manual' or a curve id - the hub must be in Software for the curve
    // engine to actually push duty cycles in. Only issue the hub write when
    // the hub isn't already in Software; the cooling-mode endpoint is
    // idempotent but skipping the call avoids USB chatter on every BIOS->
    // Manual transition.
    if (deviceId && hubModes[deviceId] && hubModes[deviceId] !== 'software') {
      if (isNp50) await setNp50LiveCoolingMode(NP50_LIVE_MODE_SOFTWARE);
      else if (isMiniHub) await setMiniHubLiveCoolingMode(MINIHUB_LIVE_MODE_SOFTWARE);
      else if (isQSeries) await setQSeriesControlMode(QSERIES_MODE_SOFTWARE);
      writeHubMode(deviceId, 'software');
    }

    await exitOffToCustomIfNeeded();
    const targetCurveId = value === 'manual' ? null : value;
    const wasSw = fanStates[fanId]?.softwareControl ?? false;
    if (!wasSw) {
      const nextStates = { ...fanStates, [fanId]: { softwareControl: true, curveId: targetCurveId } };
      setFanStates(nextStates);
      await setFanSpeed(fanId, 50, { source: 'seed', target: targetCurveId ? 'curve' : 'manual' });
      await pushCurves(curves, nextStates);
      const fans = await fetchFanChannels();
      if (fans?.channels) setChannels(fans.channels);
    } else {
      await assignCurve(fanId, targetCurveId);
    }
  }, [channels, fanStates, curves, hubModes, pushCurves, toggleSoftwareControl, assignCurve, exitOffToCustomIfNeeded, writeHubMode]);

  // A change on a card that is part of the selection applies to the whole
  // selection; an unselected card still acts alone.
  // Replace-or-extend selection from a card body click.
  const selectFan = useCallback((id: string, additive: boolean) => {
    setSelectedFanIds(prev => {
      if (!additive) return prev.size === 1 && prev.has(id) ? new Set() : new Set([id]);
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, [setSelectedFanIds]);

  // A card inside a multi-selection acts on the whole selection, the way the
  // lighting device cards do. Aggregates read "any member still is", so one
  // press lands every member on the same state.
  const bulkForFan = useCallback((ch: FanChannel): FanBulkSelection | undefined => {
    if (selectedFanIds.size < 2 || !selectedFanIds.has(ch.id)) return undefined;
    const members = channels.filter(c => selectedFanIds.has(c.id));
    if (members.length < 2) return undefined;
    return {
      count: members.length,
      pinned: members.some(c => c.pinned === true),
      controlled: members.some(c => c.controlled !== false),
      setPinned: (pinned: boolean) => {
        if (flagWouldChange(members.map(c => c.id), 'pinned', pinned)) pushHistoryFor(members.map(c => c.id), 'flags');
        for (const c of members) void writePin(c.id, pinned);
      },
      setControlled: (controlled: boolean) => {
        if (flagWouldChange(members.map(c => c.id), 'controlled', controlled)) pushHistoryFor(members.map(c => c.id), 'flags', 'config');
        for (const c of members) void writeControlled(c.id, controlled);
      },
    };
  }, [channels, selectedFanIds, pushHistoryFor, writePin, writeControlled, flagWouldChange]);

  // The curve the selection is wearing: shared across every selected fan, or
  // null when they disagree - there is no single curve to highlight then.
  const scopedCurveId = useMemo(() => {
    if (selectedFanIds.size === 0) return undefined;
    let common: string | null | undefined;
    for (const id of selectedFanIds) {
      const cid = fanStates[id]?.curveId ?? null;
      if (common === undefined) common = cid;
      else if (common !== cid) return null;
    }
    return common ?? null;
  }, [fanStates, selectedFanIds]);

  // The curve both highlights answer to: what the selected fans wear, or the
  // curve the editor is on when nothing is selected. Reading the fan highlight
  // off selectedCurveId instead let a reload light up the first curve's fans
  // while the button row was already showing the selection's curve.
  const effectiveCurveId = scopedCurveId === undefined ? selectedCurveId : scopedCurveId;

  /**
   * Assign one curve to many fans in a single write.
   *
   * Calling setFanMode per fan in a loop raced: each call derived its next
   * state from the SAME closed-over fanStates, so the last write clobbered the
   * others and only one fan ended up on the curve (and pushCurves ran N times
   * with conflicting snapshots).
   */
  const assignCurveToFans = useCallback(async (ids: string[], curveId: string | null) => {
    if (ids.length === 0) return;
    pushHistory();
    // A hub has to be in Software before the curve engine can drive it. One
    // write per hub, not per fan.
    const hubs = new Set(
      ids.map(id => channels.find(c => c.id === id)?.deviceId).filter((d): d is string => !!d),
    );
    for (const deviceId of hubs) {
      if (!hubModes[deviceId] || hubModes[deviceId] === 'software') continue;
      if (deviceId.startsWith('np50:')) await setNp50LiveCoolingMode(NP50_LIVE_MODE_SOFTWARE);
      else if (deviceId.startsWith('minihub:')) await setMiniHubLiveCoolingMode(MINIHUB_LIVE_MODE_SOFTWARE);
      else if (deviceId.startsWith('qseries:')) await setQSeriesControlMode(QSERIES_MODE_SOFTWARE);
      writeHubMode(deviceId, 'software');
    }
    await exitOffToCustomIfNeeded();

    const next = { ...fanStates };
    const takingOver: string[] = [];
    for (const id of ids) {
      if (!(fanStates[id]?.softwareControl ?? false)) takingOver.push(id);
      next[id] = { ...next[id], softwareControl: true, curveId };
    }
    setFanStates(next);
    // Seed a duty only for fans that were not already software-driven, same as
    // the single-fan path did.
    for (const id of takingOver) await setFanSpeed(id, 50, { source: 'seed', target: curveId ? 'curve' : 'manual' });
    await pushCurves(curves, next);
    if (takingOver.length > 0) {
      const fans = await fetchFanChannels();
      if (fans?.channels) setChannels(fans.channels);
    }
  }, [channels, curves, exitOffToCustomIfNeeded, fanStates, hubModes, pushCurves, pushHistory, writeHubMode]);

  const applyFanMode = useCallback((fanId: string, value: string) => {
    const ids = selectedFanIds.has(fanId) ? [...selectedFanIds] : [fanId];
    // Curve and manual assignments go through the batched writer; the hub
    // hand-off values stay per-fan, since each one is its own device call.
    if (ids.length > 1 && value !== 'bios' && value !== 'fw') {
      void assignCurveToFans(ids, value === 'manual' ? null : value);
      return;
    }
    for (const id of ids) void setFanMode(id, value);
  }, [assignCurveToFans, selectedFanIds, setFanMode]);

  // Clicking a curve always opens it in the editor. With fans selected it also
  // assigns it to them, routed through setFanMode so a curve pick from the
  // buttons behaves exactly like picking it in a card's mode dropdown (hub
  // hand-off, BIOS release and all).
  const handleCurveSelect = useCallback((curveId: string) => {
    setSelectedCurveId(curveId);
    if (selectedFanIds.size === 0) return;
    void assignCurveToFans([...selectedFanIds], curveId);
  }, [assignCurveToFans, selectedFanIds, setSelectedCurveId]);

  // Create a curve and bind it to the fan in one shot so pushCurves sees both
  // the new curve AND the fan's assignment in the same write. Triggered from
  // the fan-card mode dropdown's "+ Create curve" entry, which is only
  // reachable for already-connected fans.
  const createCurveAndAssign = useCallback(async (fanId: string) => {
    if (curves.length >= MAX_CURVES) return;
    pushHistory();
    await exitOffToCustomIfNeeded();
    const id = `curve-${Date.now()}`;
    const c = newCurve(id);
    c.sourceId = defaultCurveSourceId(sources, cpuTemp?.id);
    const nextCurves = [...curves, c];
    const wasSw = fanStates[fanId]?.softwareControl ?? false;
    const nextStates = { ...fanStates, [fanId]: { softwareControl: true, curveId: id } };
    setCurves(nextCurves);
    setFanStates(nextStates);
    // Only fanId gets the new curve, so any other selected fan would still
    // disagree and grey the editor out - see addCurve.
    setSelectedFanIds(new Set());
    setSelectedCurveId(id);
    if (!wasSw) await setFanSpeed(fanId, 50, { source: 'seed', target: 'curve' });
    pushCurves(nextCurves, nextStates);
    if (!wasSw) {
      const fans = await fetchFanChannels();
      if (fans?.channels) setChannels(fans.channels);
    }
  }, [cpuTemp?.id, curves, exitOffToCustomIfNeeded, fanStates, pushCurves, pushHistory, setSelectedCurveId, setSelectedFanIds, sources]);

  // Reset a preset curve (silent/balanced/turbo/max) back to defaults via
  // the service endpoint. Fan attachments are preserved server-side, so the
  // active preset stays in place; we just refetch to pick up the new template
  // values.
  const handleResetPresetCurve = useCallback(async (presetKey: string) => {
    await resetPresetCurve(presetKey);
    await refreshCoolingConfig();
  }, [refreshCoolingConfig]);

  const deleteCurve = useCallback(async (id: string) => {
    pushHistory();
    const next = curves.filter(c => c.id !== id);
    // Fans bound to the deleted curve revert to BIOS auto-control: drop
    // them from fanStates entirely (= no software control) and call
    // releaseFanAuto on each so the service relinquishes the channel.
    // Without releaseFanAuto the fan would linger in software-control with
    // no curve = legacy "Manual" mode, which is no longer reachable from
    // the UI.
    const orphanedFanIds: string[] = [];
    const nextStates: Record<string, FanState> = {};
    for (const [fanId, st] of Object.entries(fanStates)) {
      if (st.curveId === id) orphanedFanIds.push(fanId);
      else nextStates[fanId] = st;
    }
    setCurves(next);
    setFanStates(nextStates);
    // Move the hero card off the deleted curve immediately; the maintenance
    // effect below also catches this, but this avoids a one-frame gap.
    if (selectedCurveId === id) setSelectedCurveId(next[0]?.id ?? null);
    await Promise.all(orphanedFanIds.map(fanId => releaseFanAuto(fanId)));
    await pushCurves(next, nextStates);
    if (orphanedFanIds.length > 0) {
      const fans = await fetchFanChannels();
      if (fans?.channels) setChannels(fans.channels);
    }
  }, [curves, fanStates, pushCurves, pushHistory, selectedCurveId, setSelectedCurveId]);

  const saveCurveAndPush = useCallback((updated: CurveDef, live = false) => {
    // Graph drags: CurveEditor commits on pointer-up (onChange) and its in-drag
    // stream goes to onPreview, so each graph drag lands here once.
    // Slider steps arrive here live and share one entry until the slider commits.
    if (live) pushHistoryGesture(); else pushHistory();
    // Any edit to a preset curve diverges it from defaults; flip the dirty
    // flag optimistically so the Reset button enables immediately. The echoed
    // `cooling` refresh is suppressed below (so the edit isn't clobbered
    // mid-gesture), which means the server's authoritative isDefault wouldn't
    // otherwise reach the UI until some later refresh. The server recomputes
    // isDefault on the next fetch and agrees (the curve IS edited).
    const edited = updated.preset ? { ...updated, isDefault: false } : updated;
    const next = curves.map(c => c.id === edited.id ? edited : c);
    setCurves(next);
    // Suppress the echoed `cooling` refresh so a rapid edit (e.g. dragging a
    // multipoint) isn't clobbered mid-gesture by our own save bouncing back.
    curveEditLockUntilRef.current = Date.now() + 2000;
    pushCurves(next, fanStates);
  }, [curves, fanStates, pushCurves, pushHistory, pushHistoryGesture]);

  // A curve owns one temp source for every fan on it. Editing it with only some
  // of those fans selected would silently re-point the rest, so the change
  // waits here for the user to pick: all fans, or a copy for the selection.
  const [pendingSource, setPendingSource] = useState<{ curveId: string; sourceId: string } | null>(null);

  // Mirrors what pushCurves writes as outputs, so a fan not currently listed
  // but still bound to the curve counts as a fan the change would affect.
  const fanIdsOnCurve = useCallback((curveId: string) => (
    Object.entries(fanStates).filter(([, st]) => st.curveId === curveId).map(([id]) => id)
  ), [fanStates]);

  // Fans the user can select, by the same rule as the rail's select-all. The
  // others still follow the curve but never count as "unselected" by themselves.
  const selectableOnCurve = useCallback((curveId: string) => {
    const ids = new Set(fanIdsOnCurve(curveId));
    return channels
      .filter(c => ids.has(c.id) && isSelectableFan(c))
      .map(c => c.id);
  }, [channels, fanIdsOnCurve]);

  const hasUnselectedSelectable = useCallback((curveId: string) => (
    selectableOnCurve(curveId).some(id => !selectedFanIds.has(id))
  ), [selectableOnCurve, selectedFanIds]);

  const selectionWithin = useCallback((onCurve: string[]) => {
    const set = new Set(onCurve);
    return selectedFanIds.size > 0 && [...selectedFanIds].every(id => set.has(id));
  }, [selectedFanIds]);

  const handleCurveEdit = useCallback((updated: CurveDef, live = false) => {
    const current = curves.find(c => c.id === updated.id);
    if (current && updated.sourceId !== current.sourceId) {
      if (selectionWithin(fanIdsOnCurve(current.id)) && hasUnselectedSelectable(current.id)) {
        setPendingSource({ curveId: current.id, sourceId: updated.sourceId });
        return;
      }
    }
    saveCurveAndPush(updated, live);
  }, [curves, fanIdsOnCurve, hasUnselectedSelectable, saveCurveAndPush, selectionWithin]);

  // The dialog can outlive the state it was opened on; both actions re-read
  // the live curve and selection and drop the change if they no longer fit.
  const livePending = () => {
    if (!pendingSource) return null;
    const curve = curves.find(c => c.id === pendingSource.curveId);
    const onCurve = fanIdsOnCurve(curve?.id ?? '');
    if (!curve || !selectionWithin(onCurve)) return null;
    return { curve, sourceId: pendingSource.sourceId, covers: !hasUnselectedSelectable(curve.id) };
  };

  const copyName = (curve: CurveDef, sourceId: string) => {
    const nameFor = (base: string, name: string) => t('cooling.curve.sourceSplit.copyName', { curve: base, source: name });
    // A copy of a copy would stack suffixes; drop one this feature added.
    let base = curve.name;
    for (const s of sources) {
      const suffix = nameFor('', s.name);
      if (base.endsWith(suffix) && base.length > suffix.length) { base = base.slice(0, -suffix.length); break; }
    }
    const sourceName = sources.find(s => s.id === sourceId)?.name ?? sourceId;
    return nameFor(base, sourceName);
  };

  const splitCurveForSelection = () => {
    const live = livePending();
    setPendingSource(null);
    if (!live) return;
    // A refresh while the dialog was open can leave the selection owning every
    // fan; a copy would then empty the original, so it is a plain save.
    if (live.covers) { saveCurveAndPush({ ...live.curve, sourceId: live.sourceId }); return; }
    if (curves.length >= MAX_CURVES) return;
    pushHistory();
    const id = `curve-${Date.now()}`;
    const copy: CurveDef = { ...live.curve, id, sourceId: live.sourceId, name: copyName(live.curve, live.sourceId), preset: undefined, isDefault: undefined };
    const nextCurves = [...curves, copy];
    const nextStates = { ...fanStates };
    for (const fanId of selectedFanIds) nextStates[fanId] = { softwareControl: true, curveId: id };
    setCurves(nextCurves);
    setFanStates(nextStates);
    setSelectedCurveId(id);
    pushCurves(nextCurves, nextStates);
  };

  const applySourceToAll = () => {
    const live = livePending();
    setPendingSource(null);
    if (!live) return;
    saveCurveAndPush({ ...live.curve, sourceId: live.sourceId });
    // The edit now spans the whole curve, so the selection follows it.
    setSelectedFanIds(new Set(selectableOnCurve(live.curve.id)));
  };

  const runCalibration = useCallback(async () => {
    setCalConfirmOpen(false);
    setCalibrationResults(null);
    setCalStarting(true); // lock the rail immediately; the server flag takes over
    const r = await startCalibration([]);
    if (!r || r.error) setCalStarting(false);
  }, []);

  const dismissResults = useCallback(() => setCalibrationResults(null), []);

  // Keep the hero-card selection valid: default to the first curve and
  // re-point if the selected curve disappears (deleted, profile switch,
  // cap purge).
  useEffect(() => {
    if (curves.length === 0) {
      if (selectedCurveId !== null) setSelectedCurveId(null);
      return;
    }
    if (!selectedCurveId || !curves.some(c => c.id === selectedCurveId)) {
      setSelectedCurveId(curves[0].id);
    }
  }, [curves, selectedCurveId, setSelectedCurveId]);

  // Keyed on effectiveCurveId so the editor tracks the button row's highlight.
  // The curves[0] tail keeps the card painted before the maintenance effect
  // above commits a selection (no one-frame "no curves" flash on a revisit).
  const selectedCurve = useMemo(() => {
    const id = effectiveCurveId ?? selectedCurveId;
    return curves.find(c => c.id === id) ?? curves[0] ?? null;
  }, [curves, effectiveCurveId, selectedCurveId]);

  // The selection wears no one curve - fans disagree, or they are unbound
  // (BIOS/Manual, the state before a first assignment) - so an edit has no
  // target: grey the editor. NOT effectiveCurveId, which is also null for the
  // beat before the first curve is picked and greyed it out on every load.
  const curveEditorInert = scopedCurveId === null;
  // The thermal guard's own curve: shown, never edited.
  const curveManaged = isManagedCurve(selectedCurve?.id);

  // A slider drag can end without onCommit (unmount, disable, focus moved), so
  // close any open history gesture when the editing context changes.
  useEffect(() => { endHistoryGesture(); }, [effectiveCurveId, curveEditorInert, curveManaged, activeMode, endHistoryGesture]);

  const [importDialogOpen, setImportDialogOpen] = useState(false);

  // The calibrate bubble: advanced mode, hint not yet dismissed, fans loaded
  // and none calibrated, and nothing else on top. A calibration that already
  // ran by any other path closes the hint for good.
  const calibrateHint = useOnboardingHint(CALIBRATE_HINT_ID);
  const controllableFans = useMemo(
    () => channels.filter(c => c.controlled !== false && !c.readOnly
      && c.classification !== 'Fixed'),
    [channels],
  );
  const anyFanCalibrated = controllableFans.some(c => c.calibrated);
  const { dismissed: hintDismissed, dismiss: dismissHint } = calibrateHint;
  useEffect(() => {
    if (hintDismissed === false && anyFanCalibrated) dismissHint();
  }, [hintDismissed, dismissHint, anyFanCalibrated]);
  // The bubble may not cover the tab and preset row, so it stays inside the content below it.
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const topRowRef = useRef<HTMLDivElement | null>(null);
  const contentBelowTabs = useCallback(() => {
    const body = bodyRef.current?.getBoundingClientRect();
    const tabs = topRowRef.current?.getBoundingClientRect();
    return body && tabs ? new DOMRect(body.left, tabs.bottom, body.width, body.bottom - tabs.bottom) : null;
  }, []);
  const showCalibrateHint = !simpleDashboard && calibrateHint.dismissed === false
    && controllableFans.length > 0 && !anyFanCalibrated && !calibrating
    && !calConfirmOpen && !importDialogOpen && !modeMenuOpen;
  // Cooling offers only the apps that carry a cooling setup; Nexus 2's import
  // is panel personalization, so it belongs to the Settings entry, not here.
  const importSources = useMemo(() => availableImportSources(platform, ['fancontrol']), [platform]);

  // Fans a Sync curve may follow: everything except the fans this curve itself
  // drives, so it can never end up chasing its own output.
  // Only ever clears: offsets arrive with a FanControl import, and the card is
  // where the user finds out one exists.
  const handleClearOffset = useCallback(async (id: string) => {
    if (!serviceOnline) return;
    pushHistoryFor([id], 'offsets');
    await setFanOffset(id, 0);
    setChannels(prev => prev.map(c => (c.id === id ? { ...c, offset: 0 } : c)));
  }, [serviceOnline, pushHistoryFor]);

  // Fans the selected curve drives: a Sync curve may not follow its own output,
  // so the picker greys these rather than hiding them.
  const syncExcludedIds = useMemo(
    () => channels.filter(c => fanStates[c.id]?.curveId === selectedCurve?.id).map(c => c.id),
    [channels, fanStates, selectedCurve],
  );

  // ── Fan card reordering (drag/drop, grip-gated, persisted per profile) ────
  const { settings: uiSettings, update: updateUiSettings } = useUiSettings();
  // User-made fan groups. The service owns them (they ride the channel list),
  // so a write is optimistic and the cooling topic reconciles.
  const [fanGroupsState, setFanGroupsState] = useState<DeviceGroup[]>([]);
  // A saved top-level group can still hold a bare fan id from before that fan's
  // rail block existed. Unmapped it resolves to no block, gets dropped from the
  // rebuilt arrangement, and the next drag persists the pruned list. A group
  // inside a block holds fan ids by design and is left alone.
  const legacyBlockIds = useMemo(() => {
    const byFanId = new Map<string, string>();
    for (const c of channels) {
      const block = blockIdOf(c);
      if (block !== c.id) byFanId.set(c.id, block);
    }
    return byFanId;
  }, [channels]);
  const fanGroups = useMemo(() => fanGroupsState.map(g => {
    if (g.parent != null) return g;
    const members: string[] = [];
    for (const m of g.members) {
      const mapped = legacyBlockIds.get(m) ?? m;
      if (!members.includes(mapped)) members.push(mapped);
    }
    const unchanged = members.length === g.members.length && members.every((m, i) => m === g.members[i]);
    return unchanged ? g : { ...g, members };
  }), [fanGroupsState, legacyBlockIds]);
  const writeFanGroups = useCallback((next: DeviceGroup[]) => {
    setFanGroupsState(next);
    return saveFanGroups(next).catch(() => { /* the cooling topic reconciles */ });
  }, []);
  // A drop in the rail rewrites groups and order together, so the group write carries the one entry.
  const setFanGroups = useCallback((next: DeviceGroup[]) => {
    pushHistory('rail');
    void writeFanGroups(next);
  }, [pushHistory, writeFanGroups]);

  const savedFanOrder = uiSettings.fanChannelOrder;
  const [fanOrder, setFanOrder] = useState<string[]>([]);
  const savedFanOrderKey = savedFanOrder.join('|');
  useEffect(() => {
    setFanOrder([]);
  }, [savedFanOrderKey]);

  useEffect(() => {
    if (channels.length === 0) return;
    setFanOrder(prev => {
      const ids = channels.map(c => c.id);
      const seed = prev.length === 0 ? savedFanOrder : prev;
      const kept = seed.filter(id => ids.includes(id));
      for (const id of ids) if (!kept.includes(id)) kept.push(id);
      return kept.length === prev.length && kept.every((id, i) => id === prev[i]) ? prev : kept;
    });
  }, [channels, savedFanOrder]);

  const orderedChannels = useMemo(() => {
    const base: FanChannel[] = [];
    if (fanOrder.length === 0) {
      base.push(...channels);
    } else {
      const byId = new Map(channels.map(c => [c.id, c]));
      for (const id of fanOrder) {
        const ch = byId.get(id);
        if (ch) base.push(ch);
      }
    }
    return base;
  }, [channels, fanOrder]);

  // Read at capture time and written at restore time, so these edits share the page's stack.
  extrasRef.current = () => ({
    layout: airflowRef.current?.layout ?? null,
    radiatorMount: airflowRef.current ? airflowRef.current.mount : undefined,
    fanOrder,
    fanGroups: fanGroupsState,
    showUncontrolled: uiSettings.showUncontrolledCoolingDevices,
  });
  // The rail restores only while it still reads as it did right after the entry's edit; one changed since elsewhere is left alone.
  const railMatches = (after: CoolingHistorySnapshot['railAfter']) => {
    if (!after) return true;
    const inBoth = (a: string[], b: string[]) => a.filter(id => b.includes(id));
    return sameGroups(after.groups, fanGroupsState)
      && JSON.stringify(inBoth(after.order, fanOrder)) === JSON.stringify(inBoth(fanOrder, after.order));
  };
  applyExtrasRef.current = async snap => {
    const { extras: want, touched } = snap;
    const json = JSON.stringify;
    const air = airflowRef.current;
    if (touched.includes('layout') && air?.layout && want.layout) {
      // Only the slots the entry touched, replayed on whatever the layout is by then.
      const keys = snap.ids ?? [];
      const next = restoreSlots(air.layout, want.layout, keys);
      if (json(next) !== json({ directions: air.layout.directions, bindings: air.layout.bindings })) {
        air.edit(l => ({ ...l, ...restoreSlots(l, want.layout!, keys) }));
      }
    }
    if (touched.includes('mount') && air && air.mount !== undefined && want.radiatorMount !== undefined && want.radiatorMount !== air.mount) await air.move(want.radiatorMount);
    if (touched.includes('rail') && railMatches(snap.railAfter)) {
      // Awaited so the refresh that follows reads the restored groups.
      if (!sameGroups(want.fanGroups, fanGroupsState)) await writeFanGroups(want.fanGroups);
      if (want.fanOrder.length > 0 && json(want.fanOrder) !== json(fanOrder)) {
        setFanOrder(want.fanOrder);
        if (serviceOnline) updateUiSettings({ fanChannelOrder: want.fanOrder });
      }
    }
    if (touched.includes('eye') && want.showUncontrolled !== uiSettings.showUncontrolledCoolingDevices) updateUiSettings({ showUncontrolledCoolingDevices: want.showUncontrolled });
  };
  // Once the edit has rendered, the rail it left is what a later undo expects to find.
  useEffect(() => {
    const entry = railPendingRef.current;
    if (!entry) return;
    entry.railAfter = { groups: fanGroupsState, order: fanOrder };
    railPendingRef.current = null;
  }, [fanGroupsState, fanOrder]);

  // Nexus Control off means the motherboard or a vendor app owns the fan, so
  // the eye hides it here rather than showing a card that drives nothing. The
  // unfiltered list stays available for the group headers' indicator.
  const hideUncontrolled = !uiSettings.showUncontrolledCoolingDevices;
  // Points at the eye when any fan reports no speed, on load or right after a
  // calibration run; pressing the eye closes it for good. Not shown while the eye is already hiding them.
  const unresponsiveHint = useOnboardingHint(UNRESPONSIVE_HINT_ID);
  const showUnresponsiveHint = !simpleDashboard && unresponsiveHint.dismissed === false
    && !hideUncontrolled
    && channels.some(isFanUnresponsive) && !showCalibrateHint && !calibrating
    && !calConfirmOpen && !importDialogOpen && !modeMenuOpen;
  // Explains the eye right after the fan menu hides unresponsive fans. Any press
  // of the eye closes it for good, so a user who found the eye themselves never
  // sees it.
  const hiddenFansHint = useOnboardingHint(HIDDEN_FANS_HINT_ID);
  const [hiddenFansHintOpen, setHiddenFansHintOpen] = useState(false);
  const hideUnresponsiveFromMenu = useCallback(() => {
    pushHistory('eye');
    updateUiSettings({ showUncontrolledCoolingDevices: false });
    if (hiddenFansHint.dismissed === false) setHiddenFansHintOpen(true);
  }, [updateUiSettings, hiddenFansHint.dismissed, pushHistory]);
  const showHiddenFansHint = hiddenFansHintOpen && hiddenFansHint.dismissed === false && hideUncontrolled
    && !simpleDashboard && !showCalibrateHint && !calibrating
    && !calConfirmOpen && !importDialogOpen && !modeMenuOpen;
  // What the rail search matches a fan on: its names, its hub or board block,
  // and every user group above it.
  const railSearchFields = useCallback((c: FanChannel) => {
    const block = blockIdOf(c);
    const blockName = block === MOTHERBOARD_BLOCK_ID
      ? (c.deviceName || boardBlockName)
      : fanDeviceGroupName(block, c.deviceName);
    return [c.name, c.originalName, blockName, c.originalDeviceName, ...groupNamesOf(fanGroups, [block, c.id])];
  }, [boardBlockName, fanGroups]);
  const visibleChannels = useMemo(
    () => orderedChannels.filter(c => (!hideUncontrolled || (c.controlled !== false && !isFanUnresponsive(c)))
      && matchesAllWords(railSearch.query, railSearchFields(c))),
    [orderedChannels, hideUncontrolled, railSearch.query, railSearchFields],
  );
  // Ids the eye is holding back. A drag rebuilds fanOrder from what is on
  // screen, and orderedChannels DROPS any channel missing from that order, so
  // without re-appending these a reorder while hiding would erase them.
  // What the eye holds back: a fan Nexus does not drive, or one that reports
  // no speed. The group badge stays narrower - it means "no Nexus Control" and
  // must not fire for a fan that merely reports no speed.
  const isHiddenFan = useCallback(
    (c: FanChannel) => c.controlled === false || isFanUnresponsive(c),
    [],
  );
  const hiddenFanIds = useMemo(() => {
    if (!hideUncontrolled) return [] as string[];
    const shown = new Set(visibleChannels.map(c => c.id));
    return orderedChannels.filter(c => !shown.has(c.id)).map(c => c.id);
  }, [orderedChannels, visibleChannels, hideUncontrolled]);

  // Fans a click can select, which is what select-all has to match. It takes
  // only fans it can actually drive. A fan with Nexus Control off is
  // deliberately left to its firmware - and is hidden outright when the page
  // is hiding uncontrolled devices, so selecting it would build a selection
  // the user cannot see.
  // A search narrows it to the matches, for the same reason.
  const selectableFanIds = useMemo(
    () => (railSearch.active ? visibleChannels : orderedChannels)
      .filter(isSelectableFan)
      .map(c => c.id),
    [orderedChannels, visibleChannels, railSearch.active],
  );
  const allFansSelected = selectableFanIds.length > 0
    && selectableFanIds.every(id => selectedFanIds.has(id));
  const fanGroupKeys = useMemo(
    () => [...new Set([...visibleChannels.map(blockIdOf), ...fanGroups.map(g => g.id)])],
    [visibleChannels, fanGroups],
  );
  // A search forces every group open, so folding them then would only rewrite the saved state unseen.
  const showFanGroupToggle = fanGroupKeys.length > 0 && !railSearch.active;
  const anyFanGroupExpanded = fanGroupKeys.some(k => !collapsedFanGroups.includes(k));
  const toggleAllFanGroups = () => setCollapsedFanGroups(anyFanGroupExpanded
    ? [...new Set([...collapsedFanGroups, ...fanGroupKeys])]
    : collapsedFanGroups.filter(k => !fanGroupKeys.includes(k)));
  // A square opens the column and the groups holding its fan, then picks it as a row click does (a lone pick stays) unless the row refuses clicks; the row scrolls into view either way.
  const selectFanFromStrip = useCallback((id: string) => {
    fansFocus.request();
    setFansCollapsed(false);
    const channel = channels.find(c => c.id === id);
    if (channel) {
      const open = containingGroupKeys(fanGroups, id, blockIdOf(channel));
      setCollapsedFanGroups(prev => prev.filter(k => !open.includes(k)));
      if (channel.classification !== 'Fixed' && !channel.readOnly) setSelectedFanIds(new Set([id]));
    }
    const anchor = coolingFanAnchor(id);
    requestAnimationFrame(() => {
      const row = [...document.querySelectorAll('[data-search-anchor]')].find(el => el.getAttribute('data-search-anchor') === anchor);
      row?.scrollIntoView?.({ block: 'nearest' });
    });
  }, [channels, fanGroups, fansFocus, setCollapsedFanGroups, setFansCollapsed, setSelectedFanIds]);
  const selectedFanLabel = selectedFanIds.size === 0
    ? t('lighting.pane.selectedNone')
    : t(pluralKey('lighting.pane.selectedCount', language, selectedFanIds.size), { count: selectedFanIds.size });



  // A restored selection can name fans that are gone (hub unplugged between
  // visits). Drop those once channels have loaded, or bulk actions target ids
  // no card can show.
  useEffect(() => {
    if (channels.length === 0) return;
    const present = new Set(channels.map(c => c.id));
    setSelectedFanIds(prev => {
      if ([...prev].every(id => present.has(id))) return prev;
      return new Set([...prev].filter(id => present.has(id)));
    });
  }, [channels, setSelectedFanIds]);

  // Number of fans bound to each curve, shown under its selector button.
  const curveFanCounts = useMemo(() => {
    // A saved assignment for a fan that is not enumerated right now is kept on purpose; it is not a fan in use.
    const present = new Set(channels.map(c => c.id));
    const m = new Map<string, number>();
    for (const [fanId, fs] of Object.entries(fanStates)) {
      if (fs.curveId && present.has(fanId)) m.set(fs.curveId, (m.get(fs.curveId) ?? 0) + 1);
    }
    return m;
  }, [fanStates, channels]);

  // Selecting a curve highlights every fan bound to it. A fan is bound when
  // its fanState.curveId matches.
  const highlightedFanIds = useMemo(() => {
    const s = new Set<string>();
    if (!effectiveCurveId) return s;
    for (const [fanId, st] of Object.entries(fanStates)) {
      if (st.curveId === effectiveCurveId) s.add(fanId);
    }
    return s;
  }, [effectiveCurveId, fanStates]);

  // A press pulses the fans it changed; a new seq replays it.
  const [pulse, setPulse] = useState<{ ids: ReadonlySet<string>; seq: number }>({ ids: new Set(), seq: 0 });
  const pulseFans = (ids: ReadonlySet<string>) => setPulse(s => ({ ids, seq: s.seq + 1 }));
  // Off is not a tab any more: it shares the first tab with the simple /
  // advanced swap, which the tab opens as a menu instead of switching mode.
  const modeMenu = usePageModeMenu({
    mode: simpleDashboard ? 'simple' : 'advanced',
    off: activeMode === 'off',
    offIcon: Power,
    offLabel: t('cooling.mode.off'),
    offDescription: t('cooling.modeMenu.offDesc'),
    simpleDescription: t('cooling.modeMenu.simpleDesc'),
    advancedDescription: t('cooling.modeMenu.advancedDesc'),
    onOff: () => {
      if (activeMode !== 'off') pulseFans(presetReach(channels, true));
      void handleModeChange('off');
    },
    onModeChange: setDashboardMode,
  });
  const modeMenuTab = {
    key: MODE_MENU_TAB_KEY,
    label: modeMenu.triggerLabel,
    ariaLabel: modeMenu.triggerAriaLabel,
    icon: modeMenu.triggerIcon,
    chip: true,
    expanded: modeMenuOpen,
  };
  // Off is not among these tabs: it lives in the mode menu, where it releases every fan.
  const modeTabs = [modeMenuTab, ...COOLING_MODES.filter(p => p.key !== 'off').map(p => ({
    key: p.key,
    tooltip: serviceOnline ? t(`${p.i18nKey}.desc`) : undefined,
    // Plain mode names, matching the simple-mode tiles. They used to read
    // "All <mode>", which stopped being true once pumps and GPU fans started
    // defaulting out of a preset apply (FanProfiles.IsPinnedByDefault).
    label: t(p.i18nKey),
    icon: <p.Icon size={14} />,
  }))];
  // The strip marks the mode tab while cooling is off - it is the tab Off now
  // lives on. Every other mode still marks its own tab.
  const activeTabKey = activeMode === 'off' ? MODE_MENU_TAB_KEY : (activeMode ?? undefined);
  // Hovering a preset tab outlines the fans it would retarget: presets skip
  // pinned fans and fans with Nexus Control off. The active
  // preset's press retargets nothing, so it previews nothing. Only the advanced
  // header reports hovers, so its absence must not leave a stale one behind.
  const [hoveredTab, setHoveredTab] = useState<string | null>(null);
  const hoverHeaderShown = serviceOnline && !simpleDashboard;
  const presetPreview = hoverHeaderShown && !!hoveredTab && isCoolingModeKey(hoveredTab) && hoveredTab !== activeMode;
  const presetTargets = useMemo(() => (presetPreview ? presetReach(channels) : new Set<string>()), [channels, presetPreview]);
  // A tab press either opens the mode menu or switches mode; a mode switch
  // also drops the menu, which the tab row keeps "inside" its anchor.
  const handleTabChange = (key: string) => {
    // A press can remount the tab before its pointerleave.
    setHoveredTab(null);
    if (key === MODE_MENU_TAB_KEY) {
      setModeMenuOpen(open => !open);
      return;
    }
    closeModeMenu();
    if (isCoolingModeKey(key) && key !== activeMode) pulseFans(presetReach(channels));
    void handleModeChange(key);
  };
  // The mode tab leads the strip in both dashboard modes; simple mode carries
  // nothing after it, so its header is the mode tab alone.
  const simpleTabs = [modeMenuTab];
  const modeMenuNode = (
    <ModeMenu
      open={modeMenuOpen}
      onClose={closeModeMenu}
      anchorRef={modeMenuAnchorRef}
      entries={modeMenu.entries}
      ariaLabel={t('uiMode.menuLabel')}
    />
  );

  // Sits at the right edge of the Curves header while Off is active, at the
  // header's own control height so the row never grows when it appears.
  const offStatusCard = activeMode === 'off' ? (
    <div className={`${styles.offStatus} ${styles.offStatusHeader}`}
      role="status"
      aria-label={t('cooling.mode.off.banner')}>
      <Power size={13} aria-hidden />
      <span className={styles.offStatusLabel}>{t('cooling.mode.off.banner')}</span>
    </div>
  ) : null;

  if (!serviceOnline) {
    return (
      <div className={styles.cooling}>
        <div className={styles.tabsAnchor} ref={modeMenuAnchorRef}>
          <ViewHeader
            title={t('cooling.title')}
            tabs={simpleDashboard ? simpleTabs : modeTabs}
            activeTab={activeTabKey}
            onTabChange={handleTabChange}
            tabsDisabled
          />
        </div>
        <ServiceRequired page="cooling" state={connectionState} />
      </div>
    );
  }

  // Simple mode: large preset tiles plus the advanced-mode path. Custom is
  // advanced-only (it means editing curves), so an active custom preset shows
  // as a hint line instead of a fifth tile.
  if (simpleDashboard) {
    return (
      <div className={styles.cooling}>
        <div className={`${styles.simpleBody} pageBodyFill`}>
          {recoveryBanner}
          {recovery.modal}
          <div className={styles.tabsAnchor} ref={modeMenuAnchorRef}>
            <ViewHeader
              title={t('cooling.title')}
              tabs={simpleTabs}
              activeTab={activeTabKey}
              onTabChange={handleTabChange}
              /* Same line as the simple lighting page: what Off did while it
                 is off, both counts otherwise, and the action only while it
                 has something to resolve. */
              tabsAdjacent={(
                <DeviceCountSummary
                  detected={activeMode === 'off'
                    ? t('cooling.mode.off.banner')
                    : t(pluralKey('cooling.simple.controlledOf', language, channels.length), {
                      controlled: controlledFanCount,
                      total: channels.length,
                    })}
                  action={activeMode !== 'off' && controlledFanCount < channels.length ? (
                    <Button size="sm" pill onClick={() => { void claimAllFans(); }}>
                      {t('cooling.simple.controlAll')}
                    </Button>
                  ) : undefined}
                />
              )}
            />
            {modeMenuNode}
          </div>
          {guardPanel}
          <div className={styles.simplePresets} role="group" aria-label={t('cooling.title')}>
            {COOLING_MODES.filter(p => p.key !== 'custom' && p.key !== 'off').map(p => (
              <IconLabelButton
                key={p.key}
                className={styles.simplePresetTile}
                icon={<p.Icon size={48} />}
                label={t(p.i18nKey)}
                description={t(`cooling.mode.${p.key}.desc`)}
                active={activeMode === p.key}
                onPress={() => { void handleModeChange(p.key); }}
              />
            ))}
          </div>
          {activeMode === 'custom' && (
            <Notice tone="info" role="status">{t('cooling.simple.customActive')}</Notice>
          )}
          <div className={styles.simpleFooter}>
            <AdvancedModeCta
              label={t('cooling.simple.advancedCta')}
              onPress={() => setDashboardMode('advanced')}
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.cooling}>
      {recovery.item && <div className={`${styles.recoveryBanner} pageBody`}>{recoveryBanner}</div>}
      {recovery.modal}
      {/* Fan rail on the left, mode tabs + curve to its right, mirroring the
          lighting page. The rail header shares grid row 1 with the tabs so both
          columns start at the same line. Capped at --page-max (pageBody) so the
          page matches every other view's width. */}
      <div className={`${styles.body} ${fansCollapsed ? styles.bodyFansCollapsed : ''} pageBody`} ref={bodyRef}>
        {/* Mode tabs and saved presets share one flex row: the presets keep
            their column width until the tab bar needs the space. */}
        <div className={styles.topRow} ref={topRowRef}>
          <div className={`${styles.tabsCell} ${styles.tabsAnchor}`} ref={modeMenuAnchorRef}>
            <ViewHeader
              title={t('cooling.title')}
              tabs={modeTabs}
              activeTab={activeTabKey}
              onTabChange={handleTabChange}
              onTabHover={setHoveredTab}
              tabActions={(
                <PresetToolbar
                  rail
                  presets={presets}
                  activeId={activePresetId}
                  presetCount={presets.length}
                  showHistory
                  canUndo={canUndo && !historyBusy && pendingSpeedWrites === 0}
                  canRedo={canRedo && !historyBusy && pendingSpeedWrites === 0}
                  onUndo={() => { void handleUndo(); }}
                  onRedo={() => { void handleRedo(); }}
                  translationPrefix="cooling.presets"
                  onImport={importSources.length > 0 ? () => setImportDialogOpen(true) : undefined}
                  importLabelKey="cooling.presets.importOption"
                  importDisabled={calibrating}
                  onLoad={id => { void handlePresetLoadWithHistory(id); }}
                  onCreate={handlePresetCreate}
                  onRename={handlePresetRename}
                  onDelete={handlePresetDelete}
                  onExport={id => {
                    const preset = presets.find(p => p.id === id);
                    void exportCoolingPreset(id, preset?.name ?? id);
                  }}
                  onImportPresetFile={file => {
                    void (async () => {
                      const res = await importCoolingPreset(file);
                      if (res.kind === 'ok') {
                        await refreshCoolingConfig();
                        await loadPresets();
                      } else {
                        toast.push({ title: t(presetImportErrorKey(res.code)) });
                      }
                    })();
                  }}
                />
              )}
            />
            {modeMenuNode}
          </div>
        </div>
        <div className={styles.guardBar}>{guardPanel}</div>
        {fansCollapsed && (
          <div className={`${styles.paneHeader} ${styles.headerLeft} ${styles.headerStrip}`}>
            <PaneExpandButton
              icon={<Fan size={18} />}
              title={t('cooling.label.fan')}
              label={`${t('cooling.label.fan')}, ${visibleChannels.length}`}
              buttonRef={fansFocus.claim}
              controls={FAN_PANE_ID}
              onExpand={() => { fansFocus.request(); setFansCollapsed(false); }}
            />
          </div>
        )}
        {!fansCollapsed && (
        <div className={`${styles.paneHeader} ${styles.headerLeft}`}>
          <div className={styles.paneTitleGroup}>
            <PaneTitleButton title={t('cooling.label.fan')} buttonRef={fansFocus.claim} controls={FAN_PANE_ID} onCollapse={() => { fansFocus.request(); railSearch.close(); setFansCollapsed(true); }} />
            <Badge label={String(visibleChannels.length)} compact color="var(--text-dim)" />
          </div>
          <div className={styles.fanHeaderActions}>
            {/* Icon-only, matching the lighting rail: too narrow for labels. */}
            {selectableFanIds.length > 0 && (
              <HoverTooltip body={allFansSelected ? t('lightingOnboarding.selectNone') : t('lighting.pane.selectAllControlled')} side="bottom">
                <Button
                  tone="ghost"
                  size="sm"
                  icon={allFansSelected ? <Ban /> : <CheckCheck />}
                  aria-label={allFansSelected ? t('lightingOnboarding.selectNone') : t('lighting.pane.selectAllControlled')}
                  onClick={() => setSelectedFanIds(allFansSelected ? new Set() : new Set(selectableFanIds))}
                />
              </HoverTooltip>
            )}
            {showFanGroupToggle && (
              <HoverTooltip body={anyFanGroupExpanded ? t('lighting.pane.collapseGroups') : t('lighting.pane.expandGroups')} side="bottom">
                <Button
                  tone="ghost"
                  size="sm"
                  icon={anyFanGroupExpanded ? <ChevronsDownUp /> : <ChevronsUpDown />}
                  aria-label={anyFanGroupExpanded ? t('lighting.pane.collapseGroups') : t('lighting.pane.expandGroups')}
                  onClick={toggleAllFanGroups}
                />
              </HoverTooltip>
            )}
            {(selectableFanIds.length > 0 || showFanGroupToggle) && <span className={styles.headerSep} aria-hidden />}
            <RailSearchButton open={railSearch.open} onToggle={railSearch.toggle} label={t('cooling.fan.search')} />
            <HoverTooltip
              body={hideUncontrolled ? t('cooling.hidden.show') : t('cooling.hidden.hide')}
              side="bottom"
            >
              <Button
                tone="ghost"
                size="sm"
                icon={hideUncontrolled ? <EyeOff /> : <Eye />}
                aria-label={hideUncontrolled ? t('cooling.hidden.show') : t('cooling.hidden.hide')}
                aria-pressed={hideUncontrolled}
                data-coachmark={UNRESPONSIVE_HINT_ID}
                onClick={() => {
                  unresponsiveHint.dismiss();
                  hiddenFansHint.dismiss();
                  setHiddenFansHintOpen(false);
                  pushHistory('eye');
                  updateUiSettings({ showUncontrolledCoolingDevices: hideUncontrolled });
                }}
              />
            </HoverTooltip>
            <span className={styles.headerSep} aria-hidden />
            <HoverTooltip
              body={calibrating ? t('cooling.calibrate.running').split('-')[0].trim() : t('cooling.calibrate.button')}
              side="bottom"
            >
              <Button
                tone="ghost"
                size="sm"
                icon={<Gauge />}
                aria-label={t('cooling.calibrate.button')}
                disabled={calibrating}
                data-coachmark={CALIBRATE_HINT_ID}
                onClick={() => { calibrateHint.dismiss(); setCalConfirmOpen(true); }}
              />
            </HoverTooltip>
          </div>
        </div>
        )}
        <div className={`${styles.paneHeader} ${styles.headerRight}`}>
          <span className={styles.paneTitle}>{view3d ? t('cooling.view.airflow') : t('cooling.label.curves')}</span>
          {/* What a curve press would apply to, in the lighting page's wording. */}
          <Badge label={selectedFanLabel} compact color="var(--text-dim)" />
          {offStatusCard}
          <ViewSwitch
            className={styles.viewSwitch}
            ariaLabel={t('cooling.case3d.viewSwitch')}
            value={view3d ? VIEW_3D : VIEW_2D}
            labels={{ '2d': t('cooling.view.curves'), '3d': t('cooling.view.airflow') }}
            onChange={next => setView3d(next === VIEW_3D)}
          />
        </div>
        {fansCollapsed && (
          <PaneStrip className={styles.fanStrip} count={visibleChannels.length}>
            <FanStripIndicators channels={visibleChannels} selectedIds={selectedFanIds} label={t('cooling.label.fan')} onSelect={selectFanFromStrip} />
          </PaneStrip>
        )}
        <aside className={styles.fanSidebar} id={FAN_PANE_ID}>
          {calibrationResults && !calibrating && (
            <div className={styles.calibrationResults}>
              <div className={styles.calibrationResultsHeader}>
                <span>{t('cooling.calibrate.done')}</span>
                <button type="button" className={styles.dismissBtn} onClick={dismissResults}>×</button>
              </div>
              {calibrationResults.map(r => (
                <div key={r.fanId} className={styles.calibrationResultRow}>
                  <span className={styles.calFanId}>{channels.find(c => c.id === r.fanId)?.name ?? r.fanId}</span>
                  {r.classification === 'Unresponsive' ? (
                    <span className={`${styles.calBadge} ${styles.calUnresponsive}`}>
                      <Unplug size={12} aria-hidden="true" />
                      {t('cooling.calibrate.class.unresponsive')}
                    </span>
                  ) : (
                    <span className={styles.calRange}>{r.minRpm}-{r.maxRpm} RPM</span>
                  )}
                </div>
              ))}
            </div>
          )}

          {railSearch.open && (
            <RailSearchField
              className={styles.railSearch}
              query={railSearch.query}
              onChange={railSearch.setQuery}
              onClose={railSearch.close}
              placeholder={t('cooling.fan.searchPlaceholder')}
            />
          )}
          <div className={styles.fanListWrap}>
            {calibrating && (
              <div className={styles.calibrationOverlay} role="status" aria-live="polite">
                <div className={styles.calibrationOverlayInner}>
                  <div className={styles.calibrationSpinner} />
                  <div className={styles.calibrationOverlayTitle}>
                    {t('cooling.calibrate.running').split('-')[0].trim()}
                  </div>
                  <div className={styles.calibrationOverlayHint}>
                    {t('cooling.calibrate.locked')}
                  </div>
                </div>
              </div>
            )}
            <div
              /* `inert` locks the subtree from every input path (mouse,
                 keyboard, AT focus). React 19 treats it as a real boolean
                 prop. */
              inert={calibrating || undefined}
              aria-hidden={calibrating || undefined}
              className={`${styles.fanList} ${calibrating ? styles.fanGridDisabled : ''}`}
            >
            {(() => {
              // Group headers report members from the unfiltered list, so a
              // group still accounts for the fans the eye is holding back.
              const allByBlock = new Map<string, FanChannel[]>();
              for (const ch of orderedChannels) {
                const key = blockIdOf(ch);
                const bucket = allByBlock.get(key);
                if (bucket) bucket.push(ch); else allByBlock.set(key, [ch]);
              }
              const groupBlockIds = (groupId: string) =>
                fanGroups.find(g => g.id === groupId)?.members ?? [];
              // Every fan lands in a block: its device, or the synthetic block
              // the board's own headers share.
              const groups = new Map<string, FanChannel[]>();
              for (const ch of visibleChannels) {
                const key = blockIdOf(ch);
                if (!groups.has(key)) groups.set(key, []);
                groups.get(key)!.push(ch);
              }
              // A group is ONE block, so dragging it moves the whole device and
              // its ports never split.
              const blockIds = Array.from(groups.keys());

              const expand = (blockId: string): string[] => {
                const memberIds = (groups.get(blockId) ?? []).map(c => c.id);
                const ordered = fanOrder.filter(id => memberIds.includes(id));
                return ordered.length > 0 ? ordered : memberIds;
              };
              // Rail arrangement: hub and board blocks that no user group claims
              // stay at the top level, each user group sits where the user
              // dropped it, and a group row's members are the blocks and groups
              // it holds. A block is ONE row, so dragging it moves the whole
              // device; the groups a user makes INSIDE it live in its own list.
              const rootRows = groupedRows(blockIds, id => id, fanGroups);
              const arrangement = arrangementOf(rootRows);
              const innerArrangements = new Map<string, Arrangement>(blockIds.map(blockId =>
                [blockId, arrangementOf(groupedRows(expand(blockId), id => id, fanGroups, blockId))]));
              const siblingsIn = (container: string | null): readonly string[] => {
                if (container === null) return arrangement.rowIds;
                if (container in arrangement.groupMembers) return arrangement.groupMembers[container];
                const inner = innerArrangements.get(container);
                if (inner) return inner.rowIds;
                for (const arr of innerArrangements.values()) {
                  if (container in arr.groupMembers) return arr.groupMembers[container];
                }
                return [];
              };
              const fansOfRows = (arr: Arrangement, ids: readonly string[]): FanChannel[] => ids.flatMap(id => {
                if (id in arr.groupMembers) return fansOfRows(arr, arr.groupMembers[id]);
                if (arr === arrangement) return expand(id).map(fid => channels.find(c => c.id === fid)).filter((c): c is FanChannel => c !== undefined);
                const ch = channels.find(c => c.id === id);
                return ch ? [ch] : [];
              });
              const fansIn = (arr: Arrangement, groupId: string) => fansOfRows(arr, arr.groupMembers[groupId] ?? []);

              // A fan's row sits in its own hub or board block, or in a user
              // group inside it; the fan only ever moves among those groups.
              const containerOfFan = (ch: FanChannel) => groupOf(fanGroups, ch.id)?.id ?? blockIdOf(ch);
              // A search hides siblings, which a new group anchors among.
              const groupFans = (fans: readonly FanChannel[]): (() => void) | undefined => {
                const first = fans[0];
                if (!first || railSearch.active) return undefined;
                const container = containerOfFan(first);
                if (fans.some(c => containerOfFan(c) !== container) || !canGroupIn(fanGroups, container)) return undefined;
                return () => setFanGroups(groupRows(fanGroups, t('cooling.fan.groupDefaultName'), container, fans.map(c => c.id), siblingsIn(container)));
              };
              const groupMoveFor = (ch: FanChannel): GroupMove | undefined => {
                if (railSearch.active) return undefined;
                const current = groupOf(fanGroups, ch.id);
                const hardware = blockIdOf(ch);
                const reachable = fanGroups.filter(g => g.id !== current?.id && hardwareContainerOf(fanGroups, g.id) === hardware);
                return {
                  targets: reachable.map(g => ({ id: g.id, name: g.name })),
                  onMove: (groupId: string) => setFanGroups(moveBlock(fanGroups, ch.id, groupId, Number.MAX_SAFE_INTEGER)),
                  onRemove: current
                    ? { name: current.name, run: () => setFanGroups(moveBlock(fanGroups, ch.id, null, 0)) }
                    : undefined,
                  onGroup: groupFans([ch]),
                };
              };
              // A hub or board block is a group in its own right: it only
              // enters a top-level group, and none while it holds a group.
              const blockGroupMove = (blockId: string): GroupMove | undefined => {
                if (railSearch.active) return undefined;
                const current = groupOf(fanGroups, blockId);
                const holds = groupsIn(fanGroups, blockId).length > 0;
                const targets = holds ? [] : fanGroups.filter(g => g.id !== current?.id && g.parent == null);
                return {
                  targets: targets.map(g => ({ id: g.id, name: g.name })),
                  onMove: (groupId: string) => setFanGroups(moveBlock(fanGroups, blockId, groupId, Number.MAX_SAFE_INTEGER)),
                  onRemove: current
                    ? { name: current.name, run: () => setFanGroups(moveBlock(fanGroups, blockId, null, 0)) }
                    : undefined,
                  onGroup: !holds && current === null && canGroupIn(fanGroups, null)
                    ? () => setFanGroups(groupRows(fanGroups, t('cooling.fan.groupDefaultName'), null, [blockId], arrangement.rowIds))
                    : undefined,
                };
              };
              // The same gate a card's own click has, over a group's members.
              const selectAllFor = (fans: readonly FanChannel[]) => {
                const ids = fans.filter(c => c.classification !== 'Fixed' && !c.readOnly).map(c => c.id);
                return ids.length > 0 ? { count: ids.length, run: () => setSelectedFanIds(new Set(ids)) } : undefined;
              };
              const bulkFor = (ch: FanChannel): FanBulkSelection | undefined => {
                const bulk = bulkForFan(ch);
                if (!bulk) return undefined;
                return { ...bulk, group: groupFans(channels.filter(c => selectedFanIds.has(c.id))) };
              };

              const renderFanCard = (ch: FanChannel, drag: SortableRowArgs) => (
                <FanCard key={ch.id} channel={ch} state={fanStates[ch.id]} curves={curves} hazard={hazardByFan[ch.id]}
                  compact
                  presetTarget={presetTargets.has(ch.id)}
                  pulseSeq={pulse.ids.has(ch.id) ? pulse.seq : undefined}
                  selected={selectedFanIds.has(ch.id)}
                  onSelect={additive => selectFan(ch.id, additive)}
                  calibrating={calibrating}
                  canCreateCurve={curves.length < MAX_CURVES}
                  highlighted={highlightedFanIds.has(ch.id)}
                  hubMode={ch.deviceId ? hubModes[ch.deviceId] : undefined}
                  hubSupportsFirmware={ch.deviceId?.startsWith('np50:') || ch.deviceId?.startsWith('qseries:')}
                  hubSupportsBios={!ch.deviceId?.startsWith('np50:') && !ch.deviceId?.startsWith('corsair:')}
                  onSetMode={v => applyFanMode(ch.id, v)}
                  onCreateCurve={() => createCurveAndAssign(ch.id)}
                  onRename={handleRename}
                  onSpeedChange={handleSpeedChange}
                  onSpeedGestureEnd={endSpeedDrag}
                  onTogglePin={handleTogglePin}
                  onToggleControlled={handleSetFanControlled}
                  onHideUnresponsive={hideUncontrolled ? undefined : hideUnresponsiveFromMenu}
                  onSelectOnly={() => setSelectedFanIds(new Set([ch.id]))}
                  bulk={bulkFor(ch)}
                  onSetRole={handleSetRole}
                  onClearOffset={handleClearOffset}
                  drag={drag}
                  groupMove={groupMoveFor(ch)}
                />
              );

              const persistOrder = (order: string[]) => {
                setFanOrder(order);
                if (serviceOnline) updateUiSettings({ fanChannelOrder: order });
              };
              // One drop rewrites both halves: which group holds which row, and
              // the flat fan order the page persists.
              const handleArrange = (next: Arrangement) => {
                setFanGroups(applyArrangement(fanGroups, next, null));
                const expandRow = (id: string): string[] => id in next.groupMembers
                  ? (next.groupMembers[id] ?? []).flatMap(expandRow)
                  : expand(id);
                persistOrder([...next.rowIds.flatMap(expandRow), ...hiddenFanIds]);
              };

              // The user group header, for a group at the top level or inside
              // a block: `arr` is the list it sits in.
              const renderUserGroup = (arr: Arrangement, groupId: string, a: SortableRowArgs, children: ReactNode, isDropTarget: boolean) => {
                const group = fanGroups.find(g => g.id === groupId);
                if (!group) return null;
                // A group holding nothing the eye lets through goes with its
                // members. One the user just made is empty, not hidden, so it
                // stays put as a drop target. Nested groups count with their parent.
                // A top-level group holds blocks, one inside a block holds fans.
                const allIn = (id: string): FanChannel[] => [
                  ...groupBlockIds(id).flatMap(m => allByBlock.get(m) ?? orderedChannels.filter(c => c.id === m)),
                  ...groupsIn(fanGroups, id).flatMap(g => allIn(g.id)),
                ];
                const groupAll = allIn(groupId);
                if (hideUncontrolled && groupAll.length > 0
                  && groupAll.every(isHiddenFan)) return null;
                const members = fansIn(arr, groupId);
                if (railSearch.active && members.length === 0) return null;
                return (
                  <FanGroupHeader
                    name={group.name}
                    count={members.length}
                    hasUncontrolled={groupAll.some(c => c.controlled === false)}
                    collapsed={isFanGroupCollapsed(groupId)}
                    onToggleCollapsed={() => toggleFanGroup(groupId)}
                    groupControlled={members.some(c => c.controlled !== false)}
                    onToggleControlled={() => {
                      const target = !members.some(c => c.controlled !== false);
                      if (flagWouldChange(members.map(c => c.id), 'controlled', target)) pushHistoryFor(members.map(c => c.id), 'flags', 'config');
                      for (const c of members) writeControlled(c.id, target);
                    }}
                    groupPinned={members.some(c => c.pinned)}
                    onTogglePin={() => {
                      const target = !members.some(c => c.pinned);
                      if (flagWouldChange(members.map(c => c.id), 'pinned', target)) pushHistoryFor(members.map(c => c.id), 'flags');
                      for (const c of members) writePin(c.id, target);
                    }}
                    onRename={name => setFanGroups(renameGroup(fanGroups, groupId, name))}
                    onDelete={() => setFanGroups(removeGroup(fanGroups, groupId))}
                    onSelectAll={selectAllFor(members)}
                    dropTarget={isDropTarget}
                    drag={a}
                  >
                    <div className={styles.fanGroupChildren}>{children}</div>
                  </FanGroupHeader>
                );
              };

              const renderBlock = (blockId: string, a: SortableRowArgs) => {
                const list = groups.get(blockId) ?? [];
                // On the board's block deviceName carries the rename and nothing
                // else, so an un-renamed one has no name to reset to.
                const custom = list[0]?.deviceName;
                const isBoard = blockId === MOTHERBOARD_BLOCK_ID;
                const wirelessMac = blockId.startsWith(WIRELESS_DEVICE_PREFIX) ? blockId.slice(WIRELESS_DEVICE_PREFIX.length) : null;
                const inner = innerArrangements.get(blockId) ?? { rowIds: expand(blockId), groupMembers: {} };
                // A drop inside this block rewrites its groups and the flat fan
                // order: this block's fans in their new order, the rest as they were.
                const handleInnerArrange = (next: Arrangement) => {
                  setFanGroups(applyArrangement(fanGroups, next, blockId));
                  const expandRow = (id: string): string[] => id in next.groupMembers
                    ? (next.groupMembers[id] ?? []).flatMap(expandRow)
                    : [id];
                  const memberIds = list.map(c => c.id);
                  const newIds = next.rowIds.flatMap(expandRow);
                  const firstIdx = fanOrder.findIndex(id => memberIds.includes(id));
                  const without = fanOrder.filter(id => !memberIds.includes(id));
                  const at = firstIdx < 0 ? without.length : firstIdx;
                  persistOrder([...without.slice(0, at), ...newIds, ...without.slice(at)]);
                };
                return (
                  <FanGroupHeader
                    searchAnchor={coolingGroupAnchor(blockId)}
                    name={isBoard
                      ? (custom || boardBlockName)
                      : fanDeviceGroupName(blockId, custom)}
                    icon={<DeviceGroupIcon id={blockId} iconType={list[0]?.isGpu ? 'gpu' : undefined} />}
                    count={list.length}
                    hasUncontrolled={(allByBlock.get(blockId) ?? []).some(c => c.controlled === false)}
                    collapsed={isFanGroupCollapsed(blockId)}
                    onToggleCollapsed={() => toggleFanGroup(blockId)}
                    groupControlled={list.some(c => c.controlled !== false)}
                    onToggleControlled={() => {
                      const target = !list.some(c => c.controlled !== false);
                      if (flagWouldChange(list.map(c => c.id), 'controlled', target)) pushHistoryFor(list.map(c => c.id), 'flags', 'config');
                      for (const c of list) writeControlled(c.id, target);
                    }}
                    groupPinned={list.some(c => c.pinned)}
                    onTogglePin={() => {
                      const target = !list.some(c => c.pinned);
                      if (flagWouldChange(list.map(c => c.id), 'pinned', target)) pushHistoryFor(list.map(c => c.id), 'flags');
                      for (const c of list) writePin(c.id, target);
                    }}
                    onRename={name => handleRename(blockId, name)}
                    onIdentify={wirelessMac != null ? () => handleIdentifyChain(wirelessMac) : undefined}
                    identifying={wirelessMac != null && !!identifyingChains[wirelessMac]}
                    onResetName={(isBoard ? custom != null : list[0]?.originalDeviceName != null)
                      ? () => handleRename(blockId, '')
                      : undefined}
                    onSelectAll={selectAllFor(list)}
                    groupMove={blockGroupMove(blockId)}
                    drag={a}
                  >
                    <div className={styles.fanGroupChildren}>
                      <GroupedSortableList
                        disabled={railSearch.active}
                        arrangement={inner}
                        onArrange={handleInnerArrange}
                        renderBlock={(fanId, fa) => {
                          const ch = channels.find(c => c.id === fanId);
                          if (!ch) return null;
                          return renderFanCard(ch, fa);
                        }}
                        renderGroup={(groupId, ga, children, isDropTarget) => renderUserGroup(inner, groupId, ga, children, isDropTarget)}
                      />
                    </div>
                  </FanGroupHeader>
                );
              };

              return (
                <>
                  {railSearch.active && visibleChannels.length === 0 && (
                    <p className={styles.railSearchEmpty}>{t('cooling.fan.noMatches')}</p>
                  )}
                  {blockIds.length > 0 && (
                    <GroupedSortableList
                      disabled={railSearch.active}
                      arrangement={arrangement}
                      onArrange={handleArrange}
                      renderBlock={renderBlock}
                      nestGroups
                      groupBlock={id => groups.has(id)}
                      holdsGroup={id => groupsIn(fanGroups, id).length > 0}
                      renderGroup={(groupId, a, children, isDropTarget) => renderUserGroup(arrangement, groupId, a, children, isDropTarget)}
                    />
                  )}
                  {fanGroups.length < MAX_DEVICE_GROUPS && !railSearch.active && (
                    <button
                      type="button"
                      className={styles.addFanGroup}
                      onClick={() => setFanGroups(addGroup(fanGroups, t('cooling.fan.groupDefaultName')))}
                    >
                      <FolderPlus size={18} aria-hidden />
                      <span>{t('cooling.fan.groupAdd')}</span>
                    </button>
                  )}
                </>
              );
            })()}
            </div>
          </div>
        </aside>
        <div className={styles.curveCol}>
          {airflowWanted && (
            <AirflowHost apiRef={airflowRef} onSettled={onAirflowSettled}>
              {view3d ? shared => (
            <ErrorBoundary label={t('cooling.view.airflow')} resetKey={VIEW_3D} fallback={null} onError={() => setCase3dFailed(true)}>
            <Suspense fallback={null}>
            <CoolingAutoResolve>
              {autoResolve => (
            <Suspense fallback={null}>
              <CoolingCase3D
                autoResolve={autoResolve}
                channels={channels}
                selectedChannelId={selectedFanIds.size === 1 ? [...selectedFanIds][0] : null}
                selectedChannelIds={[...selectedFanIds]}
                flowMode={settings.coolingFlowMode}
                onFlowModeChange={mode => updateUi({ coolingFlowMode: mode })}
                collisionShapes={settings.coolingCollisionShapes}
                onCollisionShapesChange={on => updateUi({ coolingCollisionShapes: on })}
                onSelectChannel={id => setSelectedFanIds(new Set([id]))}
                onClearSelection={() => setSelectedFanIds(new Set())}
                shared={shared}
                onBeforeEdit={(group, slotKeys) => (slotKeys ? pushHistoryFor(slotKeys, group) : pushHistory(group))}
              />
            </Suspense>
              )}
            </CoolingAutoResolve>
            </Suspense>
            </ErrorBoundary>
              ) : null}
            </AirflowHost>
          )}
          {!view3d && (
          <>
          {case3dFailed && settings.coolingView3d && <Notice tone="warning" role="status">{t('cooling.case3d.crashed')}</Notice>}
          {/* Curve buttons are their own section under the "Curve" title; the
              editor below is a separate section with its own heading. With
              fans selected, the highlight follows what THEY are wearing, and
              goes away entirely when their curves disagree. */}
          <div className={styles.curvePickerSection}>
            <CurveSelector
              curves={curves}
              selectedCurveId={effectiveCurveId}
              curveFanCounts={curveFanCounts}
              onSelect={handleCurveSelect}
              onAdd={() => { addCurve(); }}
            />
          </div>
          <div className={styles.curveEditorHeader}>
            <span className={styles.paneTitle}>{t('cooling.label.curveEditor')}</span>
            {curveEditorInert && selectedCurve && !curveManaged && (
              <span className={styles.curveEditorHint}>{t('cooling.curves.noCurveSelected')}</span>
            )}
            {curveManaged && <span className={styles.curveEditorHint}>{t('cooling.guard.managedCurve')}</span>}
          </div>
          {selectedCurve ? (
            <div
              className={curveEditorInert ? styles.curveEditorInert : undefined}
              aria-disabled={curveEditorInert || undefined}
            >
              <CurveCard
                key={selectedCurve.id}
                readOnly={curveManaged}
                curve={selectedCurve}
                allCurves={curves}
                sources={sources}
                channels={channels}
                syncExcludedIds={syncExcludedIds}
                onChange={curveEditorInert || curveManaged ? noopCurveEdit : handleCurveEdit}
                onCommit={endHistoryGesture}
                onDelete={curveEditorInert || curveManaged ? noopCurveEdit : () => deleteCurve(selectedCurve.id)}
                onResetPreset={selectedCurve.preset
                  ? (curveEditorInert || curveManaged ? noopCurveEdit : () => handleResetPresetCurve(selectedCurve.preset!))
                  : undefined}
              />
            </div>
          ) : (
            <p className={styles.curvesEmpty}>{t('cooling.curves.empty')}</p>
          )}
          </>
          )}
        </div>

      </div>
      <ImportDialog
        open={importDialogOpen}
        onClose={() => setImportDialogOpen(false)}
        title={t('coolingImport.title')}
        sources={importSources}
        onImported={() => { void refreshCoolingConfig(); }}
      />
      {showCalibrateHint && (
        <Coachmark
          hintId={CALIBRATE_HINT_ID}
          target={CALIBRATE_HINT_SELECTOR}
          boundary={contentBelowTabs}
          title={t('cooling.calibrateHint.title')}
          body={t('cooling.calibrateHint.body')}
          dismissLabel={t('onboarding.hint.dismiss')}
          onDismiss={calibrateHint.dismiss}
        />
      )}
      {showHiddenFansHint && (
        <Coachmark
          hintId={HIDDEN_FANS_HINT_ID}
          target={HIDDEN_FANS_HINT_SELECTOR}
          boundary={contentBelowTabs}
          title={t('cooling.hiddenFansHint.title')}
          body={t('cooling.hiddenFansHint.body')}
          dismissLabel={t('onboarding.hint.dismiss')}
          onDismiss={() => { hiddenFansHint.dismiss(); setHiddenFansHintOpen(false); }}
        />
      )}
      {showUnresponsiveHint && (
        <Coachmark
          hintId={UNRESPONSIVE_HINT_ID}
          target={UNRESPONSIVE_HINT_SELECTOR}
          boundary={contentBelowTabs}
          title={t('cooling.unresponsiveHint.title')}
          body={t('cooling.unresponsiveHint.body')}
          dismissLabel={t('onboarding.hint.dismiss')}
          onDismiss={unresponsiveHint.dismiss}
        />
      )}
      <ConfirmModal
        open={pendingSource !== null}
        destructive={false}
        size="wider"
        enterOnPrimary
        title={t('cooling.curve.sourceSplit.title')}
        message={t('cooling.curve.sourceSplit.message', {
          curve: curves.find(c => c.id === pendingSource?.curveId)?.name ?? '',
          source: sources.find(s => s.id === pendingSource?.sourceId)?.name ?? '',
        })}
        confirmLabel={t(pluralKey('cooling.curve.sourceSplit.applyAll', language, pendingSource ? fanIdsOnCurve(pendingSource.curveId).length : 0), {
          count: pendingSource ? fanIdsOnCurve(pendingSource.curveId).length : 0,
        })}
        primaryAction={{
          label: t('cooling.curve.sourceSplit.newCurve'),
          onSelect: splitCurveForSelection,
          disabled: curves.length >= MAX_CURVES,
          disabledReason: t('cooling.curves.maxReached', { max: MAX_CURVES }),
        }}
        onCancel={() => setPendingSource(null)}
        onConfirm={applySourceToAll}
      />
      <ConfirmModal
        open={calConfirmOpen && !calibrating}
        destructive={false}
        title={t('cooling.calibrate.confirmTitle')}
        message={t('cooling.calibrate.confirmMessage')}
        note={t('cooling.calibrate.locked')}
        confirmLabel={t('cooling.calibrate.confirmStart')}
        onCancel={() => setCalConfirmOpen(false)}
        onConfirm={runCalibration}
      />
    </div>
  );
}
