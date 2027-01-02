import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  applyProfile, fetchCurves, fetchFanChannels, fetchProfiles, fetchTemperatureSources,
  releaseFanAuto,
  renameFan as apiRenameFan,
  resetPresetCurve as apiResetPresetCurve,
  setFanSpeed as apiSetFanSpeed,
  setFanPin as apiSetFanPin,
  setFanControlled as apiSetFanControlled,
  setFanRole as apiSetFanRole,
  type CurveHazard, type FanChannel, type FanRole, type HealState, type TemperatureSource,
} from '../../../../api/cooling';
import { useCurveSave } from '../../../../hooks/useCurveSave';
import { latestError } from '../page/guardUtils';
import { useThermalGuard } from '../../../../hooks/useThermalGuard';
import {
  getNp50ConnectionState,
  np50HubModeFromName,
  setNp50FirmwareControl,
  setNp50LiveCoolingMode,
  NP50_LIVE_MODE_SOFTWARE,
} from '../../../../api/np50';
import {
  setMiniHubLiveCoolingMode,
  MINIHUB_LIVE_MODE_MOTHERBOARD,
  MINIHUB_LIVE_MODE_SOFTWARE,
} from '../../../../api/minihub';
import {
  getQSeriesState,
  setQSeriesControlMode,
  QSERIES_MODE_SOFTWARE,
  QSERIES_MODE_MOTHERBOARD,
  QSERIES_MODE_FIRMWARE,
} from '../../../../api/qseries';
import { useCoolingRealtime } from '../../../../hooks/useCooling';
import { useCoolingCurves } from '../../../../hooks/useCoolingCurves';
import { usePanelIdSet } from '../../../../hooks/usePanelIdSet';
import { useMultiplex, useTopicCallback } from '../../../../hooks/useMultiplexSocket';
import { useServiceState } from '../../../../hooks/useServiceState';
import { useTempSensorPrefs } from '../../../../hooks/useUiSettings';
import { publishControlSync, subscribeControlSync } from '../../../../lib/controlSync';
import { defaultCurveSourceId } from '../../../../lib/tempSensorResolver';
import { curveDefsFromApi, curveDefToApi, newCurve, MAX_CURVES, type CurveDef, type FanState } from '../../../../types/cooling';
import { loadCoolingCache, saveCoolingCache, setCachedCoolingActivePreset } from '../coolingCache';
import { isCoolingModeKey, type CoolingModeKey } from '../page/coolingModes';
import type { FanBulkSelection, FanCardHubMode } from '../page/FanCard';

// Optimistic-lock window shared with CoolingPage / CoolingWidget: after a
// local preset change, stale topic / control-sync pushes are ignored for this
// long so they can't snap the UI back mid-transition.
const PRESET_LOCK_MS = 1500;
const NO_HAZARDS: CurveHazard[] = [];

export interface CoolingImmersiveController {
  /** Critical hazards in the saved config; each flags its fan with a warning triangle. */
  hazards: CurveHazard[];
  /** What the last heal changed, while the service still holds its snapshot. */
  healNotice: HealState | null;
  /** The service still holds an undo snapshot for that heal. */
  undoAvailable: boolean;
  undoHeal: () => void;
  keepHeal: () => void;
  /** A failed save, heal or undo, for inline display (the panel tree has no toast provider). */
  error: string | null;
  channels: FanChannel[];
  sources: TemperatureSource[];
  curves: CurveDef[];
  fanStates: Record<string, FanState>;
  activeMode: CoolingModeKey | null;
  hubModes: Record<string, FanCardHubMode>;
  canAddCurve: boolean;
  /** The curve shown in the hero card; selecting also highlights the fans
   *  bound to it (same semantics as CoolingPage's selectedCurveId). */
  selectedCurveId: string | null;
  /** Server calibration in progress - fan controls must lock (same interlock
   *  as the desktop page's dimmed rail). */
  calibrating: boolean;
  /** Fans a bulk action targets, shared with the desktop page's rail. */
  selectedFanIds: Set<string>;
  /** Fans that can carry a selection; must match FanCard's own drivable rule. */
  selectableFanIds: string[];
  setSelectedFanIds: (ids: Set<string>) => void;
  toggleFanSelection: (id: string) => void;
  /** The whole selection's shared state, for a card acting on all of it. */
  bulkForFan: (ch: FanChannel) => FanBulkSelection | undefined;
  selectCurve: (id: string) => void;
  applyPreset: (key: CoolingModeKey) => void;
  setFanMode: (fanId: string, value: string) => void;
  createCurveAndAssign: (fanId: string) => void;
  addCurve: () => void;
  deleteCurve: (id: string) => void;
  saveCurve: (c: CurveDef) => void;
  resetPresetCurve: (presetKey: string) => void;
  renameFan: (id: string, name: string) => void;
  setFanSpeed: (id: string, speed: number) => void;
  setFanPin: (id: string, pinned: boolean) => void;
  setFanControlled: (id: string, controlled: boolean) => void;
  setFanRole: (id: string, role: FanRole) => void;
}

