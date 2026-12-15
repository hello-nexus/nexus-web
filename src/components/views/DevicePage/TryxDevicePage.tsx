import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Monitor, MonitorOff, Film, Download, Sparkles } from 'lucide-react';
import { ViewHeader } from '../../common/ViewHeader/ViewHeader';
import { EmptyState } from '../../common/EmptyState/EmptyState';
import { InlineError } from '../../common/InlineError/InlineError';
import { Spinner } from '../../common/Spinner/Spinner';
import { SettingRow, SettingSelect, SettingSlider, SettingToggle } from '../../common/SettingRow/SettingRow';
import { UsageBar } from '../../common/UsageBar/UsageBar';
import { Button } from '../../common/Button/Button';
import { ChipGroup } from '../../common/ChipGroup/ChipGroup';
import { EffectCard } from '../../common/EffectCard/EffectCard';
import { ConfirmModal } from '../../common/ConfirmModal/ConfirmModal';
import { MediaCropper, type NormalizedCrop } from '../../common/MediaCropper/MediaCropper';
import { KlipyPicker } from '../../common/KlipyPicker/KlipyPicker';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { useSensors } from '../../../hooks/useSensors';
import { useSensorExtras } from '../../../hooks/useSensorExtras';
import { useFpsSensors } from '../../../hooks/useFpsSensors';
import { buildNicNetworkSensors } from '../../../panel/widgets/monitoring/networkSensors';
import { sensorsForCategory } from '../../../panel/widgets/monitoring/sensorCategories';
import { stageKlipy, type KlipyGif } from '../../../api/klipy';
import { cancelMediaStage, fetchStagedFile, mediaStagePreviewUrl, mediaStageRawUrl, stagePreviewFor } from '../../../api/mediaLibrary';
import {
  getTryxStatus,
  getTryxPresets,
  getTryxMedia,
  getTryxCloudCatalog,
  installTryxCloudMaterial,
  setTryxEnabled,
  setTryxBrightness,
  setTryxRotation,
  setTryxPlayMode,
  TRYX_PLAY_MODES,
  type TryxPlayMode,
  normalizeTryxRotation,
  TRYX_ROTATIONS,
  type TryxRotation,
  setTryxSleepWhenLocked,
  setTryxPreset,
  selectTryxMedia,
  deleteTryxMedia,
  setTryxOverlay,
  setTryxSlideshow,
  setTryxSplitSlideshow,
  uploadTryxMedia,
  getTryxSplitMedia,
  setTryxSplitMode,
  setTryxSplitMedia,
  setTryxSplitOverlay,
  swapTryxSplit,
  uploadTryxSplitMedia,
  tryxMediaFileUrl,
  DEFAULT_TRYX_SLIDESHOW,
  TRYX_MEDIA_WIDTH,
  TRYX_MEDIA_HEIGHT,
  splitAreaOverlayPayload,
  TRYX_SPLIT_MEDIA_WIDTH,
  TRYX_SPLIT_MEDIA_HEIGHT,
  type TryxSplitArea,
  type TryxSplitAreaOverlay,
  type TryxSplitSnapshot,
  type TryxSlideshow,
  type TryxStatus,
  type TryxPreset,
  type TryxMediaItem,
  type TryxCloudMaterial,
  type TryxOverlay,
} from '../../../api/tryx';
import {
  DEFAULT_OVERLAY_VALUE,
  formatTryxStorageFreePercent,
  overlayValueFromWire,
  overlayValueToWire,
  reconcileOverlayItems,
  tryxClockSensors,
  tryxStorageFreePercent,
  type TryxClockSensorId,
  type TryxOverlayValue,
  type TryxSensorsByGroup,
} from './tryxOverlayUtils';
import { TryxOverlayEditor } from './TryxOverlayEditor';
import { TryxOverlayStats } from './TryxOverlayStats';
import { useUnitPrefs } from '../../../hooks/useUiSettings';
import { useTranslation } from '../../../lib/i18n';
import { localizeNumbers } from '../../../lib/units';
import { useTryxSimulated } from '../../../lib/tryxSimulation';
import { TryxSlideshowControls } from './TryxSlideshowControls';
import { TryxSplitDisplay, TryxSplitMedia, TryxSplitPreview } from './TryxSplitPanels';
import { TRYX_SPLIT_AREAS, TRYX_STATUS_POLL_MS, sameOverlayPayload, sameSplitState, splitAreaOverlay, splitValueOverlay, swapSplitMediaAreas, withSplitMedia, withSplitOverlay, swapSplitMedia } from './tryxSplitUtils';
import styles from './TryxDevicePage.module.scss';
import { useReportDeviceWaiting } from './deviceDetecting';
import { useScrollTopOnChange } from '../../../hooks/useScrollTopOnChange';

// Debounce window for pushing overlay edits (item/font/size/color/align/
// docked/drag) to the service - long enough to coalesce a drag's pointermove
// flood into one request, short enough to feel live.
const OVERLAY_PUSH_DEBOUNCE_MS = 150;
const CLOCK_SENSOR_NAME_KEYS: Record<TryxClockSensorId, string> = {
  time: 'devices.tryx.clockTime',
  date: 'devices.tryx.clockDate',
  datetime: 'devices.tryx.deviceClock',
};
const MEDIA_POLL_MS = 8000;
const LANDSCAPE_ASPECT = TRYX_MEDIA_WIDTH / TRYX_MEDIA_HEIGHT;
const PLAY_MODE_LABEL_KEYS: Record<TryxPlayMode, string> = {
  single: 'devices.tryx.playModeSingle',
  shuffle: 'devices.tryx.playModeShuffle',
  loop: 'devices.tryx.playModeLoop',
};
const STATS_FULL = 'full';
const STATS_NONE = 'none';
const MODE_FULL = 'full';
const MODE_SPLIT = 'split';
const SPLIT_ASPECT = TRYX_SPLIT_MEDIA_WIDTH / TRYX_SPLIT_MEDIA_HEIGHT;
const ROTATION_LABEL_KEYS: Record<TryxRotation, string> = {
  0: 'devices.tryx.rotation0',
  90: 'devices.tryx.rotation90',
  180: 'devices.tryx.rotation180',
  270: 'devices.tryx.rotation270',
};

/**
 * The preview shows the viewer's upright frame. The panel's own media is stored in
 * panel space, so it is turned back by the rotation to match what the viewer sees;
 * a 90/270 canvas is portrait, so the pre-turn landscape box is the canvas
 * transposed (twice its width, half its height).
 */
function previewMediaStyle(rotation: TryxRotation, thumbUrl: string | null | undefined): CSSProperties {
  const base: CSSProperties = { position: 'absolute', backgroundSize: 'cover', backgroundPosition: 'center' };
  if (thumbUrl) base.backgroundImage = `url(${thumbUrl})`;
  if (rotation === 0) return { ...base, inset: 0 };
  if (rotation === 180) return { ...base, inset: 0, transform: 'rotate(180deg)' };
  return {
    ...base,
    top: '50%',
    left: '50%',
    width: '200%',
    height: '50%',
    transform: `translate(-50%, -50%) rotate(${rotation === 90 ? -90 : 90}deg)`,
  };
}

// Fallback thumbnail for a device file we have no local frame for (a clip uploaded
// via another tool): a muted play glyph so the card reads as a video, not a blank.
const TRYX_MEDIA_PLACEHOLDER =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 96 48'%3E%3Crect width='96' height='48' fill='%23808890' opacity='0.10'/%3E%3Ccircle cx='48' cy='24' r='10' fill='none' stroke='%23808890' stroke-width='2' opacity='0.55'/%3E%3Cpath d='M44.5 19 L44.5 29 L53 24 Z' fill='%23808890' opacity='0.55'/%3E%3C/svg%3E";

// Custom uploads carry the on-device filename (stem + ".mp4.h264_2240x1080");
// show just the stem in the library.
const mediaDisplayName = (deviceName: string): string => deviceName.split('.mp4')[0] || deviceName;

const sameSlideshow = (a: TryxSlideshow, b: TryxSlideshow): boolean =>
  a.enabled === b.enabled && a.intervalSec === b.intervalSec && a.shuffle === b.shuffle && a.finishVideos === b.finishVideos;

type TryxTab = 'display' | 'media';

/**
 * Native first-party page for the Tryx Panorama AIO screen (Display / Media),
 * driving the `/tryx/*` routes.
 *
 * Optimistic-state race avoidance: brightness and the overlay block win locally
 * until the polled status confirms them (brightnessInteractingRef /
 * overlayInitRef), and the selected media/preset stay pinned to the user's pick
 * until the service reports it back.
 */