/**
 * Data layer for the cooling immersive view: CoolingPage's state +
 * transactional handlers minus the desktop-only concerns (wire DnD,
 * calibration, card reordering, settings modal). Seeds from the shared
 * localStorage cache for an instant first paint, then live-fetches and
 * resyncs on the 'cooling' / 'prefs' topics and cross-surface control-sync.
 */
export function useCoolingImmersive(): CoolingImmersiveController {
  const thermalGuard = useThermalGuard(true);
  const { save: saveCurveBody, error: saveError } = useCurveSave({
    onSaved: () => { thermalGuard.clearError(); },
  });
  const refreshRef = useRef<() => Promise<void>>(async () => {});
  const cachedSeed = useMemo(() => loadCoolingCache(), []);
  const [channels, setChannels] = useState<FanChannel[]>(() => cachedSeed.channels);
  const [sources, setSources] = useState<TemperatureSource[]>(() => cachedSeed.sources);
  const [curves, setCurves] = useState<CurveDef[]>(() => cachedSeed.curves);
  const [fanStates, setFanStates] = useState<Record<string, FanState>>(() => cachedSeed.fanStates);
  const [activeMode, setActiveMode] = useState<CoolingModeKey | null>(() => cachedSeed.activeMode);
  const [hubModes, setHubModes] = useState<Record<string, FanCardHubMode>>(() => cachedSeed.hubModes);
  // Seeded from the cached curves so a revisit paints the hero card
  // immediately (same as CoolingPage).
  const [selectedCurveId, setSelectedCurveId] = useState<string | null>(() => cachedSeed.curves[0]?.id ?? null);
  // Keyed on the id list: the realtime merge reallocates every channel each tick.
  const channelIdKey = useMemo(() => channels.map(c => c.id).join('|'), [channels]);
  const presentFanIds = useMemo(() => new Set(channelIdKey === '' ? [] : channelIdKey.split('|')), [channelIdKey]);
  const [selectedFanIds, setSelectedFanIds] = usePanelIdSet('nexus.cooling.selectedFans', 'coolingSelection', presentFanIds);
  const presetLockUntilRef = useRef(0);
  const activeProfileRef = useRef('');
  const tempPrefs = useTempSensorPrefs();
  const multiplex = useMultiplex();
  const serviceState = useServiceState(true, multiplex);
  const calibrating = serviceState.cooling?.calibrating ?? false;

  // The NP50 is the only hub with a mode read-back; re-read it on every
  // refresh. The hub doesn't broadcast mode changes, so a mode flipped from
  // another surface can still stay stale until the next cooling event - the
  // desktop page covers that gap with a 3s poll, the immersive deliberately
  // doesn't poll. Locked out briefly after our own hub writes so an in-flight
  // read of the pre-switch mode can't clobber the optimistic write-through.
  const hubModeLockUntilRef = useRef(0);
  const refreshNp50HubMode = useCallback(async () => {
    const state = await getNp50ConnectionState();
    if (!state?.deviceId) return;
    if (Date.now() < hubModeLockUntilRef.current) return;
    const kind = np50HubModeFromName(state.coolingMode);
    if (!kind) return;
    setHubModes(prev => prev[state.deviceId] === kind ? prev : { ...prev, [state.deviceId]: kind });
  }, []);

  // The Q-series pump reports its control mode (Software/Motherboard/
  // Firmware); re-read it on every refresh, same lock-out as the NP50.
  const refreshQSeriesHubMode = useCallback(async () => {
    const s = await getQSeriesState();
    if (!s?.connected || !s.deviceId) return;
    if (Date.now() < hubModeLockUntilRef.current) return;
    const kind: FanCardHubMode = s.controlMode === QSERIES_MODE_SOFTWARE ? 'software'
      : s.controlMode === QSERIES_MODE_FIRMWARE ? 'firmware'
      : 'motherboard';
    setHubModes(prev => prev[s.deviceId] === kind ? prev : { ...prev, [s.deviceId]: kind });
  }, []);

  const refresh = useCallback(async () => {
    const [fans, temps, saved, profiles] = await Promise.all([
      fetchFanChannels(),
      fetchTemperatureSources(),
      fetchCurves(),
      fetchProfiles(),
    ]);

    if (fans?.channels?.some(c => c.deviceId?.startsWith('np50:'))) {
      void refreshNp50HubMode();
    }
    if (fans?.channels?.some(c => c.deviceId?.startsWith('qseries:'))) {
      void refreshQSeriesHubMode();
    }

    if (profiles?.active && Date.now() >= presetLockUntilRef.current) {
      activeProfileRef.current = profiles.active;
      if (isCoolingModeKey(profiles.active)) setActiveMode(profiles.active);
    }

    if (fans?.channels) setChannels(fans.channels);

    // Both fetches must land before rebuilding the join - see CoolingPage.
    if (fans?.channels && saved?.curves) {
      const restored: Record<string, FanState> = {};
      for (const ch of fans.channels) {
        if (ch.mode === 'Manual') restored[ch.id] = { softwareControl: true, curveId: null };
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
  }, [refreshNp50HubMode, refreshQSeriesHubMode]);

  refreshRef.current = refresh;
  useEffect(() => { void refresh(); }, [refresh]);

  // Mirror the desktop page's stale-while-revalidate write-back so the next
  // open (here or on the dashboard) paints from the last-good snapshot.
  useEffect(() => {
    saveCoolingCache({ channels, curves, sources, fanStates, activeMode, hubModes });
  }, [channels, curves, sources, fanStates, activeMode, hubModes]);

  // Every cooling-config mutation lands a 'cooling' push from the service.
  const onCoolingTopic = useCallback(() => {
    if (Date.now() < presetLockUntilRef.current) return;
    void refresh();
  }, [refresh]);
  useTopicCallback('cooling', true, onCoolingTopic);

  // Profile switches broadcast on 'prefs'; refetch only when the active
  // profile actually changed instead of polling fetchProfiles.
  const onPrefsTopic = useCallback(() => {
    if (Date.now() < presetLockUntilRef.current) return;
    void (async () => {
      const profiles = await fetchProfiles();
      const next = profiles?.active ?? '';
      if (!next || next === activeProfileRef.current) return;
      activeProfileRef.current = next;
      void refresh();
    })();
  }, [refresh]);
  useTopicCallback('prefs', true, onPrefsTopic);

  useEffect(() => subscribeControlSync(event => {
    if (event.domain !== 'cooling') return;
    const next = event.activePreset ?? event.activeProfile;
    if (next && isCoolingModeKey(next) && Date.now() >= presetLockUntilRef.current) {
      activeProfileRef.current = next;
      setActiveMode(next);
    }
    void refresh();
  }), [refresh]);

  // Live RPM / duty merge from the realtime topic.
  const realtimeData = useCoolingRealtime(true);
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

  // The 'cooling-curves' topic streams inputTemperature per active curve at
  // ~1 Hz; merge those readings into the sources list so curve graphs track
  // live temps without refetching /cooling/sources.
  const curveCalcs = useCoolingCurves(true);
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

  // ── Handlers (ports of CoolingPage's transactional handlers) ─────────────

  const pushCurves = useCallback((defs: CurveDef[], states: Record<string, FanState>) => {
    const apiCurves = defs.map(c => curveDefToApi(
      c,
      Object.entries(states).filter(([, st]) => st.curveId === c.id).map(([fanId]) => ({ id: fanId, type: 'Fan' })),
    ));
    return saveCurveBody({ globalSpeedModifier: 1, curves: apiCurves });
  }, [saveCurveBody]);

  // When cooling is Off, any fan change other than reverting to BIOS snaps
  // the preset to Custom first so the curve writes land in the right state.
  const exitOffToCustomIfNeeded = useCallback(async () => {
    if (activeProfileRef.current !== 'off') return;
    setActiveMode('custom');
    activeProfileRef.current = 'custom';
    presetLockUntilRef.current = Date.now() + PRESET_LOCK_MS;
    publishControlSync({ domain: 'cooling', activePreset: 'custom' });
    await applyProfile('custom', 'exit-off');
  }, []);

  const applyPreset = useCallback((key: CoolingModeKey) => {
    // Pressing a preset also shows that preset's curve in the hero card
    // (same as the desktop page's preset tabs).
    const presetCurve = curves.find(c => c.preset === key);
    if (presetCurve) setSelectedCurveId(presetCurve.id);
    if (key === activeMode) return;
    // Lock first so pushes triggered by this write can't revert the
    // optimistic update below.
    presetLockUntilRef.current = Date.now() + PRESET_LOCK_MS;
    setActiveMode(key);
    activeProfileRef.current = key;
    publishControlSync({ domain: 'cooling', activePreset: key });
    // Seed the page's cache so a later navigation to /cooling paints the
    // right preset on first frame.
    setCachedCoolingActivePreset(key);
    void applyProfile(key).then(() => refresh()).catch(() => { /* best-effort */ });
  }, [activeMode, curves, refresh]);

  const toggleSoftwareControl = useCallback(async (fanId: string, enabled: boolean) => {
    if (enabled) {
      await exitOffToCustomIfNeeded();
      const nextStates = { ...fanStates, [fanId]: { softwareControl: true, curveId: null } };
      setFanStates(nextStates);
      await apiSetFanSpeed(fanId, 50, { source: 'seed', target: 'manual' });
    } else {
      const nextStates = { ...fanStates };
      delete nextStates[fanId];
      setFanStates(nextStates);
      await releaseFanAuto(fanId);
      await pushCurves(curves, nextStates);
    }
    const fans = await fetchFanChannels();
    if (fans?.channels) setChannels(fans.channels);
  }, [fanStates, curves, pushCurves, exitOffToCustomIfNeeded]);

  const assignCurve = useCallback(async (fanId: string, curveId: string | null) => {
    if (curveId !== null) await exitOffToCustomIfNeeded();
    setFanStates(prev => ({ ...prev, [fanId]: { ...prev[fanId], curveId } }));
    await pushCurves(curves, { ...fanStates, [fanId]: { ...fanStates[fanId], curveId } });
  }, [fanStates, curves, pushCurves, exitOffToCustomIfNeeded]);

  // Every selected fan in one write: pushCurves re-derives the active preset
  // service-side, so a write per fan would race that derivation.
  const assignCurveToFans = useCallback(async (ids: string[], curveId: string | null) => {
    if (ids.length === 0) return;
    // A hub must be in Software before the curve engine can drive it, and the
    // mode is one byte per hub - so one write per hub, not per fan.
    const hubs = new Set(
      ids.map(id => channels.find(c => c.id === id)?.deviceId).filter((d): d is string => !!d),
    );
    for (const deviceId of hubs) {
      if (!hubModes[deviceId] || hubModes[deviceId] === 'software') continue;
      if (deviceId.startsWith('np50:')) await setNp50LiveCoolingMode(NP50_LIVE_MODE_SOFTWARE);
      else if (deviceId.startsWith('minihub:')) await setMiniHubLiveCoolingMode(MINIHUB_LIVE_MODE_SOFTWARE);
      else if (deviceId.startsWith('qseries:')) await setQSeriesControlMode(QSERIES_MODE_SOFTWARE);
      hubModeLockUntilRef.current = Date.now() + PRESET_LOCK_MS;
      setHubModes(prev => ({ ...prev, [deviceId]: 'software' }));
    }
    // Unconditional, like the single-fan path's call before it delegates here:
    // binding a curve OR taking manual control is a change Off must yield to.
    await exitOffToCustomIfNeeded();
    const next = { ...fanStates };
    const needSpeedSeed: string[] = [];
    for (const id of ids) {
      if (!next[id]?.softwareControl) needSpeedSeed.push(id);
      next[id] = { ...next[id], softwareControl: true, curveId };
    }
    setFanStates(next);
    for (const id of needSpeedSeed) await apiSetFanSpeed(id, 50, { source: 'seed', target: curveId ? 'curve' : 'manual' });
    await pushCurves(curves, next);
    if (needSpeedSeed.length > 0) {
      const fans = await fetchFanChannels();
      if (fans?.channels) setChannels(fans.channels);
    }
  }, [channels, curves, fanStates, hubModes, pushCurves, exitOffToCustomIfNeeded]);

  // BIOS = release control; 'manual' = software control, no curve; curve id =
  // bind that curve; 'fw' = NP50 only. Same hub auto-switch semantics as
  // CoolingPage: the cooling mode is a single byte per hub, not per fan.
  const setFanMode = useCallback(async (fanId: string, value: string) => {
    const channel = channels.find(c => c.id === fanId);
    const deviceId = channel?.deviceId ?? null;
    const isNp50 = !!deviceId && deviceId.startsWith('np50:');
    const isMiniHub = !!deviceId && deviceId.startsWith('minihub:');
    const isQSeries = !!deviceId && deviceId.startsWith('qseries:');

    // NP50 has no motherboard BIOS hand-off of its own; both 'fw' and 'bios'
    // mean "hand the hub back to firmware control".
    if ((value === 'fw' || value === 'bios') && isNp50 && deviceId) {
      const wasSw = fanStates[fanId]?.softwareControl ?? false;
      if (wasSw) await toggleSoftwareControl(fanId, false);
      await setNp50FirmwareControl();
      hubModeLockUntilRef.current = Date.now() + PRESET_LOCK_MS;
      setHubModes(prev => ({ ...prev, [deviceId]: 'firmware' }));
      return;
    }

    // Q-series pump: FW Control = the cooler's onboard firmware temperature
    // curve (distinct from BIOS/motherboard, which the pump also offers).
    if (value === 'fw' && isQSeries && deviceId) {
      const wasSw = fanStates[fanId]?.softwareControl ?? false;
      if (wasSw) await toggleSoftwareControl(fanId, false);
      await setQSeriesControlMode(QSERIES_MODE_FIRMWARE);
      hubModeLockUntilRef.current = Date.now() + PRESET_LOCK_MS;
      setHubModes(prev => ({ ...prev, [deviceId]: 'firmware' }));
      return;
    }

    if (value === 'bios') {
      if (isMiniHub && deviceId) {
        await setMiniHubLiveCoolingMode(MINIHUB_LIVE_MODE_MOTHERBOARD);
        hubModeLockUntilRef.current = Date.now() + PRESET_LOCK_MS;
        setHubModes(prev => ({ ...prev, [deviceId]: 'motherboard' }));
      }
      if (isQSeries && deviceId) {
        await setQSeriesControlMode(QSERIES_MODE_MOTHERBOARD);
        hubModeLockUntilRef.current = Date.now() + PRESET_LOCK_MS;
        setHubModes(prev => ({ ...prev, [deviceId]: 'motherboard' }));
      }
      const wasSw = fanStates[fanId]?.softwareControl ?? false;
      if (wasSw) await toggleSoftwareControl(fanId, false);
      return;
    }

    // 'manual' or a curve id - the hub must be in Software for the curve
    // engine to actually push duty cycles in.
    if (deviceId && hubModes[deviceId] && hubModes[deviceId] !== 'software') {
      if (isNp50) await setNp50LiveCoolingMode(NP50_LIVE_MODE_SOFTWARE);
      else if (isMiniHub) await setMiniHubLiveCoolingMode(MINIHUB_LIVE_MODE_SOFTWARE);
      else if (isQSeries) await setQSeriesControlMode(QSERIES_MODE_SOFTWARE);
      hubModeLockUntilRef.current = Date.now() + PRESET_LOCK_MS;
      setHubModes(prev => ({ ...prev, [deviceId]: 'software' }));
    }

    await exitOffToCustomIfNeeded();
    const targetCurveId = value === 'manual' ? null : value;
    const wasSw = fanStates[fanId]?.softwareControl ?? false;
    if (!wasSw) {
      const nextStates = { ...fanStates, [fanId]: { softwareControl: true, curveId: targetCurveId } };
      setFanStates(nextStates);
      await apiSetFanSpeed(fanId, 50, { source: 'seed', target: targetCurveId ? 'curve' : 'manual' });
      await pushCurves(curves, nextStates);
      const fans = await fetchFanChannels();
      if (fans?.channels) setChannels(fans.channels);
    } else {
      await assignCurve(fanId, targetCurveId);
    }
  }, [channels, fanStates, curves, hubModes, pushCurves, toggleSoftwareControl, assignCurve, exitOffToCustomIfNeeded]);

  const addCurve = useCallback(() => {
    if (curves.length >= MAX_CURVES) return;
    const id = `curve-${Date.now()}`;
    const c = newCurve(id);
    c.sourceId = defaultCurveSourceId(sources, tempPrefs.cpuId);
    // Append so new curves land at the end of the selector list (same order
    // as the desktop page); show it in the hero card right away.
    const next = [...curves, c];
    setCurves(next);
    setSelectedCurveId(id);
    void pushCurves(next, fanStates);
  }, [curves, sources, fanStates, pushCurves, tempPrefs.cpuId]);

  // Create a curve and bind it to the fan in one shot so pushCurves sees both
  // the new curve AND the fan's assignment in the same write.
  const createCurveAndAssign = useCallback(async (fanId: string) => {
    if (curves.length >= MAX_CURVES) return;
    await exitOffToCustomIfNeeded();
    const id = `curve-${Date.now()}`;
    const c = newCurve(id);
    c.sourceId = defaultCurveSourceId(sources, tempPrefs.cpuId);
    const nextCurves = [...curves, c];
    const wasSw = fanStates[fanId]?.softwareControl ?? false;
    const nextStates = { ...fanStates, [fanId]: { softwareControl: true, curveId: id } };
    setCurves(nextCurves);
    setFanStates(nextStates);
    setSelectedCurveId(id);
    if (!wasSw) await apiSetFanSpeed(fanId, 50, { source: 'seed', target: 'curve' });
    void pushCurves(nextCurves, nextStates);
    if (!wasSw) {
      const fans = await fetchFanChannels();
      if (fans?.channels) setChannels(fans.channels);
    }
  }, [curves, sources, fanStates, pushCurves, exitOffToCustomIfNeeded, tempPrefs.cpuId]);

  const deleteCurve = useCallback(async (id: string) => {
    const next = curves.filter(c => c.id !== id);
    // Fans bound to the deleted curve revert to BIOS auto-control.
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
    setSelectedCurveId(prev => prev === id ? (next[0]?.id ?? null) : prev);
    await Promise.all(orphanedFanIds.map(fanId => releaseFanAuto(fanId)));
    await pushCurves(next, nextStates);
    if (orphanedFanIds.length > 0) {
      const fans = await fetchFanChannels();
      if (fans?.channels) setChannels(fans.channels);
    }
  }, [curves, fanStates, pushCurves]);

  const saveCurve = useCallback((updated: CurveDef) => {
    const next = curves.map(c => c.id === updated.id ? updated : c);
    setCurves(next);
    void pushCurves(next, fanStates);
  }, [curves, fanStates, pushCurves]);

  const resetPresetCurve = useCallback(async (presetKey: string) => {
    await apiResetPresetCurve(presetKey);
    await refresh();
  }, [refresh]);

  const renameFan = useCallback(async (id: string, name: string) => {
    await apiRenameFan(id, name);
    setChannels(prev => prev.map(ch => ch.id === id ? { ...ch, name } : ch));
  }, []);

  const setFanPinHandler = useCallback(async (id: string, pinned: boolean) => {
    setChannels(prev => prev.map(ch => ch.id === id ? { ...ch, pinned } : ch));
    await apiSetFanPin(id, pinned);
    const fans = await fetchFanChannels();
    if (fans?.channels) setChannels(fans.channels);
  }, []);

  const setFanControlledHandler = useCallback(async (id: string, controlled: boolean) => {
    setChannels(prev => prev.map(ch => ch.id === id ? { ...ch, controlled } : ch));
    await apiSetFanControlled(id, controlled);
    const fans = await fetchFanChannels();
    if (fans?.channels) setChannels(fans.channels);
  }, []);

  const setFanRoleHandler = useCallback(async (id: string, role: FanRole) => {
    setChannels(prev => prev.map(ch => ch.id === id ? { ...ch, role } : ch));
    await apiSetFanRole(id, role);
    const fans = await fetchFanChannels();
    if (fans?.channels) setChannels(fans.channels);
  }, []);

  const setFanSpeed = useCallback(async (id: string, speed: number) => {
    await exitOffToCustomIfNeeded();
    await apiSetFanSpeed(id, speed);
    const fans = await fetchFanChannels();
    if (fans?.channels) setChannels(fans.channels);
  }, [exitOffToCustomIfNeeded]);

  // Only fans Nexus can actually drive carry a checkbox, matching the desktop
  // rail: select-all must not put a card in the selection that refuses its own
  // click, leaving no way to take it back out.
  const selectableFanIds = useMemo(
    () => channels
      .filter(c => !(c.readOnly ?? false) && c.classification !== 'Fixed'
        && c.controlled !== false)
      .map(c => c.id),
    [channels],
  );

  // Touch has no multi-select modifier, so every tap toggles additively.
  const toggleFanSelection = useCallback((id: string) => {
    setSelectedFanIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, [setSelectedFanIds]);

  // A card inside a multi-selection acts on the whole selection, as the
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
      setPinned: (pinned: boolean) => { for (const c of members) void setFanPinHandler(c.id, pinned); },
      setControlled: (controlled: boolean) => { for (const c of members) void setFanControlledHandler(c.id, controlled); },
    };
  }, [channels, selectedFanIds, setFanPinHandler, setFanControlledHandler]);

  // One curve write for all released fans: per-fan writes from a shared
  // fanStates re-bind each other. Hub writes are one per hub, in setFanMode's order.
  const releaseFansToHardware = useCallback(async (ids: string[], value: 'bios' | 'fw') => {
    const deviceOf = (id: string) => channels.find(c => c.id === id)?.deviceId ?? null;
    const targets = value === 'fw'
      ? ids.filter(id => { const d = deviceOf(id); return !!d && (d.startsWith('np50:') || d.startsWith('qseries:')); })
      : ids;
    if (targets.length === 0) return;
    const hubs = new Set(targets.map(deviceOf).filter((d): d is string => !!d));
    const writeHub = (deviceId: string, mode: 'motherboard' | 'firmware') => {
      hubModeLockUntilRef.current = Date.now() + PRESET_LOCK_MS;
      setHubModes(prev => ({ ...prev, [deviceId]: mode }));
    };
    if (value === 'bios') {
      for (const deviceId of hubs) {
        if (deviceId.startsWith('minihub:')) {
          await setMiniHubLiveCoolingMode(MINIHUB_LIVE_MODE_MOTHERBOARD);
          writeHub(deviceId, 'motherboard');
        } else if (deviceId.startsWith('qseries:')) {
          await setQSeriesControlMode(QSERIES_MODE_MOTHERBOARD);
          writeHub(deviceId, 'motherboard');
        }
      }
    }
    const released = targets.filter(id => fanStates[id]?.softwareControl ?? false);
    if (released.length > 0) {
      const next = { ...fanStates };
      for (const id of released) delete next[id];
      setFanStates(next);
      // allSettled: one failed release must not leave the other fans bound.
      await Promise.allSettled(released.map(id => releaseFanAuto(id)));
      await pushCurves(curves, next);
    }
    // NP50 re-pins firmware after its last software channel is released.
    for (const deviceId of hubs) {
      if (deviceId.startsWith('np50:')) {
        await setNp50FirmwareControl();
        writeHub(deviceId, 'firmware');
      } else if (value === 'fw' && deviceId.startsWith('qseries:')) {
        await setQSeriesControlMode(QSERIES_MODE_FIRMWARE);
        writeHub(deviceId, 'firmware');
      }
    }
    if (released.length > 0) {
      const fans = await fetchFanChannels();
      if (fans?.channels) setChannels(fans.channels);
    }
  }, [channels, curves, fanStates, pushCurves]);

  // A mode picked on a selected card lands on the whole selection.
  const applyFanMode = useCallback((fanId: string, value: string) => {
    const ids = selectedFanIds.has(fanId) ? [...selectedFanIds] : [fanId];
    if (ids.length > 1) {
      if (value === 'bios' || value === 'fw') void releaseFansToHardware(ids, value);
      else void assignCurveToFans(ids, value === 'manual' ? null : value);
      return;
    }
    void setFanMode(fanId, value);
  }, [assignCurveToFans, releaseFansToHardware, selectedFanIds, setFanMode]);

  // Tapping a curve always opens it; with fans selected it also binds them,
  // which is what the selection is for (same as the desktop page).
  const selectCurve = useCallback((curveId: string) => {
    setSelectedCurveId(curveId);
    if (selectedFanIds.size === 0) return;
    void assignCurveToFans([...selectedFanIds], curveId);
  }, [assignCurveToFans, selectedFanIds]);

  // Keep the hero-card selection valid: default to the first curve and
  // re-point if the selected curve disappears (deleted, profile switch).
  useEffect(() => {
    if (curves.length === 0) {
      setSelectedCurveId(prev => prev === null ? prev : null);
      return;
    }
    setSelectedCurveId(prev => prev && curves.some(c => c.id === prev) ? prev : curves[0].id);
  }, [curves]);

  return {
    hazards: thermalGuard.guard?.hazards ?? NO_HAZARDS,
    healNotice: thermalGuard.guard?.heal ?? null,
    undoAvailable: thermalGuard.guard?.heal.undoAvailable ?? false,
    undoHeal: () => {
      void thermalGuard.undo().then(ok => {
        if (ok) void refreshRef.current();
      });
    },
    keepHeal: () => {
      void thermalGuard.keep();
    },
    error: latestError(saveError, thermalGuard.error),
    channels, sources, curves, fanStates, activeMode, hubModes,
    canAddCurve: curves.length < MAX_CURVES,
    selectedCurveId,
    calibrating,
    selectedFanIds,
    selectableFanIds,
    setSelectedFanIds,
    toggleFanSelection,
    bulkForFan,
    selectCurve,
    applyPreset,
    setFanMode: applyFanMode,
    createCurveAndAssign: (fanId) => { void createCurveAndAssign(fanId); },
    addCurve,
    deleteCurve: (id) => { void deleteCurve(id); },
    saveCurve,
    resetPresetCurve: (presetKey) => { void resetPresetCurve(presetKey); },
    renameFan: (id, name) => { void renameFan(id, name); },
    setFanSpeed: (id, speed) => { void setFanSpeed(id, speed); },
    setFanPin: (id, pinned) => { void setFanPinHandler(id, pinned); },
    setFanControlled: (id, controlled) => { void setFanControlledHandler(id, controlled); },
    setFanRole: (id, role) => { void setFanRoleHandler(id, role); },
  };
}