export function TryxDevicePage() {
  const { t } = useTranslation();
  const { numberFormat, monitoringWholeNumbers, timeFormat, dateFormat } = useUnitPrefs();
  const simulated = useTryxSimulated();
  const [status, setStatus] = useState<TryxStatus | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [presets, setPresets] = useState<TryxPreset[]>([]);
  const [media, setMedia] = useState<TryxMediaItem[]>([]);
  const [splitMedia, setSplitMedia] = useState<TryxMediaItem[]>([]);
  const [splitOverride, setSplitOverride] = useState<TryxSplitSnapshot | null>(null);
  const [splitAcked, setSplitAcked] = useState(false);
  const [cloudCatalog, setCloudCatalog] = useState<TryxCloudMaterial[]>([]);
  const [cloudInstallingId, setCloudInstallingId] = useState<number | null>(null);
  const [cloudInstallError, setCloudInstallError] = useState<{ id: number; msg: string } | null>(null);
  const [tab, setTab] = useState<TryxTab>('display');
  const scrollRef = useScrollTopOnChange<HTMLDivElement>(tab);

  const [brightness, setBrightness] = useState(80);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [selectedMedia, setSelectedMedia] = useState<string | null>(null);
  const [selectedPreset, setSelectedPreset] = useState<string | null>(null);
  const [screenOverride, setScreenOverride] = useState<boolean | null>(null);
  const [sleepLockedOverride, setSleepLockedOverride] = useState<boolean | null>(null);
  const [slideshowOverride, setSlideshowOverride] = useState<TryxSlideshow | null>(null);
  const [overlay, setOverlay] = useState<TryxOverlayValue>(DEFAULT_OVERLAY_VALUE);
  const [previewHeightPx, setPreviewHeightPx] = useState(0);

  // A local pick carries its File; a Klipy pick is staged in the service and fetched from rawUrl on confirm.
  const [cropState, setCropState] = useState<{
    src: string; kind: 'video' | 'image'; fallbackSrc?: string; name: string; file?: File; stageId?: string; rawUrl?: string;
    /** Set when the pick targets a split area. */
    area?: TryxSplitArea;
  } | null>(null);
  const [klipyArea, setKlipyArea] = useState<TryxSplitArea | undefined>(undefined);
  // Which half the area panel edits; it stays while the page is open.
  const [splitArea, setSplitArea] = useState<TryxSplitArea>('left');
  const splitFetchRef = useRef(false);
  // Per area, so an edit to one half never replaces the other half's pending post.
  const splitOverlayTimersRef = useRef<Partial<Record<TryxSplitArea, ReturnType<typeof setTimeout>>>>({});
  const pendingSplitOverlaysRef = useRef<Partial<Record<TryxSplitArea, { overlay: TryxSplitAreaOverlay; next: TryxSplitSnapshot }>>>({});
  // The editable overlay per area, kept client side like full screen; it reseeds only when the service value changes for real.
  const [splitValues, setSplitValues] = useState<Partial<Record<TryxSplitArea, TryxOverlayValue>>>({});
  const seenSplitPayloadsRef = useRef<Partial<Record<TryxSplitArea, string>>>({});
  const [uploadError, setUploadError] = useState(false);
  const splitUploadAreaRef = useRef<TryxSplitArea | undefined>(undefined);
  const [klipyOpen, setKlipyOpen] = useState(false);
  const [klipyBusy, setKlipyBusy] = useState<string | null>(null);
  const [klipyError, setKlipyError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  // Live monitoring sensor library backing the overlay's device/sensor
  // dropdowns and the preview's live values - independent of Tryx being
  // simulated (these are real hardware sensor topics either way).
  const sensors = useSensors(true);
  const usesNetworkSensor = overlay.items.some(item => item.device === 'network');
  const usesFpsSensor = overlay.items.some(item => item.device === 'fps');
  const usesClock = overlay.items.some(item => item.enabled && item.device === 'clock');
  // Minute-resolution text: re-arm a timeout to land on each minute boundary.
  const [clockNow, setClockNow] = useState(() => new Date());
  useEffect(() => {
    if (!usesClock) return;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const now = new Date();
      setClockNow(now);
      timer = setTimeout(tick, 60000 - (now.getTime() % 60000));
    };
    tick();
    return () => clearTimeout(timer);
  }, [usesClock]);
  // The device reads the NIC aggregate service-side, so the preview sums the same extras topic.
  const extras = useSensorExtras(usesNetworkSensor);
  const networkSensors = useMemo(() => buildNicNetworkSensors(extras.nics), [extras.nics]);
  const fpsSensors = useFpsSensors(usesFpsSensor);
  const sensorsByGroup: TryxSensorsByGroup = {
    quick: sensorsForCategory('quick', sensors, networkSensors, fpsSensors),
    cpu: sensorsForCategory('cpu', sensors, networkSensors, fpsSensors),
    gpu: sensorsForCategory('gpu', sensors, networkSensors, fpsSensors),
    memory: sensorsForCategory('memory', sensors, networkSensors, fpsSensors),
    motherboard: sensorsForCategory('motherboard', sensors, networkSensors, fpsSensors),
    storage: sensorsForCategory('storage', sensors, networkSensors, fpsSensors),
    network: sensorsForCategory('network', sensors, networkSensors, fpsSensors),
    fps: sensorsForCategory('fps', sensors, networkSensors, fpsSensors),
    clock: tryxClockSensors(id => t(CLOCK_SENSOR_NAME_KEYS[id])),
  };

  const aliveRef = useRef(true);
  const brightnessInteractingRef = useRef(false);
  const [playModeOverride, setPlayModeOverride] = useState<TryxPlayMode | null>(null);
  const [rotationOverride, setRotationOverride] = useState<TryxRotation | null>(null);
  const overlayInitRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewCanvasRef = useRef<HTMLDivElement | null>(null);
  const overlayPushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingOverlayRef = useRef<TryxOverlay | null>(null);

  const refreshStatus = useCallback(async () => {
    const s = await getTryxStatus();
    if (!aliveRef.current) return;
    if (s) setStatus(s);
    setInitialLoading(false);
  }, []);

  const refreshPresets = useCallback(async () => {
    const p = await getTryxPresets();
    if (aliveRef.current) setPresets(p);
  }, []);

  const refreshMedia = useCallback(async () => {
    const [m, sm] = await Promise.all([
      getTryxMedia(),
      splitFetchRef.current ? getTryxSplitMedia().catch(() => null) : Promise.resolve(null),
    ]);
    if (aliveRef.current) {
      setMedia(m);
      if (sm) setSplitMedia(sm);
    }
  }, []);

  const refreshCloudCatalog = useCallback(async () => {
    const items = await getTryxCloudCatalog();
    if (aliveRef.current) setCloudCatalog(items);
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    void refreshStatus();
    void refreshPresets();
    void refreshMedia();
    void refreshCloudCatalog();
    // Simulated device: the mock status is served once; no polling, so the
    // page's optimistic edits are never overwritten by a re-fetched snapshot.
    if (simulated) {
      return () => { aliveRef.current = false; };
    }
    const statusId = window.setInterval(() => { void refreshStatus(); }, TRYX_STATUS_POLL_MS);
    const mediaId = window.setInterval(() => { void refreshMedia(); }, MEDIA_POLL_MS);
    const onFocus = () => { void refreshStatus(); void refreshPresets(); void refreshMedia(); };
    window.addEventListener('focus', onFocus);
    return () => {
      aliveRef.current = false;
      window.clearInterval(statusId);
      window.clearInterval(mediaId);
      window.removeEventListener('focus', onFocus);
    };
  }, [refreshStatus, refreshPresets, refreshMedia, refreshCloudCatalog, simulated]);

  // Local brightness wins while the user is dragging; otherwise it tracks the
  // polled state so opening the page shows the screen's real brightness.
  useEffect(() => {
    if (!brightnessInteractingRef.current && status?.state) {
      setBrightness(status.state.brightness);
    }
  }, [status?.state?.brightness, status?.state]);

  // Overlay local state seeds once from the first status payload, then the
  // user's edits are authoritative (each edit re-dispatches the full block).
  useEffect(() => {
    if (overlayInitRef.current || !status) return;
    overlayInitRef.current = true;
    setOverlay(overlayValueFromWire(status.overlay));
  }, [status]);

  // Live sensor lists arrive after the status seed; a stat whose stored sensor this machine lacks
  // (a config saved on other hardware, or canned simulator ids) is repointed at the group's first real one.
  const overlayNeedsFix = reconcileOverlayItems(overlay.items, sensorsByGroup) !== overlay.items;
  useEffect(() => {
    if (!overlayNeedsFix) return;
    setOverlay(prev => ({ ...prev, items: reconcileOverlayItems(prev.items, sensorsByGroup) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overlayNeedsFix]);

  const split = splitOverride ?? status?.split ?? null;
  const splitEnabled = !!split?.enabled;
  useEffect(() => {
    splitFetchRef.current = splitEnabled;
  }, [splitEnabled]);
  useEffect(() => {
    if (splitOverride && status?.split && sameSplitState(status.split, splitOverride)) setSplitOverride(null);
  }, [status?.split, splitOverride]);
  // An override another client contradicts never matches a poll; drop it after two polls.
  // The clock starts once the service has acknowledged the edit, so a slow POST cannot flicker back.
  useEffect(() => {
    // The simulated device never polls, so its edits must hold.
    if (splitOverride == null || !splitAcked || simulated) return;
    const id = window.setTimeout(() => setSplitOverride(null), TRYX_STATUS_POLL_MS * 2);
    return () => window.clearTimeout(id);
  }, [splitOverride, splitAcked, simulated]);
  // Another client's change, or an edit the service never took, reseeds an area's editable value; the service echoing this client's own edit does not.
  const hadSplitOverrideRef = useRef(false);
  useEffect(() => {
    const overrideJustCleared = hadSplitOverrideRef.current && !splitOverride;
    hadSplitOverrideRef.current = !!splitOverride;
    if (!status?.split || splitOverride) return;
    for (const area of TRYX_SPLIT_AREAS) {
      const payload = splitAreaOverlayPayload(splitAreaOverlay(status.split, area));
      const sig = JSON.stringify(payload ?? null);
      const changed = seenSplitPayloadsRef.current[area] !== sig;
      seenSplitPayloadsRef.current[area] = sig;
      const local = splitValues[area];
      if ((changed || overrideJustCleared) && local && !sameOverlayPayload(overlayValueToWire(local), payload)) {
        setSplitValues(prev => ({ ...prev, [area]: undefined }));
      }
    }
  }, [status?.split, splitOverride, splitValues]);
  const splitAreaValueFor = (area: TryxSplitArea): TryxOverlayValue | null => {
    if (!split) return null;
    const payload = splitAreaOverlayPayload(splitAreaOverlay(split, area));
    if (!payload) return null;
    const value = splitValues[area] ?? overlayValueFromWire(payload);
    const items = reconcileOverlayItems(value.items, sensorsByGroup);
    return items === value.items ? value : { ...value, items };
  };
  const splitAreaValues: Record<TryxSplitArea, TryxOverlayValue | null> = { left: splitAreaValueFor('left'), right: splitAreaValueFor('right') };
  const splitSeenRef = useRef(false);
  useEffect(() => {
    if (splitEnabled || splitSeenRef.current) void refreshMedia();
    splitSeenRef.current = true;
  }, [splitEnabled, refreshMedia]);

  // Optimistic rotation wins until the poll reports it back.
  const polledRotation = normalizeTryxRotation(status?.state?.rotation);
  const rotation = rotationOverride ?? polledRotation;
  const rotated = rotation === 90 || rotation === 270;
  // Uploads are cropped in the viewer's upright frame, so a 90/270 screen crops portrait.
  const fullUploadAspect = rotated ? 1 / LANDSCAPE_ASPECT : LANDSCAPE_ASPECT;
  useEffect(() => {
    if (rotationOverride != null && polledRotation === rotationOverride) setRotationOverride(null);
  }, [polledRotation, rotationOverride]);
  // Measures the preview canvas's rendered height so scalePanelMetric can
  // convert the panel's fixed-height layout constants into preview px; the
  // canvas is CSS aspect-ratio: 2, so its height tracks the pane's
  // responsive width.
  useEffect(() => {
    const el = previewCanvasRef.current;
    if (!el) return;
    // Guard the 0 a pre-layout measurement can report; the canvas mounts only
    // after the loading skeleton clears, so re-run on initialLoading too or the
    // observer is set up while the ref is still null and height stays 0.
    // Panel-space metrics scale by the panel's short axis: the canvas height when
    // landscape, its width when the canvas is portrait.
    const update = () => {
      const rect = el.getBoundingClientRect();
      const shortAxis = rotated ? rect.width : rect.height;
      if (shortAxis > 0) setPreviewHeightPx(shortAxis);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [tab, initialLoading, rotated, splitEnabled]);

  // Flushes a pending debounced overlay push immediately instead of
  // discarding it, so navigating away right after an edit still persists it.
  useEffect(() => () => {
    if (overlayPushTimerRef.current) clearTimeout(overlayPushTimerRef.current);
    if (pendingOverlayRef.current) void setTryxOverlay(pendingOverlayRef.current);
    for (const area of TRYX_SPLIT_AREAS) {
      const timer = splitOverlayTimersRef.current[area];
      if (timer) clearTimeout(timer);
      const pending = pendingSplitOverlaysRef.current[area];
      if (pending) void setTryxSplitOverlay(area, pending.overlay);
    }
  }, []);

  // Debounced so a fast drag or slider coalesces into one request.
  const commitOverlay = useCallback((next: TryxOverlayValue) => {
    setOverlay(next);
    pendingOverlayRef.current = overlayValueToWire(next);
    if (overlayPushTimerRef.current) clearTimeout(overlayPushTimerRef.current);
    overlayPushTimerRef.current = setTimeout(() => {
      overlayPushTimerRef.current = null;
      const pending = pendingOverlayRef.current;
      pendingOverlayRef.current = null;
      if (pending) void setTryxOverlay(pending);
    }, OVERLAY_PUSH_DEBOUNCE_MS);
  }, []);

  const connected = !!status?.connected;
  useReportDeviceWaiting(!connected);
  const mediaUsedBytes = status?.mediaUsedBytes ?? 0;
  const storageUsedPercent = 100 - tryxStorageFreePercent(mediaUsedBytes);
  const hasEnabledOverlayItem = overlay.items.some(item => item.enabled);
  // Optimistic screen toggle wins until the poll confirms it.
  const screenEnabled = screenOverride ?? (status?.state?.screenEnabled ?? true);
  const sleepWhenLocked = sleepLockedOverride ?? (status?.sleepWhenLocked ?? true);
  useEffect(() => {
    if (screenOverride != null && status?.state?.screenEnabled === screenOverride) setScreenOverride(null);
  }, [status?.state?.screenEnabled, screenOverride]);
  useEffect(() => {
    if (sleepLockedOverride != null && (status?.sleepWhenLocked ?? true) === sleepLockedOverride) setSleepLockedOverride(null);
  }, [status?.sleepWhenLocked, sleepLockedOverride]);
  const polledPlayMode: TryxPlayMode = status?.playMode ?? 'single';
  const playMode = playModeOverride ?? polledPlayMode;
  useEffect(() => {
    if (playModeOverride != null && polledPlayMode === playModeOverride) setPlayModeOverride(null);
  }, [polledPlayMode, playModeOverride]);
  // An override another client contradicts never matches a poll; drop it after two polls.
  useEffect(() => {
    if (playModeOverride == null) return;
    const id = window.setTimeout(() => setPlayModeOverride(null), TRYX_STATUS_POLL_MS * 2);
    return () => window.clearTimeout(id);
  }, [playModeOverride]);
  // Optimistic slideshow edit wins until the poll reports it back.
  const slideshow = slideshowOverride ?? status?.slideshow ?? DEFAULT_TRYX_SLIDESHOW;
  const slideshowPaused = playModeOverride != null
    ? playModeOverride !== 'single' || splitEnabled
    : !!status?.slideshow?.paused;
  useEffect(() => {
    if (slideshowOverride && status?.slideshow && sameSlideshow(status.slideshow, slideshowOverride)) {
      setSlideshowOverride(null);
    }
  }, [status?.slideshow, slideshowOverride]);
  const handleSlideshowChange = (patch: Partial<TryxSlideshow>) => {
    const next = { ...slideshow, ...patch };
    setSlideshowOverride(next);
    void setTryxSlideshow(next).then(ok => {
      if (!ok) setSlideshowOverride(cur => (cur === next ? null : cur));
    });
  };
  const reportedMedia = status?.state?.currentMedia ?? '';
  // Optimistic pick wins until the cooler confirms it; reported value drives
  // otherwise, so opening the page shows whatever is currently on the screen.
  const currentMedia = selectedMedia ?? reportedMedia;

  useEffect(() => {
    if (selectedMedia && reportedMedia === selectedMedia) setSelectedMedia(null);
  }, [reportedMedia, selectedMedia]);

  // Release the optimistic preset pin once the cooler reports it, so a later
  // change from another client is reflected instead of the stale pin. Uses the
  // same predicate as the derived highlight below.
  const reportedCustom = status?.state?.currentMediaIsCustom ?? false;
  useEffect(() => {
    if (selectedPreset && !reportedCustom
      && (selectedPreset === reportedMedia || reportedMedia.startsWith(`${selectedPreset}.`))) {
      setSelectedPreset(null);
    }
  }, [reportedMedia, reportedCustom, selectedPreset]);

  // Highlighted preset: optimistic pick wins; otherwise derive from the
  // cooler's reported non-custom selection. The cooler reports the full media
  // filename (default_03.mp4.h264_2240x1080) while preset ids are the bare
  // default_NN, so match on the id prefix.
  const activePreset = selectedPreset
    ?? (!reportedCustom
      ? (presets.find(p => p.id === reportedMedia || reportedMedia.startsWith(`${p.id}.`))?.id ?? null)
      : null);

  // Same derivation as activePreset above, applied to the cloud catalog: an
  // installed material's preset id is `download_${id}`, which never appears in
  // `presets`, so it needs its own reportedMedia match against cloudCatalog.
  const activeCloudMaterialId = selectedPreset
    ? (selectedPreset.startsWith('download_') ? Number(selectedPreset.slice('download_'.length)) : null)
    : (!reportedCustom
      ? (cloudCatalog.find(m => {
        const id = `download_${m.id}`;
        return reportedMedia === id || reportedMedia.startsWith(`${id}.`);
      })?.id ?? null)
      : null);

  // Preview background: whichever wallpaper the media grid below highlights
  // as active (custom item, built-in preset, or installed cloud material,
  // in that precedence), reusing the exact same `active` predicates.
  const previewThumbUrl = media.find(m => m.name === currentMedia)?.thumb
    ?? (activePreset ? presets.find(p => p.id === activePreset)?.thumb : undefined)
    ?? (activeCloudMaterialId != null ? cloudCatalog.find(m => m.id === activeCloudMaterialId)?.coverUrl : undefined)
    ?? null;
  // A custom clip plays in the preview from the service's copy; presets have none, and a clip
  // that fails to load falls back to the thumbnail behind it.
  const [failedPreviewClip, setFailedPreviewClip] = useState<string | null>(null);
  const previewClip = media.some(m => m.name === currentMedia) && currentMedia !== failedPreviewClip
    ? currentMedia
    : null;

  // The override holds until a polled status shows it, so a poll already in flight cannot flash the old state.
  const commitSplit = useCallback((next: TryxSplitSnapshot, send: () => Promise<boolean>) => {
    setSplitOverride(next);
    setSplitAcked(false);
    void send().then(ok => {
      if (!aliveRef.current) return;
      if (ok) {
        void refreshStatus();
        setSplitOverride(cur => {
          if (cur === next) setSplitAcked(true);
          return cur;
        });
      } else {
        setSplitOverride(cur => (cur === next ? null : cur));
      }
    });
  }, [refreshStatus]);

  const flushSplitOverlay = useCallback((area: TryxSplitArea) => {
    delete splitOverlayTimersRef.current[area];
    const pending = pendingSplitOverlaysRef.current[area];
    delete pendingSplitOverlaysRef.current[area];
    if (!pending) return;
    void setTryxSplitOverlay(area, pending.overlay).then(ok => {
      if (!aliveRef.current) return;
      if (ok) {
        void refreshStatus();
        setSplitOverride(cur => {
          if (cur === pending.next) setSplitAcked(true);
          return cur;
        });
      } else {
        setSplitOverride(cur => (cur === pending.next ? null : cur));
      }
    });
  }, [refreshStatus]);

  const selectSplitArea = (area: TryxSplitArea) => {
    setSplitArea(area);
    setUploadError(false);
  };
  const handleSplitMode = (enabled: boolean) => {
    if (!split) return;
    // The two layouts share the upload error; one view's failure must not show in the other.
    setUploadError(false);
    commitSplit({ ...split, enabled }, () => setTryxSplitMode(enabled));
  };
  // Debounced like the full-screen overlay: the edit shows at once, one request follows a burst of drag or slider ticks.
  const handleSplitOverlay = (area: TryxSplitArea, overlay: TryxSplitAreaOverlay) => {
    if (!split) return;
    const next = withSplitOverlay(split, area, overlay);
    setSplitOverride(next);
    setSplitAcked(false);
    pendingSplitOverlaysRef.current[area] = { overlay, next };
    const timer = splitOverlayTimersRef.current[area];
    if (timer) clearTimeout(timer);
    splitOverlayTimersRef.current[area] = setTimeout(() => flushSplitOverlay(area), OVERLAY_PUSH_DEBOUNCE_MS);
  };
  const handleSplitValue = (area: TryxSplitArea, value: TryxOverlayValue) => {
    if (!split) return;
    setSplitValues(prev => ({ ...prev, [area]: value }));
    handleSplitOverlay(area, splitValueOverlay(splitAreaOverlay(split, area), value));
  };
  const handleSplitPick = (area: TryxSplitArea, name: string) => {
    if (!split) return;
    commitSplit(withSplitMedia(split, area, name), () => setTryxSplitMedia(area, name));
  };
  const handleSplitSlideshow = (area: TryxSplitArea, patch: Partial<TryxSlideshow>) => {
    if (!split) return;
    const overlay = splitAreaOverlay(split, area);
    if (!overlay.slideshow) return;
    const next = { ...overlay.slideshow, ...patch };
    commitSplit(withSplitOverlay(split, area, { ...overlay, slideshow: next }), () => setTryxSplitSlideshow(area, next));
  };
  const handleSplitSwap = () => {
    if (!split) return;
    // The service swaps the gallery tags with the clips, so mirror it locally until the refetch lands.
    setSplitMedia(items => swapSplitMediaAreas(items));
    commitSplit(swapSplitMedia(split), () => swapTryxSplit().then(ok => {
      if (ok) void refreshMedia();
      else if (aliveRef.current) setSplitMedia(items => swapSplitMediaAreas(items));
      return ok;
    }));
  };
  const handleSplitUpload = (area: TryxSplitArea) => {
    splitUploadAreaRef.current = area;
    fileInputRef.current?.click();
  };

  const handleCloudInstall = useCallback((id: number) => {
    if (cloudInstallingId != null) return;
    setCloudInstallError(null);
    setCloudInstallingId(id);
    void (async () => {
      const result = await installTryxCloudMaterial(id);
      if (!aliveRef.current) return;
      setCloudInstallingId(null);
      if (result.ok) {
        await refreshCloudCatalog();
        await refreshPresets();
      } else {
        setCloudInstallError({ id, msg: result.msg || t('devices.tryx.cloudInstallFailed') });
      }
    })();
  }, [cloudInstallingId, refreshCloudCatalog, refreshPresets, t]);

  const handleCloudSelect = useCallback((materialId: number) => {
    const presetId = `download_${materialId}`;
    setSelectedPreset(presetId);
    setSelectedMedia(null);
    void setTryxPreset(presetId).then(ok => {
      if (!ok) setSelectedPreset(cur => (cur === presetId ? null : cur));
    });
  }, []);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    const area = splitUploadAreaRef.current;
    splitUploadAreaRef.current = undefined;
    setCropState({
      src: URL.createObjectURL(file),
      kind: file.type.startsWith('image/') ? 'image' : 'video',
      name: file.name,
      file,
      area,
    });
  };

  // Uploads are cropped in the viewer's upright frame, so a 90/270 screen crops the transposed area.
  const uploadAspect = (cropState ? cropState.area : klipyArea) ? (rotated ? 1 / SPLIT_ASPECT : SPLIT_ASPECT) : fullUploadAspect;

  const handleCropConfirm = useCallback(async (crop: NormalizedCrop) => {
    if (!cropState) return;
    const { file, src, name, stageId, rawUrl, area } = cropState;
    // The cropper stays mounted + busy (converting overlay, controls locked) until the
    // transcode and panel transfer finish.
    setUploading(true);
    setUploadError(false);
    try {
      const upload = file ?? (rawUrl ? await fetchStagedFile(rawUrl, name) : null);
      if (upload) {
        // The service already switched the panel to the new clip; highlight it now rather
        // than on the next status poll.
        if (area) {
          if (!(await uploadTryxSplitMedia(upload, crop, area)) && aliveRef.current) setUploadError(true);
        } else {
          const uploaded = await uploadTryxMedia(upload, crop);
          if (uploaded && aliveRef.current) {
            setSelectedPreset(null);
            setSelectedMedia(uploaded);
          } else if (!uploaded && aliveRef.current) {
            setUploadError(true);
          }
        }
        await refreshMedia();
        void refreshStatus();
      }
    } finally {
      if (file) URL.revokeObjectURL(src);
      if (stageId) cancelMediaStage(stageId).catch(() => {});
      if (aliveRef.current) {
        setUploading(false);
        setCropState(null);
      }
    }
  }, [cropState, refreshMedia, refreshStatus]);

  const handleCropCancel = useCallback(() => {
    if (cropState?.file) URL.revokeObjectURL(cropState.src);
    if (cropState?.stageId) cancelMediaStage(cropState.stageId).catch(() => {});
    setCropState(null);
  }, [cropState]);

  // A pick is staged like the other Klipy surfaces and lands in the same cropper as a file.
  const handleKlipyPick = useCallback(async (gif: KlipyGif) => {
    setKlipyBusy(gif.slug);
    setKlipyError(null);
    const staged = await stageKlipy(gif.slug);
    if (!aliveRef.current) return;
    setKlipyBusy(null);
    if (!staged) {
      setKlipyError(t('lighting.controls.importNetworkError'));
      return;
    }
    // A refusal here is Klipy's (no file, no such clip, over the cap), not the service's.
    if (staged.error || !staged.stageId) {
      setKlipyError(t('lighting.controls.klipyPickFailed'));
      return;
    }
    setKlipyOpen(false);
    const area = klipyArea;
    const rawUrl = mediaStageRawUrl(staged.stageId);
    setCropState({
      ...stagePreviewFor(staged.mediaKind, rawUrl, mediaStagePreviewUrl(staged.stageId)),
      name: `${gif.slug}.${staged.mediaKind === 'gif' ? 'gif' : 'mp4'}`,
      stageId: staged.stageId,
      rawUrl,
      area,
    });
  }, [t, klipyArea]);

  if (initialLoading && !status) {
    return (
      <div className={styles.page}>
        {/* eslint-disable-next-line i18next/no-literal-string -- brand name */}
        <ViewHeader title="Tryx" />
        <div className={`${styles.pageBody} pageBody`}>
          <div className={styles.loadingWrap}>
            <Spinner size={28} />
          </div>
        </div>
      </div>
    );
  }

  if (!connected) {
    return (
      <div className={styles.page}>
        {/* eslint-disable-next-line i18next/no-literal-string -- brand name */}
        <ViewHeader title="Tryx" />
        <div className={`${styles.pageBody} pageBody`}>
          <EmptyState
            icon={<MonitorOff size={40} />}
            title={t('devices.tryx.notDetected')}
            hint={t('devices.tryx.notDetectedHint')}
          />
        </div>
      </div>
    );
  }

  const TABS = [
    { key: 'display', label: t('devices.tryx.tabDisplay'), icon: <Monitor size={14} /> },
    { key: 'media', label: t('devices.tryx.tabMedia'), icon: <Film size={14} /> },
  ];

  const previewClock = { now: clockNow, timeFormat, dateFormat, systemClock12h: status?.systemClock12h };

  return (
    <div className={styles.page}>
      <ViewHeader
        // eslint-disable-next-line i18next/no-literal-string -- brand name
        title="Tryx"
        tabs={TABS}
        activeTab={tab}
        onTabChange={k => setTab(k as TryxTab)}
        tabActions={split && (
          <ChipGroup
            ariaLabel={t('devices.tryx.splitMode')}
            activeKey={splitEnabled ? MODE_SPLIT : MODE_FULL}
            onChange={key => handleSplitMode(key === MODE_SPLIT)}
            options={[
              { key: MODE_FULL, label: t('devices.tryx.splitModeFull') },
              { key: MODE_SPLIT, label: t('devices.tryx.splitModeSplit') },
            ]}
          />
        )}
        actions={uploading ? <span className={styles.uploadingBadge}>{t('devices.tryx.uploading')}</span> : null}
      />
      <div className={`${styles.pageBody} pageBody`}>
        <div ref={scrollRef} className={styles.content}>
          {tab === 'display' && (
            <>
              <SettingsSection title={t('devices.tryx.screenSection')} boxClassName={styles.sectionBox}>
                <SettingToggle
                  label={t('devices.tryx.screenOn')}
                  checked={screenEnabled}
                  onChange={enabled => {
                    setScreenOverride(enabled);
                    void setTryxEnabled(enabled).then(ok => {
                      if (!ok) setScreenOverride(cur => (cur === enabled ? null : cur));
                    });
                  }}
                />
                <SettingSlider
                  editable
                  trackFill
                  label={t('devices.tryx.brightness')}
                  value={brightness}
                  min={0}
                  max={100}
                  step={1}
                  formatValue={v => localizeNumbers(`${v}%`, numberFormat)}
                  ariaLabel={t('devices.tryx.brightness')}
                  disabled={!screenEnabled}
                  onChange={(v, commit) => {
                    const rounded = Math.round(v);
                    if (commit) {
                      brightnessInteractingRef.current = false;
                      setBrightness(rounded);
                      void setTryxBrightness(rounded);
                      return;
                    }
                    brightnessInteractingRef.current = true;
                    setBrightness(rounded);
                  }}
                  onCommit={v => {
                    brightnessInteractingRef.current = false;
                    const rounded = Math.round(v);
                    setBrightness(rounded);
                    void setTryxBrightness(rounded);
                  }}
                />
                <SettingSelect
                  label={t('devices.tryx.rotation')}
                  value={String(rotation)}
                  options={TRYX_ROTATIONS.map(r => ({ value: String(r), label: t(ROTATION_LABEL_KEYS[r]) }))}
                  onChange={v => {
                    const next = normalizeTryxRotation(Number(v));
                    setRotationOverride(next);
                    void setTryxRotation(next).then(ok => {
                      if (!ok) setRotationOverride(cur => (cur === next ? null : cur));
                    });
                  }}
                />
                <SettingToggle
                  label={t('devices.lcd.sleepWhenLocked')}
                  checked={sleepWhenLocked}
                  onChange={enabled => {
                    setSleepLockedOverride(enabled);
                    void setTryxSleepWhenLocked(enabled).then(ok => {
                      if (!ok) setSleepLockedOverride(cur => (cur === enabled ? null : cur));
                    });
                  }}
                />
              </SettingsSection>

              {splitEnabled && split && (
                <TryxSplitDisplay
                  split={split}
                  area={splitArea}
                  onAreaChange={selectSplitArea}
                  value={splitAreaValues[splitArea]}
                  sensorsByGroup={sensorsByGroup}
                  onValueChange={handleSplitValue}
                  onOverlayChange={handleSplitOverlay}
                />
              )}

              {!splitEnabled && (
                <SettingsSection title={t('devices.tryx.overlaySection')} boxClassName={styles.sectionBox}>
                  <TryxOverlayEditor value={overlay} onChange={commitOverlay} sensorsByGroup={sensorsByGroup} />
                </SettingsSection>
              )}
            </>
          )}

          {tab === 'media' && (
            <>
              {splitEnabled && split && (
                <TryxSplitMedia
                  split={split}
                  area={splitArea}
                  onAreaChange={selectSplitArea}
                  media={splitMedia}
                  uploading={uploading}
                  uploadFailed={uploadError}
                  pausedAreas={{ left: !!status?.split?.left?.slideshow?.paused, right: !!status?.split?.right?.slideshow?.paused }}
                  onSwap={handleSplitSwap}
                  onSlideshowChange={handleSplitSlideshow}
                  onPick={handleSplitPick}
                  onUpload={handleSplitUpload}
                  onKlipy={area => { setKlipyArea(area); setKlipyOpen(true); }}
                  onDelete={setPendingDelete}
                />
              )}
              {!splitEnabled && <SettingsSection title={t('devices.tryx.customSection')} boxClassName={styles.sectionBox}>
                {status?.playMode !== undefined && (
                  <SettingRow label={t('devices.tryx.playMode')}>
                    <ChipGroup
                      ariaLabel={t('devices.tryx.playMode')}
                      activeKey={playMode}
                      onChange={key => {
                        const mode = key as TryxPlayMode;
                        setPlayModeOverride(mode);
                        void setTryxPlayMode(mode).then(ok => {
                          if (ok) return;
                          setPlayModeOverride(cur => (cur === mode ? null : cur));
                          void refreshStatus();
                        });
                      }}
                      options={TRYX_PLAY_MODES.map(m => ({ key: m, label: t(PLAY_MODE_LABEL_KEYS[m]) }))}
                    />
                  </SettingRow>
                )}
                <TryxSlideshowControls
                  slideshow={slideshow}
                  paused={slideshowPaused}
                  pausedHint={t('devices.tryx.playModeSlideshowHint')}
                  onChange={handleSlideshowChange}
                />
                <div className={styles.libraryBlock}>
                  <div className={styles.libraryHeaderRow}>
                    <div className={styles.libraryActions}>
                      <Button
                        size="sm"
                        tone="neutral"
                        disabled={uploading}
                        onClick={() => { splitUploadAreaRef.current = undefined; fileInputRef.current?.click(); }}
                      >
                        {uploading ? t('devices.tryx.uploading') : t('devices.tryx.uploadVideo')}
                      </Button>
                      <Button
                        size="sm"
                        tone="neutral"
                        icon={<Sparkles size={16} aria-hidden />}
                        disabled={uploading}
                        onClick={() => { setKlipyArea(undefined); setKlipyOpen(true); }}
                      >
                        {t('lighting.controls.klipyBrowse')}
                      </Button>
                    </div>
                    <div className={styles.storageIndicator}>
                      <div className={styles.storageBar} aria-hidden="true">
                        <UsageBar value={storageUsedPercent / 100} />
                      </div>
                      <span className={styles.hintText}>
                        {t('devices.tryx.storageFree', { percent: formatTryxStorageFreePercent(mediaUsedBytes, numberFormat) })}
                      </span>
                    </div>
                  </div>

                  {uploadError && <InlineError>{t('devices.tryx.uploadFailed')}</InlineError>}
                  {media.length > 0 ? (
                    <div className={styles.mediaGrid}>
                      {media.map(item => (
                        <EffectCard
                          key={`custom-${item.name}`}
                          asDiv
                          label={item.label ?? mediaDisplayName(item.name)}
                          thumbUrl={item.thumb ?? TRYX_MEDIA_PLACEHOLDER}
                          thumbStatic
                          thumbAspect={2}
                          active={item.name === currentMedia}
                          onClick={() => {
                            setSelectedMedia(item.name);
                            setSelectedPreset(null);
                            void selectTryxMedia(item.name).then(ok => {
                              if (!ok) setSelectedMedia(cur => (cur === item.name ? null : cur));
                            });
                          }}
                          onDelete={() => setPendingDelete(item.name)}
                          deleteAriaLabel={t('devices.tryx.deleteMediaAria')}
                        />
                      ))}
                    </div>
                  ) : (
                    <EmptyState
                      icon={<Film size={28} />}
                      title={t('devices.tryx.noMedia')}
                      hint={t('devices.tryx.noMediaHint')}
                      compact
                    />
                  )}
                </div>
              </SettingsSection>}

              {!splitEnabled && <SettingsSection title={t('devices.tryx.presetsSection')} boxClassName={styles.sectionBox}>
                <div className={styles.mediaGrid}>
                  {/* Built-in presets */}
                  {presets.map(p => (
                    <EffectCard
                      key={`preset-${p.id}`}
                      asDiv
                      label={p.name}
                      thumbUrl={p.thumb ?? null}
                      thumbStatic
                      thumbAspect={2}
                      active={activePreset === p.id}
                      onClick={() => {
                        setSelectedPreset(p.id);
                        setSelectedMedia(null);
                        // Drop the optimistic pin if the cooler rejects it.
                        void setTryxPreset(p.id).then(ok => {
                          if (!ok) setSelectedPreset(cur => (cur === p.id ? null : cur));
                        });
                      }}
                    />
                  ))}

                  {/* Cloud themes (download on click if not installed) */}
                  {cloudCatalog.map(material => {
                    const isInstalling = cloudInstallingId === material.id;
                    const error = cloudInstallError?.id === material.id ? cloudInstallError.msg : null;
                    return (
                      <EffectCard
                        key={`cloud-${material.id}`}
                        asDiv
                        label={material.name}
                        thumbUrl={material.coverUrl}
                        thumbStatic
                        thumbAspect={2}
                        active={material.id === activeCloudMaterialId}
                        meta={error ?? undefined}
                        thumbOverlay={
                          isInstalling
                            ? <span className={styles.mediaOverlay}><Spinner size={26} /></span>
                            : (!material.installed
                              ? (
                                <span className={styles.mediaOverlay} aria-label={t('devices.tryx.cloudDownload')}>
                                  <Download size={34} strokeWidth={2.5} />
                                </span>
                              )
                              : undefined)}
                        onClick={() => {
                          if (material.installed) handleCloudSelect(material.id);
                          else handleCloudInstall(material.id);
                        }}
                      />
                    );
                  })}
                </div>
              </SettingsSection>}
            </>
          )}
        </div>

        <div className={styles.previewPane}>
          {splitEnabled && split ? (
            <TryxSplitPreview
              split={split}
              media={splitMedia}
              fullThumb={previewThumbUrl}
              selected={splitArea}
              onSelectArea={selectSplitArea}
              canvasRef={previewCanvasRef}
              previewHeightPx={previewHeightPx}
              sensorsByGroup={sensorsByGroup}
              wholeNumbers={monitoringWholeNumbers}
              clock={previewClock}
              interactive={tab === 'display'}
              rotation={rotation}
              values={splitAreaValues}
              onValueChange={handleSplitValue}
            />
          ) : (
          <div
            ref={previewCanvasRef}
            className={`${styles.previewCanvas} ${rotated ? styles.previewCanvasPortrait : ''}`}
          >
            <div className={styles.previewMedia} style={previewMediaStyle(rotation, previewThumbUrl)}>
              {previewClip && (
                <video
                  key={previewClip}
                  className={styles.previewVideo}
                  src={tryxMediaFileUrl(previewClip)}
                  autoPlay
                  loop
                  muted
                  playsInline
                  aria-hidden="true"
                  onError={() => setFailedPreviewClip(previewClip)}
                />
              )}
            </div>
            <TryxOverlayStats
              value={overlay}
              onChange={commitOverlay}
              containerRef={previewCanvasRef}
              previewHeightPx={previewHeightPx}
              sensorsByGroup={sensorsByGroup}
              wholeNumbers={monitoringWholeNumbers}
              clock={previewClock}
              interaction={tab === 'display' ? STATS_FULL : STATS_NONE}
            />
          </div>
          )}
          {tab === 'display' && (splitEnabled && split
            ? !!splitAreaValues[splitArea]?.items.some(item => item.enabled)
            : hasEnabledOverlayItem) && (
            <span className={styles.dragHint}>{t('devices.tryx.overlayDragHint')}</span>
          )}
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept={splitEnabled ? 'video/*,image/*' : 'video/*'}
        className={styles.hiddenInput}
        onChange={handleFileChange}
      />

      <ConfirmModal
        open={pendingDelete != null}
        title={t('devices.tryx.deleteMediaTitle')}
        message={t('devices.tryx.deleteMediaMessage', { name: pendingDelete ?? '' })}
        confirmLabel={t('common.delete')}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          const name = pendingDelete;
          setPendingDelete(null);
          if (name) void deleteTryxMedia(name).then(() => { void refreshMedia(); void refreshStatus(); });
        }}
      />

      <KlipyPicker
        open={klipyOpen}
        busySlug={klipyBusy}
        importError={klipyOpen ? klipyError : null}
        thumbAspect={uploadAspect}
        onPick={gif => { void handleKlipyPick(gif); }}
        onClose={() => { setKlipyOpen(false); setKlipyError(null); }}
      />

      {cropState && (
        <MediaCropper
          src={cropState.src}
          kind={cropState.kind}
          fallbackSrc={cropState.fallbackSrc}
          aspect={uploadAspect}
          busy={uploading}
          onConfirm={handleCropConfirm}
          onCancel={handleCropCancel}
        />
      )}
    </div>
  );
}

export default TryxDevicePage;
