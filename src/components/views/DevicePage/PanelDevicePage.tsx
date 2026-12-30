import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowLeft, Trash2, Upload, Sparkles, LayoutDashboard, Palette, Settings, Download, Unplug, Camera, Wallpaper, ExternalLink } from 'lucide-react';
import { ViewHeader } from '../../common/ViewHeader/ViewHeader';
import { actorHeaders, holdRepSave, saveActor, type InputSource } from '../../../app/cobrowse/attribution';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { Notice, NoticeHeadline, NoticeSecondary } from '../../common/Notice/Notice';
import { splitPanelFontStyle } from '../../../panel/theme/panelFont';
import { WidgetContextMenu } from '../../../panel/widgets/common/WidgetContextMenu';
import { BackgroundQuickImport, type BackgroundQuickImportHandle } from '../../../panel/background/BackgroundQuickImport';
import { onBackgroundMediaCommitted } from '../../../api/panelBackgroundMedia';
import { useMediaChangeNotice } from '../../../panel/background/useMediaChangeNotice';
import { previewFit } from '../../../panel/widgets/common/widgetPreviewFit';
import { SIZE_ICONS } from '../../../panel/widgets/common/SizeIcons';
import { WidgetControlGroup } from '../../../panel/widgets/common/WidgetControlGroup';
import { PanelGaugeGradientProvider, type PanelGaugeGradientValue } from '../../../panel/widgets/common/PanelGaugeGradientContext';
import { slotLayoutLabelKey, slotLayoutOptionsForSize, slotLayoutPatch, resolvedSlotLayout, slotLayoutKey, type SlotLayout } from '../../../panel/widgets/monitoring/perfSlots';
import { SlotLayoutIcon } from '../../../panel/widgets/monitoring/SlotCountIcons';
import {
  BLANK_PAGE_ID,
  appendWidget,
  canAppendWidget,
  dockWidget,
  moveDockToEdge,
  patchWidgetById,
  pruneEmptyPages,
  removeWidgetById,
  reorderPages as reorderPagesOp,
  setPageIcon as setPageIconOp,
  swapSingleWidget,
  tryResizeWidget,
  undockWidget,
  type DockResult,
} from '../../../panel/engine/panelLayoutOps';
import { dockRefusalText } from '../../../panel/engine/dockRefusal';
import { DockSettings } from '../../../panel/editor/DockSettings';
import { PanelPagesProvider, type PanelPagesContextValue } from '../../../panel/engine/PanelPagesContext';
import {
  playingPlaylistTypes,
  setWidgetPlaylistEnabled,
  stepPlaylistType,
  updateWidgetPlaylist,
  widgetPlaylistOf,
} from '../../../panel/engine/widgetPlaylist';
import { findWidgetById } from '../../../panel/engine/panelLayoutHelpers';
import { takePanelEditorTarget, type PanelEditorTarget } from '../../../panel/engine/panelEditorLink';
import { resolveWidgetsLocked } from '../../../panel/engine/widgetLock';
import { fitToSpaceActive, panelFitToSpaceAvailable } from '../../../panel/engine/fitToSpace';
import { recordWidgetSizeOf } from '../../../panel/engine/recordWidgetSize';
import { percentAtTrackIndex, stopForWidgetSize, trackIndexOfPercent, widgetSizeStops as widgetSizeStops_, widgetSizeTrackStops } from '../../../panel/engine/widgetSizeStops';
import { monitorGridCapacity, recordCanvasOf } from '../../../panel/engine/recordCanvas';
import { DEFAULT_SURFACE_DPI, densityShortSideSlots, MAX_PANEL_PAGES } from '../../../panel/engine/panelGrid';
import {
  panelGridCapacityForCanvas,
  panelWidgetPaddingRatio,
  PANEL_GRID_COLS,
  PANEL_Y70_LONG_AXIS_CELLS,
} from '../../../panel/engine/grid';
import { normalizePanelWidgetPadding } from '../../../panel/background/panelBackground';
import { isLocalPanelClient, panelAudioReactiveAllowed } from '../../../panel/background/panelAudio';
import { panelSystemFontsAvailable } from '../../../panel/theme/panelFont';
import { normalizePanelLayout } from '../../../panel/engine/usePanelLayout';
import { configEditKey, keyedHistoryStore, layoutEditsDiffer, useEditHistory } from '../../../panel/engine/editHistory';
import { themeEditsDiffer, themePatchFromState } from '../../../panel/theme/themePatch';
import { useAppsChangedSync } from '../../../panel/engine/useAppsChangedSync';
import { useMarketplaceRegistryRefresh } from '../../../panel/engine/useMarketplaceRegistryRefresh';
import { dockEdge, firstPageView, heldPages, withHeldPages, type DockEdge } from '../../../panel/engine/paginate';
import { keepStoredSizes, repaginateKeepingSizes, shrinkToGrid } from '../../../panel/engine/shownWidget';
import { fitLayoutForWidgetSize, widgetSizeCapacity } from '../../../panel/engine/widgetSizeFit';
import { simulatedPanelEditorCapacity } from '../../../panel/embed/simulatedPanelViewport';
import { ensureSimulatedPanelRecord, getPanelGridSizingSettings, getSimulatedPanelRecordId } from '../../../lib/panelSimulation';
import {
  canMarkImmersiveOnLoad,
  isImmersiveOnLoadWidget,
  setImmersiveOnLoadWidgetId,
} from '../../../panel/engine/immersiveOnLoad';
import { MERIDIAN_FAMILY, allLayoutWidgets, panelServedOffHost, canDockWidget, isWidgetDocked, largeChromeGrid, previewChromeGrid, forcedGridOf, isSingleWidgetSurface, PANEL_WIDGET_SIZE_MODES, panelExactGrid, panelLayoutDpi, panelLayoutSurface, panelShortSideSlots, panelWidgetSizeOptions, resolvePanelWidgetSize, singleWidgetSurfaceSize, surfaceAllowsDock, surfaceAllowsPages, isGenericDisplayPanel, genericSinglePage, surfaceSupportsMountOrientation, surfaceDisplayShape, surfaceSupportsTouch, widgetSizeExactGrid, widgetSizeShortSideSlots, type ForcedGrid, type PanelWidgetSizeMode } from '../../../panel/types';
import { supportsDesktopWallpaper } from '../../../panel/device/wiredPanel';
import { fetchService, postService } from '../../../api/service';
import {
  fetchDisplayTopology,
  fetchXeneonEdgeSettings,
  launchTouchSetupWizard,
  openTouchPermissionSettings,
  repairTouchMapping,
  rotateDisplay,
  setDisplayBrightness,
  setXeneonEdgeSettings,
  type XeneonEdgeSettings,
} from '../../../api/displays';
import { fetchPreferences, savePreferences } from '../../../api/profiles';
import {
  allocatePanelDevice,
  fetchPanelDevice,
  fetchPanelDevices,
  patchPanelDevice,
  resetPanelDevice,
  resetPanelDeviceHardware,
  factoryResetPanelDevice,
  type PanelDevicePatch,
  type PanelDeviceRecord,
} from '../../../api/panel';
import {
  getQSeriesRotation,
  setQSeriesRotation,
  getQSeriesDisplay,
  setQSeriesDisplay,
  rebootQSeriesPanel,
  getQSeriesLinkState,
  repairQSeriesLink,
  type QSeriesOrientation,
  type QSeriesLinkState,
} from '../../../api/qseries';
import { useTopicCallback } from '../../../hooks/useMultiplexSocket';
import { useFlashStatus } from '../../../hooks/useFlashStatus';
import { useTranslation } from '../../../lib/i18n';
import { troubleshootingUrl } from '../../../lib/externalLinks';
import { createUuid } from '../../../lib/uuid';
import { TroubleshootLink } from '../../common/TroubleshootLink/TroubleshootLink';
import { IconLabelButton } from '../../common/IconLabelButton/IconLabelButton';
import { rotationCrossesClass, tileTransposed } from '../../../panel/engine/tileOrientation';
import { normalizeRotation, resolveRecordRotation, resolveSupportedRotations, rotationOptions, serviceOffersRotation, type PanelRotation } from './panelRotation';
import { useDdcBrightness } from '../../../hooks/useDdcBrightness';
import { useDeviceScheduleBinding } from '../../../hooks/useDeviceScheduleBinding';
import { type BrightnessScheduleBinding } from '../../common/BrightnessScheduleButton/BrightnessScheduleButton';
import { SettingRow, SettingSelect, SettingSlider, SettingToggle } from '../../common/SettingRow/SettingRow';
import { ConfirmModal } from '../../common/ConfirmModal/ConfirmModal';
import { useToast, useToastSafe } from '../../common/Toast/Toast';
import { PanelEmbedFrame, type PanelEmbedFrameHandle } from './PanelEmbedFrame';
import { MonoPreviewFilter } from './MonoPreviewFilter';
import { MONO_FILTER_ID, isMonoFamily, keepsSidePreview } from './monoPreview';
import { PanelPresetToolbar } from './PanelPresetToolbar';
import { FrameRateSetting } from './FrameRateSetting';
import { showsFrameRateSetting } from './frameRateOptions';
import { resolvePanelNativeCanvas } from '../../../panel/embed/panelNativeCanvas';
import { saveBlobToFile } from '../../../lib/saveFile';
import { sanitizeFileName } from '../../../panel/widgets/lighting/page/mappingUtils';
import { QSeriesCoolerSettings } from './QSeriesCoolerSettings';
import { KrakenCoolerSettings } from './KrakenCoolerSettings';
import { Galahad2LcdRingEffectSection } from './Galahad2LcdRingEffect';
import { CorsairLcdSettings } from './CorsairLcdSettings';
import { HydroShift2RingSettings } from './HydroShift2RingSettings';
import { HydroShift2CurveHeadSettings } from './HydroShift2CurveHeadSettings';
import { HydroShift2CurveSettings } from './HydroShift2CurveSettings';
import { AsusGlacialLcdControls } from './AsusGlacialLcdDevicePage';
import { useHydroShift2CurveScreen } from './useHydroShift2CurveScreen';
import { hydroShift2CurveMediaPreviewUrl } from '../../../api/hydroshift2Curve';
import { useFirmwareStatus } from '../../../hooks/useFirmwareStatus';
import { EmptyState } from '../../common/EmptyState/EmptyState';
import { Button } from '../../common/Button/Button';
import { PanelArrowButton } from '../../../panel/chrome/PanelArrowButton';
import { broadcastLayoutChanged } from '../../../panel/engine/panelSync';
import { usePanelRecord } from '../../../panel/engine/usePanelRecord';
import { syncedAppThemeMode } from '../../../lib/settings';
import { useSkinStyles } from '../../../panel/skins/skinLoader';
import { applyPanelSkin, panelSkinScopeAttrs } from '../../../panel/theme/panelSkin';
import { buildPanelThemeVars, panelAccentColor, usePanelTheme, useResolvedPanelThemeMode, type PanelThemeHistory, type PanelThemeState, type TemplateSlotEdit } from '../../../panel/theme/panelTheme';
import { resolveGaugeGradient } from '../../../panel/theme/gaugeGradient';
import { PanelThemeSettings } from '../../../panel/editor/PanelThemeSettings';
import { lookupApp, sizesForSurface } from '../../../panel/widgets/registry';
import type { DeckEditView } from '../../../panel/widgets/types';
import { sizeToSpan } from '../../../panel/engine/grid';
import { useDeckInstance, DeckInstanceProvider } from '../../../panel/widgets/deck/useDeckInstance';
import { innerGridForSize } from '../../../panel/widgets/deck/deckLayout';
import { ErrorBoundary } from '../../common/ErrorBoundary/ErrorBoundary';
import {
  NZXT_KRAKEN_FAMILY,
  type PanelLayout,
  type PanelSurface,
  type PanelWidget,
  type PanelWidgetSize,
  type PanelConfigValue,
} from '../../../panel/types';
import { isRemotePanel, type PanelDevice } from '../../../panel/device/panelDevices';
import { defaultLayoutForSurface } from '../../../panel/engine/defaultLayout';
import { PanelWidgetCatalog, catalogEntriesFor } from '../../../panel/editor/PanelWidgetCatalog';
import { WidgetPlaylistEditor } from '../../../panel/editor/WidgetPlaylistEditor';
import { Card } from '../../common/Card/Card';
import '../../../panel/styles/tokens.scss';
import { useFocusStaticBackground } from '../../../panel/background/focusStaticBackground';
import styles from './PanelDevicePage.module.scss';
import { PanelRendererNotice } from './PanelRendererNotice';
import { TabScroller } from './TabScroller';

function isLandscapeCanvas(canvas?: { width?: number | null; height?: number | null }): boolean {
  return !!canvas?.width && !!canvas.height && canvas.width > canvas.height;
}


// An entry holds only what its edit touched, so an undo writes nothing else.
interface PanelEditSnapshot {
  layout?: PanelLayout;
  theme?: { state: PanelThemeState; keys: string[] };
  template?: TemplateSlotEdit;
}

// Module scope so a panel's history survives the page unmounting on navigation; session only.
const panelEditHistory = new Map<string, { undo: PanelEditSnapshot[]; redo: PanelEditSnapshot[] }>();
// The record's layout and theme as this page last knew them, so a change made while it was closed ends the history.
const panelEnd = new Map<string, { layout?: PanelLayout; theme?: string }>();

interface PanelDevicePageProps {
  device: PanelDevice;
  /** The service host's platform, empty until the ping lands. */
  platform?: string;
  // Threaded from the app router (Dashboard); useRoute is per-instance, so a
  // navigate() owned here would update the URL but not drive the visible page.
  onOpenFirmware?: () => void;
  // Deep-link a widget's edit sheet to a dashboard section (e.g. the gallery
  // widget's "Manage gallery" button opening the gallery page).
  onSectionNavigate?: (section: string) => void;
}

interface BrightnessResponse { brightness: number }
interface RotationParams { orientation: string; forceOrientation: boolean }
interface ToggleResponse { toggle: boolean }
interface CompatibilityRenderingResponse { enabled: boolean; supported: boolean }
interface KeepCursorOffResponse { enabled: boolean; supported: boolean }

const Y70_ORIENTATIONS = ['Landscape', 'Portrait', 'LandscapeFlipped', 'PortraitFlipped'] as const;
type Y70Orientation = (typeof Y70_ORIENTATIONS)[number];

// Bounds the wait for a rebooted panel to re-register. The cold qshell
// bootstrap runs ~2 min over USB-FFS; this only fires when the panel is not
// coming back at all (a wedged USB gadget needs a physical replug).
const REBOOT_COMPLETION_TIMEOUT_MS = 300_000;

// Q60/Q80 mount portrait or portrait-flipped only; no landscape orientation exists.
const QSERIES_ORIENTATIONS: readonly Y70Orientation[] = ['Portrait', 'PortraitFlipped'];

// While the disconnected empty state is showing, re-poll the USB/adb link so
// the page can tell apart "unplugged", "enumerated but adb wedged", and
// "Windows deferred the USB reset" without a full reload.
const QSERIES_LINK_POLL_INTERVAL_MS = 5_000;
export { DDC_PROBE_MS } from '../../../hooks/useDdcBrightness';
// After a manual repair, poll faster and give up once the recovery pass has
// had a realistic chance to bring adb back.
const QSERIES_LINK_REPAIR_POLL_INTERVAL_MS = 3_000;
const QSERIES_LINK_REPAIR_POLL_TIMEOUT_MS = 60_000;

// The orientation a record reports. The Meridian is a landscape panel, so an unreported one follows its canvas instead of the Y70's portrait default.
function recordOrientation(caps: PanelDeviceRecord['capabilities'] | null): Y70Orientation | undefined {
  if (caps?.orientation) return normalizeOrientation(caps.orientation);
  if (caps?.family !== MERIDIAN_FAMILY) return undefined;
  return (caps.cssHeight ?? 0) > (caps.cssWidth ?? 0) ? 'Portrait' : 'Landscape';
}

function normalizeOrientation(value: string | undefined | null): Y70Orientation {
  // The Y70 panel is a fixed portrait strip; an unset/unknown value defaults to
  // PortraitFlipped rather than landscape.
  if (!value) return 'PortraitFlipped';
  // Map legacy lowercase 'landscape' / 'portrait' to the Windows-style
  // PascalCase values the backend expects.
  const lower = value.toLowerCase();
  if (lower === 'portrait') return 'Portrait';
  if (lower === 'landscapeflipped' || lower === 'landscape_flipped') return 'LandscapeFlipped';
  if (lower === 'portraitflipped' || lower === 'portrait_flipped') return 'PortraitFlipped';
  if (lower === 'landscape') return 'Landscape';
  return (Y70_ORIENTATIONS as readonly string[]).includes(value)
    ? (value as Y70Orientation)
    : 'PortraitFlipped';
}

const TOUCH_REPAIR_ERROR_STATUSES = ['noPanel', 'noDigitizer', 'noHelper', 'failed'] as const;
type TouchRepairErrorStatus = (typeof TOUCH_REPAIR_ERROR_STATUSES)[number];

function toTouchRepairErrorStatus(status: string): TouchRepairErrorStatus {
  return (TOUCH_REPAIR_ERROR_STATUSES as readonly string[]).includes(status)
    ? (status as TouchRepairErrorStatus)
    : 'failed';
}

const WRITE_FAIL_TOAST_GAP_MS = 4000;

type Tab = 'widgets' | 'theme' | 'background' | 'settings';

type XeneonEdgeControlKey = 'brightness' | 'backlight' | 'contrast' | 'red' | 'green' | 'blue';

interface XeneonEdgeSettingsValues {
  brightness: number;
  backlight: number;
  contrast: number;
  red: number;
  green: number;
  blue: number;
}

// Backlight a dimmable cooler LCD runs at until the user moves the slider.
// Matches LianLiAioHandshake.DefaultBrightness in nexus-service.
const DEFAULT_LCD_BRIGHTNESS = 100;

// Bench-measured factory defaults (nexus-service XeneonEdgeDefaults); used
// only as a fallback if a settings read comes back with an unset field.
const XENEON_EDGE_DEFAULTS: XeneonEdgeSettingsValues = {
  brightness: 50,
  backlight: 100,
  contrast: 50,
  red: 151,
  green: 127,
  blue: 139,
};

function xeneonEdgePatchFor(key: XeneonEdgeControlKey, value: number): Partial<XeneonEdgeSettings> {
  switch (key) {
    case 'brightness': return { brightness: value };
    case 'backlight': return { backlight: value };
    case 'contrast': return { contrast: value };
    case 'red': return { red: value };
    case 'green': return { green: value };
    case 'blue': return { blue: value };
  }
}

const XENEON_EDGE_CONTROLS: { key: XeneonEdgeControlKey; labelKey: string; min: number; max: number }[] = [
  { key: 'brightness', labelKey: 'devices.y70.brightness', min: 0, max: 100 },
  { key: 'backlight', labelKey: 'devices.xeneonEdge.backlight', min: 0, max: 100 },
  { key: 'contrast', labelKey: 'devices.xeneonEdge.contrast', min: 0, max: 100 },
  { key: 'red', labelKey: 'devices.xeneonEdge.red', min: 0, max: 255 },
  { key: 'green', labelKey: 'devices.xeneonEdge.green', min: 0, max: 255 },
  { key: 'blue', labelKey: 'devices.xeneonEdge.blue', min: 0, max: 255 },
];

// Record-backed entries (promoted monitors) bind by their explicit record id:
// several records share the 'monitor' surface, so a surface scan would grab
// whichever was last seen. Everything else (Y70 / Q-series / simulators) takes
// the most recently active record for its surface (/panel/devices is sorted by
// lastSeenAt desc). Display-bound records are excluded from the surface match:
// they are per-physical-monitor and only their own row (panelRecordId) may edit
// them - a simulated monitor otherwise binds a real display's record, PATCHes
// its layout, and inherits its canvas instead of the preset's. A simulator binds
// only the record it allocated for itself, never one found by surface.
function matchPanelRecord(
  records: PanelDeviceRecord[] | undefined,
  panelRecordId: string | undefined,
  surface: PanelSurface,
  simulated = false,
): PanelDeviceRecord | undefined {
  if (simulated) return panelRecordId ? records?.find(d => d.id === panelRecordId) : undefined;
  return panelRecordId
    ? records?.find(d => d.id === panelRecordId)
    : records?.find(d => d.capabilities?.surface === surface && !d.displayId);
}

export function PanelDevicePage({ device, platform = '', onOpenFirmware, onSectionNavigate }: PanelDevicePageProps) {
  const { t, language } = useTranslation();
  // A simulated Q60 has no cooler or panel behind it, so no /qseries hardware read or write may fire for it.
  const isQSeries = device?.runtimeSurface === 'q60' && device.connectionKind !== 'simulated';
  const { items: firmwareItems, loaded: firmwareLoaded } = useFirmwareStatus(isQSeries);
  const [tab, setTab] = useState<Tab>('widgets');
  const [brightness, setBrightness] = useState(50);
  const [orientation, setOrientation] = useState<Y70Orientation>('PortraitFlipped');
  const [forceOrientation, setForceOrientation] = useState(true);
  const [compatibilityRendering, setCompatibilityRendering] = useState<CompatibilityRenderingResponse | null>(null);
  const [keepCursorOff, setKeepCursorOff] = useState<KeepCursorOffResponse | null>(null);
  const [screenOn, setScreenOn] = useState(true);
  const [autoLaunch, setAutoLaunch] = useState(true);
  const [reserveMonitor, setReserveMonitor] = useState(true);
  const [panelAlwaysOnTop, setPanelAlwaysOnTop] = useState<boolean | undefined>(undefined);
  const [qSeriesBrightness, setQSeriesBrightness] = useState(100);
  const [qSeriesScreenOff, setQSeriesScreenOff] = useState(false);
  const [qSeriesSleepWithHost, setQSeriesSleepWithHost] = useState(true);
  const [qSeriesSleepWhenLocked, setQSeriesSleepWhenLocked] = useState(true);
  const [recordSleepWhenLocked, setRecordSleepWhenLocked] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [layout, setLayout] = useState<PanelLayout>(() => defaultLayoutForSurface('y70'));
  // The layout an edit is measured against; updateLayout moves it ahead of the render.
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const recordEditRef = useRef<((before: PanelEditSnapshot, key?: string) => void) | null>(null);
  const resetHistoryRef = useRef<() => void>(() => undefined);
  // The record's layout as last read or written; one that differs on a later read was written by something else.
  const knownLayoutRef = useRef<PanelLayout | null>(null);
  const themeKnownRef = useRef<string | null>(null);
  const setKnownLayout = useCallback((known: PanelLayout) => {
    knownLayoutRef.current = known;
    panelEnd.set(device.id, { ...panelEnd.get(device.id), layout: known });
  }, [device.id]);
  const [editingDeviceId, setEditingDeviceId] = useState<string | null>(null);
  // Live canvas size reported by the kiosk's SPA via capabilities. Overrides
  // the hardcoded profile (which assumes a single Y70 model) so the simulator
  // iframe matches whatever Y70 variant + Windows DPI scaling is actually
  // attached.
  const [liveCanvas, setLiveCanvas] = useState<{ width: number; height: number } | null>(null);
  const [liveDpr, setLiveDpr] = useState<number | null>(null);
  // Physical density from the record (capabilities.dpi, curated known
  // displays like the Xeneon Edge); null falls back to the surface default.
  const [liveDpi, setLiveDpi] = useState<number | null>(null);
  const [configuringWidgetId, setConfiguringWidgetId] = useState<string | null>(null);
  // Derived, never snapshotted: the on-device panel writes its own edits back
  // through the panel/device reverse sync below, so a copy of the widget goes
  // stale the moment its size or config changes anywhere but here. Resolving
  // to null when the id no longer exists also closes the pane when the widget
  // is removed on the device.
  const configuringWidget = configuringWidgetId ? findWidgetById(layout, configuringWidgetId) ?? null : null;
  // The display's widget menu Open item opened this page for it: its settings, and the right-clicked deck key, open first.
  const [linkedTarget, setLinkedTarget] = useState<PanelEditorTarget | null>(null);
  useEffect(() => {
    if (!editingDeviceId) return;
    const target = takePanelEditorTarget(editingDeviceId);
    if (!target) return;
    setLinkedTarget(target);
    setConfiguringWidgetId(target.widgetId);
  }, [editingDeviceId]);
  useEffect(() => {
    if (linkedTarget && configuringWidgetId !== linkedTarget.widgetId) setLinkedTarget(null);
  }, [configuringWidgetId, linkedTarget]);
  // Types already on this panel, across pages and docked widgets, for the single-instance gate.
  const placedTypes = useMemo(
    () => [...new Set(allLayoutWidgets(layout).map(w => w.type))],
    [layout],
  );
  // Our own PATCHes echo back as panel/device broadcasts, and the reverse
  // sync below refetches on them. Applying that echo would revert a
  // controlled input to the value its round trip started with - the
  // monitoring label field and the deck URL field write per keystroke, so a
  // character typed inside the window would be lost.
  const pendingWritesRef = useRef(0);
  const writeSeqRef = useRef(0);
  const rotationSeqRef = useRef(0);
  const confirmedRotationRef = useRef<PanelRotation>(0);
  // A broadcast skipped during a local write is DEFERRED, not dropped: the
  // service broadcasts before the PATCH response returns, so our own echo is
  // skipped too and no later frame would arrive to trigger a catch-up. A
  // genuine device edit inside the window would be lost until some unrelated
  // broadcast - the very bug this page is being fixed for.
  const missedBroadcastRef = useRef(false);
  // The first edit on a record-less surface allocates; the service broadcasts
  // that record before the POST returns. The unbound topic branch must not
  // bind from the broadcast, or a second edit persists ahead of the first.
  const allocatingRef = useRef(false);
  const embedFrameRef = useRef<PanelEmbedFrameHandle | null>(null);
  const [screenshotBusy, setScreenshotBusy] = useState(false);
  const [resetPersonalizationConfirmOpen, setResetPersonalizationConfirmOpen] = useState(false);
  const [resettingPersonalization, setResettingPersonalization] = useState(false);
  const [resetHardwareConfirmOpen, setResetHardwareConfirmOpen] = useState(false);
  const [resettingHardware, setResettingHardware] = useState(false);
  const [rebootPanelConfirmOpen, setRebootPanelConfirmOpen] = useState(false);
  const [rebootingPanel, setRebootingPanel] = useState(false);
  // Epoch of the in-flight reboot request; null when none. Compared against the
  // record's lastSeenAt to decide the panel is back.
  const rebootRequestedAtRef = useRef<number | null>(null);
  const [factoryResetConfirmOpen, setFactoryResetConfirmOpen] = useState(false);
  const [factoryResettingPanel, setFactoryResettingPanel] = useState(false);
  // Bumped after a hardware reset so the settings-load effect AND the Xeneon
  // DDC fetch effect re-read the now-defaulted state from the service; their
  // completion is also what clears resettingHardware.
  const [settingsRefreshNonce, setSettingsRefreshNonce] = useState(0);
  const { push: pushToast } = useToastSafe();
  // One-shot flash request forwarded to the preview iframe when an edit is
  // rejected (a resize that can't fit). nonce re-fires repeat rejections.
  const [flashSignal, setFlashSignal] = useState<{ widgetId: string; nonce: number } | null>(null);
  // Per-panel persisted settings off the device record (promoted monitors).
  const [recordReserve, setRecordReserve] = useState(true);
  const [recordAlwaysOnTop, setRecordAlwaysOnTop] = useState(true);
  const [recordWidgetsLocked, setRecordWidgetsLocked] = useState(false);
  const [recordAutoOrient, setRecordAutoOrient] = useState(true);
  const [recordKeepCursorOff, setRecordKeepCursorOff] = useState(false);
  const [recordRestricted, setRecordRestricted] = useState(false);
  const [recordRotation, setRecordRotation] = useState<PanelRotation>(0);
  const [recordSupportedRotations, setRecordSupportedRotations] = useState<PanelRotation[]>(() => resolveSupportedRotations(undefined, false));
  const [recordMirror, setRecordMirror] = useState(false);
  const [recordSupportsPortrait, setRecordSupportsPortrait] = useState(false);
  const [recordOffersRotation, setRecordOffersRotation] = useState(false);
  const [recordLcdBrightness, setRecordLcdBrightness] = useState(DEFAULT_LCD_BRIGHTNESS);
  const [recordTouch, setRecordTouch] = useState<boolean | undefined>(undefined);
  // Curated display family (capabilities.family, e.g. 'xeneon-edge') off the
  // matched record - drives which promoted-monitor-only settings apply.
  const [matchedFamily, setMatchedFamily] = useState<string | undefined>(undefined);
  // A simulator has no matched record family, so it takes the one of the device it stands in for.
  const recordFamily = matchedFamily ?? device?.family;
  const [recordWidgetSize, setRecordWidgetSize] = useState<PanelWidgetSizeMode | null>(null);
  const [pendingWidgetSize, setPendingWidgetSize] = useState<PanelWidgetSizeMode | null>(null);
  // The size slider's snapped stop while it is being dragged or typed, before it commits.
  const [widgetSizeDraft, setWidgetSizeDraft] = useState<PanelWidgetSizeMode | null>(null);
  // The glass drives hardware settings and record matching; `surface` is the one whose
  // layout rules the panel follows, which Widget size can swap.
  const glassSurface = device?.runtimeSurface ?? 'y70';
  const surface = panelLayoutSurface(glassSurface, recordFamily, recordWidgetSize);
  const widgetSizeOptions = panelWidgetSizeOptions(glassSurface, recordFamily);
  const widgetSizeMode = resolvePanelWidgetSize(glassSurface, recordFamily, recordWidgetSize);
  const isSimulated = device?.connectionKind === 'simulated';
  const simulatorId = isSimulated ? device?.sourceId : undefined;
  const boundRecordId = useCallback(
    () => (isSimulated
      ? (simulatorId ? getSimulatedPanelRecordId(simulatorId) : undefined)
      : device?.panelRecordId),
    [isSimulated, simulatorId, device?.panelRecordId],
  );
  // Simulated panels render a preview that never takes the focus hold.
  const backgroundHeldBy = useFocusStaticBackground(glassSurface, !isSimulated);
  const supportsDisplayControls = device?.capabilities.displayControls ?? glassSurface === 'y70';
  const supportsAutoLaunch = device?.capabilities.launchClose ?? glassSurface === 'y70';
  // Y70 connected as a monitor only (no USB serial channel): brightness and
  // screen power have no hardware path, but layout/theme/orientation still
  // work over the video connection.
  const usbDisconnected = device?.warning === 'usb-disconnected';
  // Serial/USB up but no video display attached: the panel has nothing to
  // render on, so prompt the user to connect the display cable.
  const displayDisconnected = device?.warning === 'display-disconnected';
  const touchMissing = device?.touchState === 'missing';
  // Promoted monitor panels: bound to an OS display (per-panel reserve +
  // rotation live on the record / displays API).
  const isMonitorPanel = !!device?.displayId && !!device?.panelRecordId;
  // The record's touch flag is authoritative once loaded; the device entry's
  // UI capability seeds it for first paint. A glass laid out as another surface
  // keeps its own input.
  const glassTouch = recordTouch ?? device?.capabilities.touch;
  const deviceTouch = surface === glassSurface ? glassTouch : surfaceSupportsTouch(glassSurface, glassTouch);
  // The toggle is offered exactly where the see-through (desktop) background exists, the same gate as the backdrop picker.
  // The Linux kiosk host has no on-top support, so the toggle would do nothing there.
  const alwaysOnTopAvailable = supportsDesktopWallpaper(glassSurface, !!device?.displayId) && platform !== 'linux';
  const genericDisplay = isGenericDisplayPanel(glassSurface, recordFamily, isMonitorPanel);
  // Touch-capable panels with a bound record; the glassSurface clause excludes phone sessions.
  const restrictedToggleShown = !!editingDeviceId && glassSurface !== 'phone' && surfaceSupportsTouch(glassSurface, glassTouch);
  const pagesAllowed = surfaceAllowsPages(surface, deviceTouch, isMonitorPanel, genericDisplay);
  // A mouse-only generic display renders its first page only (as PanelApp does); later stored pages stay in the layout untouched.
  const genericOnePage = genericSinglePage(genericDisplay, surface, deviceTouch);
  const registryTouch = isMonitorPanel ? true : deviceTouch;
  const layoutDpi = panelLayoutDpi(glassSurface, recordFamily, recordWidgetSize, liveDpi, DEFAULT_SURFACE_DPI);
  // Physical px = canvas x dpr. liveCanvas and a real record's previewSize are CSS px
  // (scaled by the record dpr), except the Q-series, whose WebView reports physical px;
  // a simulated preset's previewSize is native px with no previewDpr (dpr 1).
  const canvasDpr = glassSurface === 'q60' ? 1 : ((liveCanvas ? liveDpr : device?.previewDpr) || 1);
  // Same canvas, ratio and density the editor's monitor grid uses (monitorGridCapacity).
  const editorCanvas = liveCanvas ?? device?.previewSize;
  // A quarter-turn render swaps the single tile's axes to follow the effective size.
  const transposedTile = tileTransposed(surface, recordRotation, editorCanvas);
  const densitySlots = editorCanvas
    ? densityShortSideSlots(editorCanvas.width, editorCanvas.height, canvasDpr, layoutDpi ?? device?.previewDpi ?? DEFAULT_SURFACE_DPI.monitor)
    : undefined;
  const shortSideSlots = panelShortSideSlots(glassSurface, recordFamily, recordWidgetSize, densitySlots);
  const exactGrid = panelExactGrid(glassSurface, recordFamily, recordWidgetSize);
  const chromeGrid = useMemo(
    () => largeChromeGrid(glassSurface, recordFamily, liveDpi, DEFAULT_SURFACE_DPI, densitySlots),
    [glassSurface, recordFamily, liveDpi, densitySlots],
  );
  const previewGridDpi = liveCanvas && layoutDpi
    ? layoutDpi / canvasDpr
    : (surface === 'monitor' && (layoutDpi ?? device?.previewDpi)
      ? (layoutDpi ?? device?.previewDpi ?? DEFAULT_SURFACE_DPI.monitor) / canvasDpr
      : undefined);
  const previewChrome = useMemo(() => previewChromeGrid(chromeGrid, surface, previewGridDpi, canvasDpr), [chromeGrid, surface, previewGridDpi, canvasDpr]);
  const gridLandscape = isLandscapeCanvas(liveCanvas ?? device?.previewSize);
  const forcedGrid = useMemo(() => forcedGridOf(shortSideSlots, gridLandscape, exactGrid), [shortSideSlots, gridLandscape, exactGrid]);
  // The layout surface and input a fetched record implies, for normalizing its
  // layout before the record's widget size reaches state.
  const layoutSurfaceOf = useCallback((record: PanelDeviceRecord | null | undefined, touch: boolean | undefined) => {
    const caps = record?.capabilities;
    const family = caps?.family ?? device?.family;
    const sizeOf = recordWidgetSizeOf(record, glassSurface);
    const laidOut = panelLayoutSurface(glassSurface, family, sizeOf);
    // Same canvas the editor grid reads: the record's own, else the device entry's.
    const recordCanvas = recordCanvasOf(record);
    const canvas = recordCanvas ? { width: recordCanvas.width, height: recordCanvas.height } : device?.previewSize;
    const dpi = panelLayoutDpi(glassSurface, family, sizeOf, caps?.dpi, DEFAULT_SURFACE_DPI)
      ?? device?.previewDpi ?? DEFAULT_SURFACE_DPI.monitor;
    const canvasDensitySlots = canvas
      ? densityShortSideSlots(canvas.width, canvas.height, glassSurface === 'q60' ? 1 : (recordCanvas ? recordCanvas.dpr : device?.previewDpr) || 1, dpi)
      : undefined;
    return {
      surface: laidOut,
      transposedTile: tileTransposed(laidOut, resolveRecordRotation(record), canvas),
      touch: record?.displayId ? true : laidOut === glassSurface ? touch : surfaceSupportsTouch(glassSurface, touch),
      forcedGrid: forcedGridOf(
        panelShortSideSlots(glassSurface, family, sizeOf, canvasDensitySlots),
        isLandscapeCanvas(canvas),
        panelExactGrid(glassSurface, family, sizeOf),
      ),
    };
  }, [glassSurface, device?.family, device?.previewSize, device?.previewDpi, device?.previewDpr]);
  // Promoted monitors with a DDC/CI-capable display get a brightness-only
  // settings tab wired to the generic /displays brightness endpoint.
  const ddcDisplayId = device?.displayId ?? null;
  const { value: ddcBrightness, setValue: setDdcBrightness } = useDdcBrightness(ddcDisplayId);
  const ddcSupported = ddcDisplayId !== null && ddcBrightness !== null;
  // Rotation and the monitor-reserve guard exist only on hosts that
  // implement them (rotation: Windows, macOS; reserve: Windows).
  const [hostCaps, setHostCaps] = useState<{ rotation: boolean; reserve: boolean; primary: boolean } | null>(null);
  useEffect(() => {
    if (!isMonitorPanel) return;
    let cancelled = false;
    fetchDisplayTopology().then(topo => {
      if (cancelled || !topo) return;
      setHostCaps({
        rotation: topo.rotationSupported,
        reserve: topo.reserveSupported,
        primary: topo.displays.find(d => d.id === device?.displayId)?.isPrimary === true,
      });
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [isMonitorPanel, device?.displayId]);
  const monitorRotation = isMonitorPanel && hostCaps?.rotation === true;
  const monitorReserve = isMonitorPanel && hostCaps?.reserve === true;
  // The guards that keep windows or the mouse off a panel cannot apply to the display the desktop lives on.
  const monitorGuards = monitorReserve && hostCaps?.primary !== true;
  // Only the curated Xeneon Edge family carries a physical orientation
  // sensor; other promoted monitors keep the manual-only rotation picker.
  const monitorAutoOrient = monitorRotation && recordFamily === 'xeneon-edge';
  // Independent of host rotation support: the Xeneon Edge's native settings
  // tab (brightness/backlight/contrast/RGB) must stay reachable even when
  // this host implements neither DDC nor OS rotation.
  const isXeneonEdgePanel = isMonitorPanel && recordFamily === 'xeneon-edge';
  // The record's family arrives after the first paint; the streamed row claims the cooler's
  // device id, which is known at once, so the Kraken's tab never waits on the record.
  const isKrakenPanel = recordFamily === NZXT_KRAKEN_FAMILY || device?.sourceId === NZXT_KRAKEN_FAMILY;
  const supportsMountOrientation = surfaceSupportsMountOrientation(glassSurface, recordFamily) && !isKrakenPanel;
  // The iCUE LINK cooler's LCD: its screen module's own controls live in this tab, the
  // way the Kraken's cooler does. Other 'lcd-round' panels have no control channel.
  const isCorsairLinkLcdPanel = recordFamily === 'corsair-link-lcd' && !isSimulated;
  const isHydroShift2Panel = recordFamily === 'lianli-hydroshift2' && !isSimulated;
  const isHydroShift2CurvePanel = recordFamily === 'lianli-hydroshift2-curve' && !isSimulated;
  const isGlacialLcdPanel = recordFamily === 'asus-glacial-lcd' && !isSimulated;
  const isGalahad2LcdPanel = recordFamily === 'lianli-galahad2-lcd' && !isSimulated;
  const curveScreen = useHydroShift2CurveScreen(isHydroShift2CurvePanel);
  // Cooler LCDs whose firmware takes a backlight command. The service decides
  // which those are and stamps the capability on the record, so a new dimmable
  // model needs no edit here. The setting lives on the record, so it rides the
  // same PATCH as the mounting toggles below rather than its own endpoint.
  const [recordSupportsBrightness, setRecordSupportsBrightness] = useState(false);
  const isDimmableLcdPanel = recordSupportsBrightness && !isSimulated;
  // The one brightness slider on this page that rides the schedule: the Y70's, a
  // DDC display's, the Xeneon Edge's top Brightness (its display id), or a
  // dimmable streamed LCD's (its panel record id).
  const scheduleKey = supportsDisplayControls || supportsAutoLaunch ? 'y70'
    : ddcSupported ? ddcDisplayId
      : isXeneonEdgePanel && device?.displayId ? device.displayId
        : isDimmableLcdPanel && device?.panelRecordId ? `panel-lcd:${device.panelRecordId}`
          : null;
  const { binding: scheduleBinding, modal: scheduleModal } = useDeviceScheduleBinding(scheduleKey, true);
  // Streamed cooler LCDs (e.g. the Aftershock Glacier Matrix) whose driver can
  // hand the screen to Windows as a virtual monitor. While on, the service
  // streams the desktop instead of Nexus content and the Widgets/Theme/
  // Background tabs are inert.
  const [recordSupportsSecondaryMonitor, setRecordSupportsSecondaryMonitor] = useState(false);
  const isSecondaryMonitorCapablePanel = recordSupportsSecondaryMonitor && !isSimulated;
  const [recordSecondaryMonitor, setRecordSecondaryMonitor] = useState(false);
  // Streamed displays and display-bound kiosk panels take a frame rate cap; the list says which are streamed.
  const [recordStreamed, setRecordStreamed] = useState(false);
  const [recordDisplayBound, setRecordDisplayBound] = useState(false);
  const [recordFpsCap, setRecordFpsCap] = useState<number | null>(null);
  const hasFrameRateSetting = showsFrameRateSetting(recordStreamed, recordDisplayBound, isSimulated);
  const [recordSecondaryMonitorState, setRecordSecondaryMonitorState] =
    useState<PanelDeviceRecord['secondaryMonitorState']>(null);
  const [recordSecondaryMonitorHolder, setRecordSecondaryMonitorHolder] = useState<string | null>(null);
  // The Xeneon Edge's native settings block (msgid 0x0e read, ~1s on the
  // bench) - null hides the whole block until the read completes.
  const [xeneonSettings, setXeneonSettings] = useState<XeneonEdgeSettingsValues | null>(null);
  useEffect(() => {
    if (!isXeneonEdgePanel || !device?.displayId) return;
    let cancelled = false;
    fetchXeneonEdgeSettings(device.displayId).then(settings => {
      if (cancelled || !settings) return;
      setXeneonSettings({
        brightness: settings.brightness ?? XENEON_EDGE_DEFAULTS.brightness,
        backlight: settings.backlight ?? XENEON_EDGE_DEFAULTS.backlight,
        contrast: settings.contrast ?? XENEON_EDGE_DEFAULTS.contrast,
        red: settings.red ?? XENEON_EDGE_DEFAULTS.red,
        green: settings.green ?? XENEON_EDGE_DEFAULTS.green,
        blue: settings.blue ?? XENEON_EDGE_DEFAULTS.blue,
      });
    }).catch(() => {}).finally(() => {
      // A hardware reset holds its busy flag until this ~1s DDC re-read
      // lands, so the sliders can't take a drag on pre-reset values that
      // the refetch is about to stomp.
      setResettingHardware(false);
    });
    return () => { cancelled = true; };
  }, [isXeneonEdgePanel, device?.displayId, settingsRefreshNonce]);
  // Strip panels turned landscape (Y70 682x2560 = 3.75, Xeneon Edge
  // 2560x720 = 3.56) leave the canvas a sliver inside the tall side-by-side
  // preview column, so they stack instead: options above, canvas docked
  // below. Q-series (1.78) and ordinary monitors (16:9 = 1.78, 21:9 = 2.33)
  // stay side-by-side.
  //
  // Both halves of this read the SAME canvas the preview frame renders, so
  // the dock and the canvas flip in one state update. Deriving the landscape
  // test from `orientation` instead splits it across two writers a rotation
  // updates at different times - the auto-orient worker rewrites orientation
  // immediately, while cssWidth/cssHeight only land when
  // DisplayTopologyWatcher's 500ms debounce fires SyncPromotedPanelCapabilities
  // - so the layout would visibly restack half a second before the canvas.
  const STRIP_ASPECT_MIN = 2.5;
  const previewCanvas = liveCanvas ?? device?.previewSize;
  const isStripPanel = !!previewCanvas && previewCanvas.width > 0 && previewCanvas.height > 0
    && Math.max(previewCanvas.width, previewCanvas.height)
       / Math.min(previewCanvas.width, previewCanvas.height) >= STRIP_ASPECT_MIN;
  const dockPreview = isStripPanel && previewCanvas!.width > previewCanvas!.height && !keepsSidePreview(recordFamily);
  // The panel's live orientation, read from the same canvas the preview frame
  // renders, so the immersive-on-load toggle offers exactly the immersive views
  // the device can actually open.
  const previewLandscape = !!previewCanvas && previewCanvas.width > previewCanvas.height;
  const settingsAvailable = supportsDisplayControls || supportsAutoLaunch || ddcSupported
    || monitorRotation || monitorReserve || isMonitorPanel
    // The Xeneon Edge's native settings replace DDC brightness for this
    // family, so it must not depend on ddcSupported/monitorRotation.
    || isXeneonEdgePanel
    // Q60 carries an AIO cooler, so its settings tab hosts the cooler firmware options.
    || (glassSurface === 'q60' && !isSimulated)
    // Same for the Kraken: the glass is a panel, the cooler around it is the
    // settings tab. A simulated one has no cooler to talk to, so the tab would
    // open empty.
    || (isKrakenPanel && !isSimulated)
    // Cooler glass fed pushed frames, or any panel that mounts either way up:
    // the tab hosts its mount orientation.
    || ((supportsMountOrientation || recordSupportsPortrait || recordOffersRotation) && !isSimulated)
    // A dimmable panel earns the tab on its own, so the capability does not
    // depend on the surface also being mount-orientable.
    || isDimmableLcdPanel
    || isSecondaryMonitorCapablePanel
    || hasFrameRateSetting
    || isGlacialLcdPanel
    || isGalahad2LcdPanel;
  const activeTab: Tab = tab === 'settings' && !settingsAvailable ? 'widgets' : tab;
  // Theme and layout read and write the panel record for simulators and hardware alike;
  // a simulator has no display or cooler, so its hardware controls are off.
  const panelRecord = usePanelRecord(editingDeviceId);
  const themeKey = (state: PanelThemeState) => JSON.stringify(themePatchFromState(state));
  const themeHistory = useMemo<PanelThemeHistory>(() => ({
    beforePersist: (before, keys) => recordEditRef.current?.({ theme: { state: before, keys } }),
    beforeTemplate: slot => recordEditRef.current?.({ template: slot }),
    templateReplaced: () => resetHistoryRef.current(),
    recordRead: (next, first) => {
      const key = themeKey(next);
      const prior = first ? panelEnd.get(device.id)?.theme : themeKnownRef.current ?? undefined;
      if (prior !== undefined && prior !== key) resetHistoryRef.current();
      themeKnownRef.current = key;
      panelEnd.set(device.id, { ...panelEnd.get(device.id), theme: key });
    },
  }), [device.id]);
  const panelTheme = usePanelTheme(panelRecord, editingDeviceId, true, true, themeHistory, recordFamily);
  const theme = panelTheme.theme;
  const { getSettledTheme, restoreTheme, restoreTemplate, getTemplateState } = panelTheme;
  // Our own commits move the settled theme; the read that echoes them must not look like someone else's.
  useEffect(() => {
    if (themeKnownRef.current === null) return;
    themeKnownRef.current = themeKey(getSettledTheme());
    panelEnd.set(device.id, { ...panelEnd.get(device.id), theme: themeKnownRef.current });
  }, [theme, getSettledTheme, device.id]);
  const widgetSizeStops = useMemo(() => {
    const options = panelWidgetSizeOptions(glassSurface, recordFamily);
    return options ? widgetSizeStops_(options, densitySlots) : [];
  }, [glassSurface, recordFamily, densitySlots]);
  const widgetSizeTrack = useMemo(() => widgetSizeTrackStops(widgetSizeStops), [widgetSizeStops]);
  const widgetSizePercentOf = (mode: PanelWidgetSizeMode) => {
    const options = panelWidgetSizeOptions(glassSurface, recordFamily);
    return (options ? stopForWidgetSize(options, widgetSizeStops, mode, densitySlots)?.percent : undefined) ?? 100;
  };
  const syncedAppMode = syncedAppThemeMode(theme.appThemeMode, theme.appResolvedThemeMode);
  // Same skin pass as PanelApp so the preview resolves the skin accent identically.
  const skinnedTheme = useMemo(() => applyPanelSkin(theme), [theme]);
  const effectiveThemeMode = skinnedTheme.themeSyncWithDesktop ? syncedAppMode : skinnedTheme.themeMode;
  const resolvedPanelThemeMode = useResolvedPanelThemeMode(effectiveThemeMode);
  // The monitoring settings pane edits the panel's gauge gradient in place; the
  // simulator iframe repaints from the same theme via the postMessage sync.
  const gaugeAccent = panelAccentColor(skinnedTheme);
  const gaugeGradientValue = useMemo<PanelGaugeGradientValue>(() => ({
    stops: resolveGaugeGradient(theme.gaugeGradient, gaugeAccent),
    source: theme.gaugeGradient,
    accent: gaugeAccent,
    mode: resolvedPanelThemeMode,
    preview: panelTheme.previewGaugeGradient,
    commit: panelTheme.commitGaugeGradient,
  }), [theme.gaugeGradient, gaugeAccent, resolvedPanelThemeMode, panelTheme.previewGaugeGradient, panelTheme.commitGaugeGradient]);
  // Desktop resolved mode from the app theme (concrete dark/light, not 'system').
  // Used for the widget preview in InlineWidgetSettings so it inherits the
  // desktop chrome's active theme instead of the panel theme.
  const desktopResolvedThemeMode = useResolvedPanelThemeMode(syncedAppMode);
  // The widget preview + add-widget catalog render inside the desktop chrome,
  // where --accent is the desktop app's, not this panel's. Inject the panel's
  // accent vars (at the preview's own resolved mode) so previews highlight in
  // the panel's hue instead of the desktop default.
  const panelPreviewThemeStyle = useMemo(
    () => buildPanelThemeVars(skinnedTheme, desktopResolvedThemeMode),
    [skinnedTheme, desktopResolvedThemeMode],
  );

  // The previews sit outside a panel skin scope, so they take the skin's attributes (segment numerals, per-font rules) directly.
  const skinStylesReady = useSkinStyles(skinnedTheme.skin);
  const panelPreviewSkinAttrs = useMemo(
    () => (skinStylesReady ? panelSkinScopeAttrs(skinnedTheme) ?? undefined : undefined),
    [skinStylesReady, skinnedTheme],
  );

  // The dashboard's own menus take the panel's accent but keep the app font.
  const dashboardMenuThemeStyle = useMemo(() => splitPanelFontStyle(panelPreviewThemeStyle).chrome, [panelPreviewThemeStyle]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    Promise.all([
      supportsDisplayControls ? fetchService<BrightnessResponse>('/y70/brightness') : Promise.resolve(null),
      supportsDisplayControls ? fetchService<RotationParams>('/y70/rotation') : Promise.resolve(null),
      supportsDisplayControls ? fetchService<ToggleResponse>('/y70/toggle') : Promise.resolve(null),
      isQSeries ? getQSeriesRotation() : Promise.resolve(null),
      isQSeries ? getQSeriesDisplay() : Promise.resolve(null),
      fetchPreferences(),
      fetchPanelDevices(),
      // Tolerates a service that predates the route (relay to an older host).
      supportsDisplayControls ? fetchService<CompatibilityRenderingResponse>('/y70/compatibility-rendering').catch(() => null) : Promise.resolve(null),
      supportsDisplayControls ? fetchService<KeepCursorOffResponse>('/y70/keep-cursor-off').catch(() => null) : Promise.resolve(null),
    ]).then(([b, r, tog, qRotation, qDisplay, prefs, devices, compat, cursorOff]) => {
      if (cancelled) return;
      if (b) setBrightness(b.brightness);
      setCompatibilityRendering(compat);
      setKeepCursorOff(cursorOff);
      if (r) {
        setOrientation(normalizeOrientation(r.orientation));
        setForceOrientation(r.forceOrientation ?? true);
      }
      if (qRotation) setOrientation(normalizeOrientation(qRotation.orientation));
      if (qDisplay) {
        setQSeriesBrightness(qDisplay.brightness);
        setQSeriesScreenOff(qDisplay.screenOff);
        setQSeriesSleepWithHost(qDisplay.sleepWithHost);
        setQSeriesSleepWhenLocked(qDisplay.sleepWhenLocked);
      }
      // /y70/toggle returns the persisted ScreenOff value, not "screen on".
      if (tog) setScreenOn(!tog.toggle);
      const match = matchPanelRecord(devices?.devices, boundRecordId(), glassSurface, isSimulated);
      setEditingDeviceId(match?.id ?? null);
      const canvas = recordCanvasOf(match);
      setLiveCanvas(canvas ? { width: canvas.width, height: canvas.height } : null);
      setLiveDpr(canvas?.dpr ?? null);
      setLiveDpi(match?.capabilities?.dpi ?? null);
      // Per-panel persisted settings (promoted monitors).
      setRecordReserve(match?.reserveMonitor ?? true);
      setRecordAlwaysOnTop(match?.alwaysOnTop ?? true);
      setRecordWidgetsLocked(resolveWidgetsLocked(match?.widgetsLocked, match?.layout ? allLayoutWidgets(match.layout) : []));
      setRecordAutoOrient(match?.autoOrient ?? true);
      setRecordKeepCursorOff(match?.keepCursorOff ?? false);
      setRecordRestricted(match?.restrictedMode ?? false);
      confirmedRotationRef.current = resolveRecordRotation(match);
      setRecordRotation(confirmedRotationRef.current);
      setRecordMirror(match?.mirror ?? false);
      setRecordSupportsPortrait(match?.capabilities?.supportsPortrait ?? false);
      setRecordSupportedRotations(resolveSupportedRotations(match?.supportedRotations, match?.capabilities?.supportsPortrait ?? false));
      setRecordOffersRotation(serviceOffersRotation(match?.supportedRotations));
      setRecordLcdBrightness(match?.lcdBrightness ?? DEFAULT_LCD_BRIGHTNESS);
      setRecordSleepWhenLocked(match?.sleepWhenLocked ?? true);
      setRecordSupportsBrightness(match?.capabilities?.supportsBrightness ?? false);
      setRecordSupportsSecondaryMonitor(match?.capabilities?.supportsSecondaryMonitor ?? false);
      setRecordSecondaryMonitor(match?.secondaryMonitor ?? false);
      setRecordSecondaryMonitorState(match?.secondaryMonitorState ?? null);
      setRecordSecondaryMonitorHolder(match?.secondaryMonitorHolder ?? null);
      setRecordStreamed(match?.streamed === true);
      setRecordDisplayBound(!!match?.displayId);
      setRecordFpsCap(match?.fpsCap ?? null);
      setMatchedFamily(match?.capabilities?.family);
      setRecordWidgetSize(recordWidgetSizeOf(match, glassSurface) ?? null);
      const loadedOrientation = recordOrientation(match?.capabilities);
      if (loadedOrientation) setOrientation(loadedOrientation);
      setRecordTouch(match?.capabilities?.touch);
      const loaded = layoutSurfaceOf(match, match?.capabilities?.touch ?? device?.capabilities.touch);
      const savedLayout = match?.layout ?? defaultLayoutForSurface(loaded.surface, match?.capabilities?.family ?? device?.family, loaded.forcedGrid?.landscape);
      if (match?.layout) {
        // A layout written while this page was closed is not the one the kept history ended on.
        const ended = panelEnd.get(device.id)?.layout;
        if (ended && layoutEditsDiffer(ended, match.layout)) resetHistoryRef.current();
        setKnownLayout(match.layout);
      }
      setLayout(normalizePanelLayout(savedLayout, loaded.surface, loaded.touch, loaded.forcedGrid, !!match?.displayId, loaded.transposedTile));
      if (prefs) {
        setAutoLaunch(prefs.panel?.autoLaunch ?? true);
        setReserveMonitor(prefs.panel?.reserveMonitor ?? true);
        setPanelAlwaysOnTop(prefs.panel?.alwaysOnTop);
      }
      setLoaded(true);
      // Non-Xeneon panels re-enable the hardware-reset button once these
      // reads land; Xeneon waits for its slower DDC re-read above.
      if (!isXeneonEdgePanel) setResettingHardware(false);
    }).catch(() => { if (!cancelled) { setLoaded(true); setResettingHardware(false); } });
    return () => { cancelled = true; };
  }, [glassSurface, layoutSurfaceOf, supportsDisplayControls, isQSeries, isXeneonEdgePanel, boundRecordId, isSimulated, device?.capabilities.touch, device?.family, settingsRefreshNonce, device.id, setKnownLayout]);

  const pushBrightness = (value: number) => {
    setBrightness(value);
    if (!supportsDisplayControls) return;
    postService('/y70/brightness', { brightness: value }).catch(() => {});
  };

  // Live preview only - no HID write. Keeps the slider silky during drag; the
  // write fires once from previewXeneonControl's callers on commit.
  const previewXeneonControl = (key: XeneonEdgeControlKey, value: number) => {
    setXeneonSettings(prev => (prev ? { ...prev, [key]: value } : prev));
  };

  const commitXeneonControl = (key: XeneonEdgeControlKey, value: number) => {
    previewXeneonControl(key, value);
    if (!device?.displayId) return;
    // The response carries what the panel actually applied, which is not
    // always what was asked: the service clamps to the control's range, and a
    // write can fail. Show the panel's value, not the requested one.
    void setXeneonEdgeSettings(device.displayId, xeneonEdgePatchFor(key, value))
      .then(applied => {
        const echoed = applied?.[key];
        if (typeof echoed !== 'number') return;
        setXeneonSettings(prev => (prev ? { ...prev, [key]: echoed } : prev));
      })
      .catch(() => {});
  };

  // Editor capacity must match the runtime grid, or placements the editor
  // allows get clamped on the device (and canvas the device offers stays
  // unreachable here). Promoted monitors derive it from the same capacity
  // math the kiosk runs, on the record's physical canvas (css x dpr) and
  // density; simulated phone presets derive it from the preset canvas via
  // the shared simulator viewport math; the remaining surfaces have fixed
  // per-surface grids.
  const editorCapacity = useMemo(() => {
    // A single-widget surface (Q-series, the Kraken's round glass) is exactly
    // its one tile; the multi-page fallback below would offer canvas that does
    // not exist and let the editor place widgets the device cannot show. Same
    // span the runtime derives its grid from, so the two cannot diverge.
    const singleSize = singleWidgetSurfaceSize(surface, transposedTile);
    if (singleSize) {
      const span = sizeToSpan(singleSize);
      return { gridCols: span.cols, pageRows: span.rows };
    }
    // Row counts on gap-derived surfaces (below) must resolve against the
    // same ratio the live grid renders with, or the editor allows placements
    // the device can't actually fit (or clamps ones it could).
    const paddingRatio = panelWidgetPaddingRatio(normalizePanelWidgetPadding(theme.widgetPadding));
    const monitorCanvas = surface === 'monitor' ? (liveCanvas ?? device?.previewSize) : undefined;
    if (surface === 'monitor' && monitorCanvas) {
      return monitorGridCapacity(monitorCanvas, canvasDpr, layoutDpi ?? device?.previewDpi ?? DEFAULT_SURFACE_DPI.monitor, paddingRatio, shortSideSlots, exactGrid);
    }
    if (surface === 'monitor') return { gridCols: 8, pageRows: 6 };
    if (surface === 'y70') {
      // The runtime transposes the fixed Y70 grid in landscape (grid.ts
      // y70Landscape); conforming against the portrait grid there would fight
      // the kiosk's own repagination. Canvas facts arrive via the kiosk's
      // capability report; run them through the same capacity math the kiosk
      // does (density + sizing knob included) so the counts cannot diverge.
      // Without canvas facts assume portrait (the forced default).
      const y70Canvas = liveCanvas ?? device?.previewSize;
      if (y70Canvas) {
        const dpr = (liveCanvas ? liveDpr : device?.previewDpr) || 1;
        const capacity = panelGridCapacityForCanvas(
          Math.max(1, Math.round(y70Canvas.width * dpr)),
          Math.max(1, Math.round(y70Canvas.height * dpr)),
          {
            surface,
            dpi: liveDpi ?? device?.previewDpi ?? DEFAULT_SURFACE_DPI.y70,
            sizing: getPanelGridSizingSettings(),
            shortSideSlots,
            paddingRatio,
          },
        );
        return { gridCols: capacity.columns, pageRows: capacity.rows };
      }
      return { gridCols: PANEL_GRID_COLS, pageRows: PANEL_Y70_LONG_AXIS_CELLS };
    }
    // Phone-surface rows here are simulated presets only (real phones are
    // self-managed and never open this editor), so the preset's native canvas
    // + density derive the true runtime grid - shared CSS-space math with the
    // simulator iframe. Without preset facts, fall back to the fixed phone
    // grid.
    if (surface === 'phone' && device?.previewSize && device?.previewDpi) {
      return simulatedPanelEditorCapacity(
        surface,
        device.previewSize.width,
        device.previewSize.height,
        device.previewDpi,
        paddingRatio,
      );
    }
    return { gridCols: 4, pageRows: 16 };
  }, [surface, transposedTile, shortSideSlots, exactGrid, liveCanvas, liveDpr, canvasDpr, liveDpi, layoutDpi, device?.previewSize, device?.previewDpi, device?.previewDpr, theme.widgetPadding]);

  // True when editorCapacity reflects the device's real grid rather than a
  // fallback guess. Single-widget and y70 fixed grids ARE the runtime grid; monitor is
  // derived whenever canvas facts exist; phone-sim derives from preset facts
  // and its 4x16 fallback matches the runtime's fixed phone editor default.
  // Only the monitor 8x6 fallback (record with no canvas facts) is a guess -
  // geometry must never be conformed against it, or an edit repacks and
  // persists placements of widgets the user never touched at a capacity the
  // device may not have.
  const editorCapacityDerived = surface !== 'monitor' || !!(liveCanvas ?? device?.previewSize);

  // Conform editor state to the editor grid whenever the layout or the
  // capacity resolves (initial record load, reverse sync, a late-arriving
  // liveCanvas). Loop-safe: repaginateKeepingSizes returns the same reference
  // when nothing changes. Render-only until the next user edit persists -
  // opening the editor must not write to the device record.
  useEffect(() => {
    if (!editorCapacityDerived) return;
    const conformed = repaginateKeepingSizes(layout, editorCapacity);
    if (conformed !== layout) setLayout(conformed);
  }, [layout, editorCapacity, editorCapacityDerived]);

  // Reads the record back into page state. Called from the panel/device
  // broadcast, and from a local write's settle when a broadcast arrived while
  // that write was in flight.
  const refetchDeviceRecord = useCallback(() => {
    if (!editingDeviceId) return;
    // Ignore a result a newer local write overtook while it was in flight.
    const seq = writeSeqRef.current;
    return fetchPanelDevice(editingDeviceId).then(record => {
      if (!record) return;
      const canvas = recordCanvasOf(record);
      setLiveCanvas(canvas ? { width: canvas.width, height: canvas.height } : null);
      setLiveDpr(canvas?.dpr ?? null);
      setLiveDpi(record.capabilities?.dpi ?? null);
      // A physical rotation (Xeneon Edge auto-orient) rewrites the record's
      // orientation and broadcasts here. Without this the page keeps its
      // mount-time value, so the rotation picker and the landscape preview
      // dock never track a panel the user turns in their hands.
      const syncedOrientation = recordOrientation(record.capabilities);
      if (syncedOrientation) setOrientation(syncedOrientation);
      // secondaryMonitor/secondaryMonitorState can change from another client
      // or a hardware-settings reset, not just a write from this page, so both
      // must track every broadcast rather than only the initial load.
      setRecordSecondaryMonitor(record.secondaryMonitor ?? false);
      setRecordSecondaryMonitorState(record.secondaryMonitorState ?? null);
      setRecordSecondaryMonitorHolder(record.secondaryMonitorHolder ?? null);
      confirmedRotationRef.current = resolveRecordRotation(record);
      setRecordRotation(confirmedRotationRef.current);
      // A broadcast carries no maxFps (it is computed on the list), so only the cap follows it.
      setRecordFpsCap(record.fpsCap ?? null);
      setRecordRestricted(record.restrictedMode ?? false);
      // Only the LAYOUT can be stale here: a local layout write cannot age a
      // canvas or orientation fact, and those setters have no other source
      // after mount - discarding them strands a rotation until remount, and a
      // stale liveCanvas feeds editorCapacity, which the next edit conforms
      // and persists against.
      if (writeSeqRef.current !== seq) return;
      // Widget size is written with the layout, so it goes stale the same way.
      setRecordWidgetSize(recordWidgetSizeOf(record, glassSurface) ?? null);
      const synced = layoutSurfaceOf(record, record.capabilities?.touch ?? glassTouch);
      // A layout that is not the one this page last read or wrote came from the service, the panel or another window.
      if (record.layout && knownLayoutRef.current && layoutEditsDiffer(knownLayoutRef.current, record.layout)) resetHistoryRef.current();
      if (record.layout) setKnownLayout(record.layout);
      setLayout(normalizePanelLayout(record.layout ?? defaultLayoutForSurface(synced.surface, record.capabilities?.family ?? device?.family, synced.forcedGrid?.landscape), synced.surface, synced.touch, synced.forcedGrid, !!record.displayId, synced.transposedTile));
    }).catch(() => {});
  }, [editingDeviceId, glassSurface, glassTouch, layoutSurfaceOf, setKnownLayout, device?.family]);

  // Every broadcast-driven read goes through this. A write of ours in flight
  // must defer rather than apply, or the echo reverts a controlled field
  // mid-edit; the write's settle runs the deferred read.
  const syncRecordFromBroadcast = useCallback(() => {
    if (pendingWritesRef.current > 0) {
      missedBroadcastRef.current = true;
      return;
    }
    refetchDeviceRecord();
  }, [refetchDeviceRecord]);

  useAppsChangedSync(syncRecordFromBroadcast);
  useMarketplaceRegistryRefresh();

  // A write of ours in flight defers broadcast refetches, or the echo reverts a
  // controlled field mid-edit; the last write to settle runs the deferred read.
  // One toast per failure burst: a failing service makes every write fail.
  const lastWriteFailToastRef = useRef(0);
  const reportWriteFailed = useCallback(() => {
    const now = Date.now();
    if (now - lastWriteFailToastRef.current < WRITE_FAIL_TOAST_GAP_MS) return;
    lastWriteFailToastRef.current = now;
    pushToast({ title: t('devices.panels.saveFailedTitle'), body: t('devices.panels.saveFailedBody') });
  }, [pushToast, t]);

  const writeRecordPatch = useCallback((id: string, patch: PanelDevicePatch, actor: InputSource = saveActor()) => {
    pendingWritesRef.current += 1;
    writeSeqRef.current += 1;
    // A refused rep edit must not stay on screen, or the customer's next save would carry it: read the record back.
    const failed = () => {
      if (actor === 'rep') missedBroadcastRef.current = true;
      reportWriteFailed();
    };
    const write = patchPanelDevice(id, patch, actorHeaders(actor))
      .then(saved => {
        broadcastLayoutChanged();
        if (saved === null) failed();
        else if (saved.layout) setKnownLayout(saved.layout);
      })
      .catch(failed)
      .finally(() => {
        pendingWritesRef.current -= 1;
        if (pendingWritesRef.current === 0 && missedBroadcastRef.current) {
          missedBroadcastRef.current = false;
          return refetchDeviceRecord();
        }
      });
    if (actor === 'rep') holdRepSave(write);
    return write;
  }, [refetchDeviceRecord, reportWriteFailed, setKnownLayout]);

  const toggleRestricted = useCallback(() => {
    if (!editingDeviceId) return;
    const next = !recordRestricted;
    const revert = () => { setRecordRestricted(!next); reportWriteFailed(); };
    setRecordRestricted(next);
    pendingWritesRef.current += 1;
    writeSeqRef.current += 1;
    patchPanelDevice(editingDeviceId, { restrictedMode: next })
      .then(saved => { if (saved === null) revert(); })
      .catch(revert)
      .finally(() => {
        pendingWritesRef.current -= 1;
        if (pendingWritesRef.current === 0 && missedBroadcastRef.current) {
          missedBroadcastRef.current = false;
          refetchDeviceRecord();
        }
      });
  }, [editingDeviceId, recordRestricted, refetchDeviceRecord, reportWriteFailed]);

  const commitLayout = useCallback((next: PanelLayout, recordEdit: boolean) => {
    // Normalize is geometry-neutral (registry reconcile + size snap only), so
    // conform the geometry to the editor grid before persisting - the stored
    // bytes must be a fixed point of the capacity repair or the preview and
    // the persisted placement diverge. Skipped while the capacity is a
    // fallback guess: the bytes stay un-conformed and every render path
    // re-fits them at its own capacity.
    const normalized = editorCapacityDerived
      ? repaginateKeepingSizes(normalizePanelLayout(next, surface, registryTouch, forcedGrid, isMonitorPanel, transposedTile), editorCapacity)
      : normalizePanelLayout(next, surface, registryTouch, forcedGrid, isMonitorPanel, transposedTile);
    // Held pages ride along untouched; only the active page is pinned to the first.
    const stored = genericOnePage && normalized.pages[0] && normalized.activePageId !== normalized.pages[0].id
      ? { ...normalized, activePageId: normalized.pages[0].id }
      : normalized;
    if (recordEdit && layoutEditsDiffer(layoutRef.current, stored)) {
      recordEditRef.current?.({ layout: layoutRef.current }, configEditKey(layoutRef.current, stored) ?? undefined);
    }
    layoutRef.current = stored;
    setLayout(stored);
    // Per-device editing path. If no device for this surface is registered
    // yet (no panel of this kind has ever connected), allocate one on first
    // edit so the user's changes persist.
    const actor = saveActor();
    const persist = (id: string) => writeRecordPatch(id, { layout: stored }, actor);
    if (editingDeviceId) {
      void persist(editingDeviceId);
      return;
    }
    allocatingRef.current = true;
    const allocated = simulatorId
      ? ensureSimulatedPanelRecord(simulatorId).then(id => (id ? { id } : null))
      : allocatePanelDevice({ surface: glassSurface }, `${glassSurface} panel`);
    void allocated.then(record => {
      if (record?.id) {
        setEditingDeviceId(record.id);
        return persist(record.id);
      }
    }).finally(() => { allocatingRef.current = false; });
  }, [editingDeviceId, simulatorId, surface, glassSurface, registryTouch, forcedGrid, transposedTile, isMonitorPanel, editorCapacity, editorCapacityDerived, genericOnePage, writeRecordPatch]);

  // Every user edit goes through updateLayout; an undo or redo commits without recording.
  const updateLayout = useCallback((next: PanelLayout) => commitLayout(next, true), [commitLayout]);
  // Placement edits run on the tiles as the grid draws them; updateGridLayout puts the stored sizes back.
  const gridLayout = useMemo(() => shrinkToGrid(layout, editorCapacity), [layout, editorCapacity]);
  const updateGridLayout = useCallback(
    (next: PanelLayout) => updateLayout(keepStoredSizes(next, layout, editorCapacity)),
    [updateLayout, layout, editorCapacity],
  );
  const panelHistoryStore = useMemo(() => keyedHistoryStore(panelEditHistory, device.id), [device.id]);
  const editHistory = useEditHistory<PanelEditSnapshot>({
    store: panelHistoryStore,
    enabled: loaded && !!editingDeviceId,
    counterpart: entry => ({
      ...(entry.layout ? { layout: layoutRef.current } : {}),
      ...(entry.theme ? { theme: { state: getSettledTheme(), keys: entry.theme.keys } } : {}),
      ...(entry.template ? { template: { ...entry.template, state: getTemplateState(entry.template.effect, entry.template.index) ?? entry.template.state } } : {}),
    }),
    apply: entry => {
      if (entry.layout && layoutEditsDiffer(layoutRef.current, entry.layout)) commitLayout(entry.layout, false);
      if (entry.theme && themeEditsDiffer(getSettledTheme(), entry.theme.state)) restoreTheme(entry.theme.state, entry.theme.keys);
      if (entry.template) restoreTemplate(entry.template);
    },
  });
  resetHistoryRef.current = editHistory.reset;
  recordEditRef.current = editHistory.record;

  // Reverse sync: when the physical panel (or another editor) saves a layout,
  // the service broadcasts panel/device with the changed id. Refetch this
  // device's record so the preview tracks on-device edits, not just edits made
  // here. PanelEmbedFrame's structural echo-guard makes the refetch from our
  // own writes a no-op. Mirrors usePanelLayout's panel/device subscription.
  useTopicCallback('panel/device', true, (raw) => {
    const frame = raw as { deviceId?: string } | null;
    // No record bound yet: the frame may be the panel's first page load
    // creating one. Bind it so the record-bound controls arm, and complete a
    // pending reboot the panel has come back from. Only the id is taken: the
    // full settings load would re-apply a server snapshot over an edit whose
    // PATCH has not been issued yet. Our own allocate binds on its response.
    if (!editingDeviceId) {
      if (allocatingRef.current) return;
      void fetchPanelDevices().then(list => {
        const match = matchPanelRecord(list?.devices, boundRecordId(), glassSurface, isSimulated);
        if (!match) return;
        setEditingDeviceId(match.id);
        // A capability, not a user edit: a family-less page offers the plain-monitor Widget size.
        setMatchedFamily(match.capabilities?.family);
        const since = rebootRequestedAtRef.current;
        if (since !== null && (match.lastSeenAt ?? 0) > since) {
          rebootRequestedAtRef.current = null;
          setRebootingPanel(false);
        }
      }).catch(() => {});
      return;
    }
    if (frame?.deviceId !== editingDeviceId) return;
    // The frame carries no payload and fires for this client's own writes too,
    // so its arrival cannot end a reboot on its own. lastSeenAt advancing past
    // the request is what proves the panel came back; checked ahead of the
    // pending-write guard because it reads the record without applying it.
    if (rebootRequestedAtRef.current !== null) {
      void fetchPanelDevice(editingDeviceId).then(record => {
        const since = rebootRequestedAtRef.current;
        if (since === null || !record) return;
        if ((record.lastSeenAt ?? 0) > since) {
          rebootRequestedAtRef.current = null;
          setRebootingPanel(false);
        }
      }).catch(() => {});
    }
    syncRecordFromBroadcast();
  });

  const singleWidget = isSingleWidgetSurface(surface);
  // The page ids the arrows step through: the pages, then the blank page while
  // the last page has content. Adding a widget on the blank page creates it.
  const lastLayoutPage = layout.pages[layout.pages.length - 1];
  const blankPageAvailable = !singleWidget
    && pagesAllowed
    && !genericOnePage
    && layout.pages.length < MAX_PANEL_PAGES
    && (lastLayoutPage?.widgets.length ?? 0) > 0;
  const pageSlots = useMemo(
    () => (genericOnePage
      ? layout.pages.slice(0, 1).map(p => p.id)
      : [...layout.pages.map(p => p.id), ...(blankPageAvailable ? [BLANK_PAGE_ID] : [])]),
    [layout.pages, blankPageAvailable, genericOnePage],
  );
  // A stored blank page with none available reads as the last page, as on the panel.
  const currentSlot = Math.max(0, layout.activePageId === BLANK_PAGE_ID
    ? pageSlots.length - 1
    : pageSlots.indexOf(layout.activePageId ?? ''));
  const showingBlankPage = pageSlots[currentSlot] === BLANK_PAGE_ID;
  const currentSingleWidget: PanelWidget | undefined = singleWidget
    ? layout.pages[0]?.widgets[0]
    : undefined;
  const widgetPlaylist = singleWidget ? widgetPlaylistOf(layout) : null;
  const playlistMode = widgetPlaylist?.enabled === true;
  const remotePanel = isRemotePanel(device?.connectionKind);
  // This page edits the panel from the PC, so only the glass decides (a Q-series cooler runs its own page).
  const servedOffHost = panelServedOffHost(glassSurface, false);
  // What the preview's rotation shows, reported by the simulator iframe.
  const [previewPlaylist, setPreviewPlaylist] = useState<{ type: string | null; at: number }>({ type: null, at: 0 });
  const handlePlaylistShown = useCallback((type: string | null) => setPreviewPlaylist({ type, at: Date.now() }), []);
  const playingTypes = useMemo(
    () => (playlistMode ? playingPlaylistTypes(layout, surface, registryTouch, transposedTile, servedOffHost) ?? [] : []),
    [registryTouch, layout, playlistMode, surface, transposedTile, servedOffHost],
  );
  const stepPlaylist = useCallback((delta: 1 | -1) => {
    // A jump the preview has not reported yet is the newer position.
    const cursor = widgetPlaylistOf(layout).cursor;
    const from = cursor && cursor.at > previewPlaylist.at ? cursor.type : previewPlaylist.type;
    const type = stepPlaylistType(playingTypes, from, delta);
    if (type) updateLayout(updateWidgetPlaylist(layout, { cursor: { type, at: Date.now() } }));
  }, [layout, playingTypes, previewPlaylist, updateLayout]);
  const showPlaylistArrows = playlistMode && !configuringWidget && playingTypes.length > 1;

  // A playlist entry is edited as the shown widget: swapping to it restores
  // its remembered config, so the settings pane edits the entry in place.
  const editSingleWidgetType = useCallback((type: string) => {
    const current = layout.pages[0]?.widgets[0];
    if (current?.type === type) {
      setConfiguringWidgetId(current.id);
      return;
    }
    const size = singleWidgetSurfaceSize(surface, transposedTile);
    if (!size) return;
    const next: PanelWidget = { id: createUuid(), type, size, col: 0, row: 0 };
    updateLayout(swapSingleWidget(layout, next));
    setConfiguringWidgetId(next.id);
  }, [layout, surface, transposedTile, updateLayout]);

  // Returns the id of the widget that landed so the catalog can offer
  // "click to edit" on the card that was just clicked.
  const handleAddWidget = useCallback((type: string, size: PanelWidgetSize): string | undefined => {
    if (singleWidget) {
      // Single-widget surface (q-series): one widget at a time, fixed 2x4.
      // Clicking the catalog tile already on the device is a no-op.
      const current = layout.pages[0]?.widgets[0];
      // Already the widget on the device: nothing lands, so report no add (the
      // catalog would otherwise confirm a widget it never placed).
      if (current && current.type === type) return undefined;
      // swapSingleWidget preserves each type's config on the layout, so
      // switching widgets restores prior settings (persisted like multi-widget
      // panels' configs, not reset on every swap).
      const next: PanelWidget = { id: createUuid(), type, size, col: 0, row: 0 };
      updateLayout(swapSingleWidget(layout, next));
      return next.id;
    }
    const next: PanelWidget = {
      id: createUuid(),
      type,
      size,
      col: 0,
      row: 0,
    };
    const blankPage = showingBlankPage ? { id: createUuid(), widgets: [] } : null;
    const base = blankPage ? { ...gridLayout, pages: [...gridLayout.pages, blankPage] } : gridLayout;
    // Prefer the page the preview is showing; appendWidget falls back to
    // the first page with room.
    // A one-page display places on page one only; held pages are re-attached untouched.
    const appendedView = appendWidget(genericOnePage ? firstPageView(base) : base, next, editorCapacity, {
      singlePage: !pagesAllowed,
      preferredPageId: blankPage?.id ?? pageSlots[currentSlot],
    });
    const appended = genericOnePage ? withHeldPages(appendedView, heldPages(layout)) : appendedView;
    // Jump the preview to the page the widget landed on - appendWidget spills
    // to a later page when the active one is full, so the new tile would
    // otherwise appear off-screen.
    const landingPage = appended.pages.find(p => p.widgets.some(w => w.id === next.id));
    const placed = landingPage ? { ...appended, activePageId: landingPage.id } : appended;
    updateGridLayout(blankPage ? pruneEmptyPages(placed) : placed);
    // appendWidget refuses a full grid; only report an id the layout kept.
    return landingPage ? next.id : undefined;
  }, [currentSlot, editorCapacity, genericOnePage, gridLayout, layout, pagesAllowed, pageSlots, showingBlankPage, singleWidget, updateGridLayout, updateLayout]);

  const handleRemoveWidget = useCallback((widgetId: string) => {
    updateLayout(removeWidgetById(layout, widgetId, editorCapacity));
    // The derived lookup already closes the pane, but a swallowed PATCH
    // failure could let a later refetch re-supply the widget and reopen it.
    setConfiguringWidgetId(prev => prev === widgetId ? null : prev);
  }, [editorCapacity, layout, updateLayout]);

  // The preview's "Edit background" menu, opened at the click point.
  const [backgroundMenu, setBackgroundMenu] = useState<{ x: number; y: number } | null>(null);
  const quickImportRef = useRef<BackgroundQuickImportHandle | null>(null);
  const [backgroundCovered, setBackgroundCovered] = useState(false);
  const mediaNotice = useMediaChangeNotice(backgroundCovered && singleWidget);
  const previewNoticeVisible = mediaNotice.visible;
  useEffect(() => (editingDeviceId ? onBackgroundMediaCommitted(editingDeviceId, mediaNotice.notify) : undefined), [editingDeviceId, mediaNotice.notify]);
  const previewPaneRef = useRef<HTMLDivElement | null>(null);
  const previewNoticeRef = useRef<HTMLDivElement | null>(null);
  const [noticeBelow, setNoticeBelow] = useState(true);
  // The notice is out of flow so the preview keeps its size; it sits in the slack under the pane when that fits, else over the pane bottom.
  useLayoutEffect(() => {
    const pane = previewPaneRef.current;
    const notice = previewNoticeRef.current;
    const host = pane?.parentElement;
    if (!previewNoticeVisible || !pane || !notice || !host) return;
    const measure = () => setNoticeBelow(host.getBoundingClientRect().bottom - pane.getBoundingClientRect().bottom >= notice.offsetHeight);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    observer.observe(notice);
    return () => observer.disconnect();
  }, [previewNoticeVisible]);
  // The menu's own outside-click listener never sees a click inside the preview iframe: focus leaving the window and the iframe's click messages close it instead.
  const backgroundMenuOpen = backgroundMenu !== null;
  useEffect(() => {
    if (!backgroundMenuOpen) return;
    const close = () => setBackgroundMenu(null);
    const onMessage = (event: MessageEvent) => {
      const type = (event.data as { type?: unknown } | null)?.type;
      if (type === 'simulator/widget-clicked' || type === 'simulator/background-clicked') close();
    };
    window.addEventListener('blur', close);
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('blur', close);
      window.removeEventListener('message', onMessage);
    };
  }, [backgroundMenuOpen]);
  const openBackgroundOptions = useCallback(() => {
    setConfiguringWidgetId(null);
    setTab('background');
  }, []);

  const handleConfigureWidget = useCallback((widget: PanelWidget) => {
    // The preview shows a render-only stand-in for a playlist entry that is
    // not the stored widget.
    if (singleWidget && widget.id !== currentSingleWidget?.id) {
      editSingleWidgetType(widget.type);
      return;
    }
    setConfiguringWidgetId(widget.id);
  }, [currentSingleWidget?.id, editSingleWidgetType, singleWidget]);

  const handleUpdateWidgetConfig = useCallback((widgetId: string, config: Record<string, PanelConfigValue>) => {
    updateLayout(patchWidgetById(layout, widgetId, w => ({ ...w, config }), editorCapacity));
  }, [editorCapacity, layout, updateLayout]);

  const handleImmersiveOnLoad = useCallback((widgetId: string, on: boolean) => {
    updateLayout(setImmersiveOnLoadWidgetId(layout, on ? widgetId : null));
  }, [layout, updateLayout]);

  const panelDockAvailable = surfaceAllowsDock(surface, deviceTouch, isMonitorPanel, genericDisplay)
    && !singleWidget
    && pagesAllowed;

  const applyDock = useCallback((widgetId: string, result: DockResult) => {
    if (!result.ok) {
      setFlashSignal(prev => ({ widgetId, nonce: (prev?.nonce ?? 0) + 1 }));
      pushToast({ title: t('panel.dock.conflictTitle'), body: dockRefusalText(result.refusal, t) });
      return;
    }
    if (result.layout !== gridLayout) updateGridLayout(result.layout);
  }, [gridLayout, pushToast, t, updateGridLayout]);

  const handleToggleWidgetDock = useCallback((widgetId: string) => {
    if (isWidgetDocked(layout, widgetId)) {
      const targetPageId = pageSlots[currentSlot] ?? layout.activePageId ?? layout.pages[0]?.id ?? '';
      updateGridLayout(undockWidget(gridLayout, targetPageId));
      return;
    }
    applyDock(widgetId, dockWidget(gridLayout, widgetId, editorCapacity));
  }, [applyDock, currentSlot, editorCapacity, gridLayout, layout, pageSlots, updateGridLayout]);

  const handleDockEdgeChange = useCallback((widgetId: string, edge: DockEdge) => {
    applyDock(widgetId, moveDockToEdge(gridLayout, edge, editorCapacity));
  }, [applyDock, editorCapacity, gridLayout]);

  const handleResizeWidget = useCallback((widgetId: string, size: PanelWidgetSize) => {
    // Cascade siblings across pages (creating pages up to MAX_PANEL_PAGES), the
    // same engine op the on-device runtime uses. An in-place grow on a full
    // page over-fills it, and over-capacity pages render clamped with widgets
    // stacked - so a grow MUST paginate, never overflow a page in place.
    // null = the size can't fit anywhere; reject it.
    const next = tryResizeWidget(gridLayout, widgetId, size, editorCapacity, pagesAllowed ? MAX_PANEL_PAGES : 1);
    if (!next) {
      // Doesn't fit even after cascading across pages: flash the tile in the
      // preview rather than swallow the click silently.
      setFlashSignal(prev => ({ widgetId, nonce: (prev?.nonce ?? 0) + 1 }));
      return;
    }
    if (next === gridLayout) return;
    updateGridLayout(next);
  }, [editorCapacity, gridLayout, pagesAllowed, updateGridLayout]);

  // A single-page panel has no page to spill onto: the catalog dims what will not fit.
  const canAddSize = useMemo(() => {
    if (singleWidget || (pagesAllowed && !gridLayout.docked)) return undefined;
    const view = genericOnePage ? firstPageView(gridLayout) : gridLayout;
    return (size: PanelWidgetSize) => canAppendWidget(view, size, editorCapacity, {
      singlePage: !pagesAllowed,
      preferredPageId: pageSlots[currentSlot],
    });
  }, [currentSlot, editorCapacity, genericOnePage, gridLayout, pageSlots, pagesAllowed, singleWidget]);

  // Widget size swaps the layout surface, so the stored layout is refitted in the
  // same write; widgets the new size cannot show are named before they go.
  const planWidgetSize = useCallback((mode: PanelWidgetSizeMode) => {
    if (!widgetSizeOptions) return { layout, removed: [] as PanelWidget[] };
    const target = widgetSizeOptions.layoutSurface[mode] ?? glassSurface;
    const targetTouch = isMonitorPanel ? true : target === glassSurface ? glassTouch : surfaceSupportsTouch(glassSurface, glassTouch);
    const targetSlots = widgetSizeShortSideSlots(widgetSizeOptions, mode, densitySlots);
    const targetExactGrid = widgetSizeExactGrid(widgetSizeOptions, mode);
    const normalized = normalizePanelLayout(layout, target, targetTouch, forcedGridOf(targetSlots, isLandscapeCanvas(liveCanvas ?? device?.previewSize), targetExactGrid), isMonitorPanel, tileTransposed(target, recordRotation, liveCanvas ?? device?.previewSize));
    const kept = new Set(allLayoutWidgets(normalized).map(w => w.id));
    const removed = allLayoutWidgets(layout).filter(w => !kept.has(w.id));
    // A size can leave widgets without room, forced grid or not (Large returns to the fixed grid):
    // they move to new pages where the panel can swipe, else they go.
    const canvas = liveCanvas ?? device?.previewSize;
    if (!canvas) return { layout: normalized, removed };
    const paddingRatio = panelWidgetPaddingRatio(normalizePanelWidgetPadding(theme.widgetPadding));
    const dpi = target === 'y70' ? liveDpi ?? device?.previewDpi ?? DEFAULT_SURFACE_DPI.y70 : layoutDpi ?? device?.previewDpi ?? DEFAULT_SURFACE_DPI.monitor;
    const capacity = widgetSizeCapacity(target, canvas, canvasDpr, dpi, paddingRatio, targetSlots, targetExactGrid);
    if (!capacity) return { layout: normalized, removed };
    const fitMode = surfaceAllowsPages(target, targetTouch, isMonitorPanel, genericDisplay) && !genericSinglePage(genericDisplay, glassSurface, glassTouch) ? 'pages' : 'single';
    const fit = fitLayoutForWidgetSize(shrinkToGrid(normalized, capacity), capacity, fitMode, MAX_PANEL_PAGES);
    return { layout: keepStoredSizes(fit.layout, normalized, capacity), removed: [...removed, ...fit.dropped] };
  }, [canvasDpr, densitySlots, device?.previewDpi, device?.previewSize, glassSurface, glassTouch, genericDisplay, isMonitorPanel, layout, layoutDpi, liveCanvas, liveDpi, recordRotation, theme.widgetPadding, widgetSizeOptions]);
  const widgetsRemovedBy = useCallback((mode: PanelWidgetSizeMode) => planWidgetSize(mode).removed, [planWidgetSize]);
  const applyWidgetSize = useCallback((mode: PanelWidgetSizeMode) => {
    setPendingWidgetSize(null);
    if (!editingDeviceId) return;
    const next = planWidgetSize(mode).layout;
    setRecordWidgetSize(mode);
    setConfiguringWidgetId(null);
    layoutRef.current = next;
    setLayout(next);
    // A new grid makes every earlier layout a different shape, so it is a fresh start.
    editHistory.reset();
    void writeRecordPatch(editingDeviceId, { widgetSize: mode, layout: next });
  }, [editHistory, editingDeviceId, planWidgetSize, writeRecordPatch]);
  const requestWidgetSize = useCallback((key: string) => {
    const mode = PANEL_WIDGET_SIZE_MODES.find(m => m === key);
    if (!mode || mode === widgetSizeMode) return;
    if (widgetsRemovedBy(mode).length > 0) setPendingWidgetSize(mode);
    else applyWidgetSize(mode);
  }, [applyWidgetSize, widgetSizeMode, widgetsRemovedBy]);
  const pendingWidgetSizeRemovals = useMemo(
    () => (pendingWidgetSize ? widgetsRemovedBy(pendingWidgetSize) : []),
    [pendingWidgetSize, widgetsRemovedBy],
  );

  // Page navigation. The active page rides in layout.activePageId; writing it
  // moves the preview iframe (via set-layout) and the on-device panel (via the
  // panel/device refetch), keeping both in step. PanelContent maps the id back
  // to a page index on each surface.
  const goToPage = useCallback((delta: number) => {
    const next = Math.min(pageSlots.length - 1, Math.max(0, currentSlot + delta));
    if (next === currentSlot) return;
    updateLayout({ ...layout, activePageId: pageSlots[next] });
  }, [currentSlot, layout, pageSlots, updateLayout]);

  const handleGoToPageId = useCallback((pageId: string) => {
    if (!layout.pages.some(p => p.id === pageId)) return;
    if (layout.activePageId === pageId) return;
    updateLayout({ ...layout, activePageId: pageId });
  }, [layout, updateLayout]);

  const handleStepPage = useCallback((delta: 1 | -1) => {
    const maxRealIdx = Math.max(0, layout.pages.length - 1);
    const curIdx = layout.activePageId === BLANK_PAGE_ID
      ? layout.pages.length
      : layout.pages.findIndex(p => p.id === layout.activePageId);
    const baseIdx = curIdx >= 0 ? curIdx : 0;
    const nextIdx = baseIdx > maxRealIdx
      ? maxRealIdx
      : Math.max(0, Math.min(maxRealIdx, baseIdx + delta));
    const nextId = layout.pages[nextIdx]?.id;
    if (nextId && nextId !== layout.activePageId) {
      updateLayout({ ...layout, activePageId: nextId });
    }
  }, [layout, updateLayout]);

  const handleSetPageIcon = useCallback((pageId: string, icon: PanelLayout['pages'][number]['icon']) => {
    const next = setPageIconOp(layout, pageId, icon);
    if (next !== layout) updateLayout(next);
  }, [layout, updateLayout]);

  const handleReorderPages = useCallback((fromIndex: number, toIndex: number) => {
    const next = reorderPagesOp(layout, fromIndex, toIndex);
    if (next !== layout) updateLayout(next);
  }, [layout, updateLayout]);

  const panelPagesValue = useMemo<PanelPagesContextValue>(() => ({
    deviceId: editingDeviceId,
    pages: layout.pages,
    activePageId: pageSlots[currentSlot] ?? layout.pages[0]?.id ?? '',
    goToPageId: handleGoToPageId,
    stepPage: handleStepPage,
    setPageIcon: handleSetPageIcon,
    reorderPages: handleReorderPages,
  }), [editingDeviceId, layout.pages, pageSlots, currentSlot, handleGoToPageId, handleStepPage, handleSetPageIcon, handleReorderPages]);

  // Captures the preview iframe at the device's physical resolution, so the
  // saved image matches the glass pixel-for-pixel in the current orientation.
  const takeScreenshot = useCallback(async () => {
    const frame = embedFrameRef.current;
    if (!frame) {
      pushToast({ title: t('devices.panels.screenshotError') });
      return;
    }
    setScreenshotBusy(true);
    try {
      const native = resolvePanelNativeCanvas({
        surface: glassSurface,
        liveCanvas,
        liveDpr,
        previewSize: device?.previewSize,
        previewDpr: device?.previewDpr,
      });
      const blob = await frame.capture({ width: native.nativeWidth, height: native.nativeHeight });
      const now = new Date();
      const pad = (v: number) => String(v).padStart(2, '0');
      const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
      const name = `${sanitizeFileName(device?.name ?? t('devices.y70.title'))}-${stamp}.png`;
      await saveBlobToFile(blob, name, [
        { description: t('devices.panels.screenshotPngType'), accept: { 'image/png': ['.png'] } },
      ]);
    } catch (err) {
      console.error('[panel-screenshot] capture failed', err);
      pushToast({ title: t('devices.panels.screenshotError') });
    } finally {
      setScreenshotBusy(false);
    }
  }, [glassSurface, liveCanvas, liveDpr, device?.previewSize, device?.previewDpr, device?.name, pushToast, t]);

  // Personalization reset: the service clears the record's layout / theme /
  // widget state and deletes its uploaded media; the panel/device broadcast
  // refetches the layout and theme everywhere (the media library list
  // refetches on its next mount).
  const resetPersonalization = useCallback(async () => {
    if (!editingDeviceId) return;
    setResetPersonalizationConfirmOpen(false);
    setResettingPersonalization(true);
    try {
      await resetPanelDevice(editingDeviceId);
      editHistory.reset();
      broadcastLayoutChanged();
      pushToast({ title: t('devices.panels.resetPersonalization.done') });
    } catch {
      pushToast({ title: t('devices.panels.resetPersonalization.error') });
    } finally {
      setResettingPersonalization(false);
    }
  }, [editHistory, editingDeviceId, pushToast, t]);

  // Hardware-settings reset: the service restores the Settings-tab defaults
  // and applies them to the hardware (brightness/orientation/screen, Xeneon
  // DDC picture values, monitor behavior). The broadcast lets the kiosk pick
  // up the change; THIS page re-reads via the nonce, and the busy flag stays
  // up until those re-reads land (the settings effects clear it) so no
  // control takes input on pre-reset values.
  const resetHardware = useCallback(async () => {
    if (!editingDeviceId) return;
    setResetHardwareConfirmOpen(false);
    setResettingHardware(true);
    try {
      await resetPanelDeviceHardware(editingDeviceId);
      broadcastLayoutChanged();
      setSettingsRefreshNonce(n => n + 1);
      pushToast({ title: t('devices.panels.resetHardware.done') });
    } catch {
      pushToast({ title: t('devices.panels.resetHardware.error') });
      setResettingHardware(false);
    }
  }, [editingDeviceId, pushToast, t]);

  // Both actions return once QUEUED, so the busy flag is cleared by the signal
  // that the work finished, not by this call: the panel/device topic firing
  // again for a reboot (the panel re-contacted the service), and the shared
  // flash status leaving its active phases for a factory reset. A null result
  // is a rejected request (no panel, or an install holds the transport).
  const rebootPanel = useCallback(async () => {
    setRebootPanelConfirmOpen(false);
    rebootRequestedAtRef.current = Date.now();
    setRebootingPanel(true);
    const ok = await rebootQSeriesPanel();
    pushToast({
      title: ok ? t('devices.q60.rebootPanel.started') : t('devices.q60.rebootPanel.error'),
    });
    if (!ok) { rebootRequestedAtRef.current = null; setRebootingPanel(false); }
  }, [pushToast, t]);

  // A panel whose USB gadget wedges never re-registers (recovery is a physical
  // replug), so the completion signal above can never arrive. Release the
  // control after a bound well past the ~2 min cold qshell bootstrap rather
  // than leaving the row dead until the page remounts.
  useEffect(() => {
    if (!rebootingPanel) return;
    const timer = window.setTimeout(() => {
      rebootRequestedAtRef.current = null;
      setRebootingPanel(false);
      pushToast({ title: t('devices.q60.rebootPanel.timeout') });
    }, REBOOT_COMPLETION_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [rebootingPanel, pushToast, t]);

  const { status: flashStatus } = useFlashStatus(factoryResettingPanel);
  useEffect(() => {
    if (!factoryResettingPanel || !flashStatus) return;
    if (flashStatus.phase === 'done' || flashStatus.phase === 'failed') {
      setFactoryResettingPanel(false);
      pushToast({
        title: flashStatus.success
          ? t('devices.q60.factoryResetPanel.done')
          : t('devices.q60.factoryResetPanel.error'),
      });
    }
  }, [factoryResettingPanel, flashStatus, pushToast, t]);

  const factoryResetPanel = useCallback(async () => {
    if (!editingDeviceId) return;
    setFactoryResetConfirmOpen(false);
    setFactoryResettingPanel(true);
    const ok = await factoryResetPanelDevice(editingDeviceId);
    // The service already wiped the record; re-read so this page stops showing
    // the pre-reset layout and hardware values.
    if (ok) { broadcastLayoutChanged(); setSettingsRefreshNonce(n => n + 1); }
    pushToast({
      title: ok ? t('devices.q60.factoryResetPanel.started') : t('devices.q60.factoryResetPanel.error'),
    });
    if (!ok) setFactoryResettingPanel(false);
  }, [editingDeviceId, pushToast, t]);

  const tabs: { key: Tab; label: string; icon: ReactNode }[] = [
    { key: 'widgets', label: t('devices.y70.tab.widgets'), icon: <LayoutDashboard size={14} /> },
    { key: 'theme', label: t('devices.y70.tab.theme'), icon: <Palette size={14} /> },
    { key: 'background', label: t('devices.y70.theme.background'), icon: <Wallpaper size={14} /> },
    ...(settingsAvailable
      ? [{ key: 'settings' as const, label: t('devices.y70.tab.settings'), icon: <Settings size={14} /> }]
      : []),
  ];

  // Page title appends the localized "(Simulated)" suffix when the
  // device is a simulator. usePanelDevices keeps device.name bare
  // (so the sidebar entry stays compact: "Q60" / "Y70"), and the
  // suffix is applied here uniformly for every simulated panel.
  const baseTitle = device?.name ?? t('devices.y70.title');
  const pageTitle = isSimulated ? `${baseTitle}${t('devices.panels.simulatedSuffix')}` : baseTitle;

  const showPageArrows = !singleWidget && pageSlots.length > 1;

  // Decide only after both the layout and the firmware status load, so the gate
  // resolves once instead of flashing block-then-content.
  // The firmware route emits the qseries-app item whenever the panel is
  // reachable over adb; currentVersion === '' means reachable with qshell not
  // installed (the install gate case). No item at all means the panel's USB
  // is not attached - that is a disconnected panel, not a missing app.
  const panelAppItem = firmwareItems.find(item => item.deviceType === 'qseries-app');
  const panelReachable = !!panelAppItem;
  const panelAppInstalled = !!panelAppItem && panelAppItem.currentVersion !== '';
  const fwGateReady = loaded && (!isQSeries || firmwareLoaded);
  // Both operations take the panel off adb, and the factory reset spends a
  // window with it back but qshell absent. Without this the page swaps the tab
  // for the disconnected state or an "install the panel app" CTA mid-operation,
  // hiding the progress and inviting a flash the flash gate would reject.
  const panelOperationInFlight = rebootingPanel || factoryResettingPanel;
  const showFwGate = isQSeries && !isSimulated && fwGateReady && panelReachable && !panelAppInstalled && !panelOperationInFlight;
  const showDisconnected = isQSeries && !isSimulated && fwGateReady && !panelReachable && !panelOperationInFlight;

  // Distinguishes why a Q-series panel isn't reachable: unplugged, USB
  // enumerated but adb wedged, or Windows holding a deferred USB reset that
  // only a host restart clears. Null (endpoint failed, or not yet fetched)
  // reads the same as usbPresent=false - the unplugged copy.
  const [qseriesLinkState, setQseriesLinkState] = useState<QSeriesLinkState | null>(null);
  const [repairingQseriesLink, setRepairingQseriesLink] = useState(false);
  const qseriesLinkMountedRef = useRef(true);
  useEffect(() => () => { qseriesLinkMountedRef.current = false; }, []);
  // The background poll and a repair poll loop both call getQSeriesLinkState;
  // only the response to the most recently issued call is applied, so a slow
  // background tick can never overwrite a fresher repair result out of order.
  const qseriesLinkRequestIdRef = useRef(0);
  // Bumped on every repair click. A loop compares its own token each tick and
  // stops touching state once superseded, so a panel-state flap that resets
  // repairingQseriesLink and lets the user re-click can't leave two loops
  // fighting over the same spinner.
  const qseriesLinkRepairTokenRef = useRef(0);

  useEffect(() => {
    if (!showDisconnected) {
      setQseriesLinkState(null);
      setRepairingQseriesLink(false);
      qseriesLinkRepairTokenRef.current += 1;
      return;
    }
    let cancelled = false;
    const refresh = async () => {
      const requestId = ++qseriesLinkRequestIdRef.current;
      const state = await getQSeriesLinkState();
      if (cancelled || requestId !== qseriesLinkRequestIdRef.current) return;
      setQseriesLinkState(state);
    };
    void refresh();
    const intervalId = window.setInterval(() => { void refresh(); }, QSERIES_LINK_POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [showDisconnected]);

  // Fire-and-forget repair: the response carries no outcome, so poll the link
  // state until adb comes back or the bound expires, driving the button's
  // spinner off either result.
  const repairQseriesLinkNow = useCallback(async () => {
    const myToken = ++qseriesLinkRepairTokenRef.current;
    setRepairingQseriesLink(true);
    await repairQSeriesLink();
    const deadline = Date.now() + QSERIES_LINK_REPAIR_POLL_TIMEOUT_MS;
    const poll = async () => {
      const requestId = ++qseriesLinkRequestIdRef.current;
      const state = await getQSeriesLinkState();
      if (!qseriesLinkMountedRef.current || myToken !== qseriesLinkRepairTokenRef.current) return;
      if (requestId === qseriesLinkRequestIdRef.current) setQseriesLinkState(state);
      if (state?.adbOnline || Date.now() >= deadline) {
        setRepairingQseriesLink(false);
        return;
      }
      window.setTimeout(() => { void poll(); }, QSERIES_LINK_REPAIR_POLL_INTERVAL_MS);
    };
    void poll();
  }, []);

  const showQseriesUnresponsive = showDisconnected
    && !!qseriesLinkState?.usbPresent && !qseriesLinkState.adbOnline && !qseriesLinkState.hostRebootPending;
  const qseriesUnauthorized = showQseriesUnresponsive && !!qseriesLinkState?.adbUnauthorized;
  const showQseriesNeedsHostReboot = showDisconnected
    && !!qseriesLinkState?.usbPresent && !qseriesLinkState.adbOnline && qseriesLinkState.hostRebootPending;

  const showPreviewTroubleshoot = device?.runtimeSurface === 'q60';
  const qseriesTroubleshootLink = (label: string) => (
    <TroubleshootLink label={label} href={troubleshootingUrl('q-series-panels', language)} />
  );

  return (
    <section className={styles.page}>
      <ViewHeader
        title={pageTitle}
        tabs={showFwGate || showDisconnected ? undefined : tabs}
        activeTab={activeTab}
        onTabChange={(k) => { setConfiguringWidgetId(null); setTab(k as Tab); }}
        // Only where there is a panel to capture: the firmware-gate and
        // disconnected states render no embed frame, so the button could do
        // nothing but report an error.
        tabActions={showFwGate || showDisconnected ? undefined : (
          <>
            {editingDeviceId && (
              <PanelPresetToolbar
                key={editingDeviceId}
                deviceId={editingDeviceId}
                history={{
                  canUndo: editHistory.canUndo,
                  canRedo: editHistory.canRedo,
                  onUndo: editHistory.undo,
                  onRedo: editHistory.redo,
                  onReplaced: editHistory.reset,
                }}
              />
            )}
            <Button
              size="sm"
              tone="ghost"
              className={styles.headerAction}
              icon={<Camera size={14} />}
              title={t('devices.panels.screenshot')}
              aria-label={t('devices.panels.screenshot')}
              loading={screenshotBusy}
              onClick={() => { void takeScreenshot(); }}
            />
          </>
        )}
      />
      <div className={`${styles.pageBody} pageBody`}>
      {!fwGateReady ? (
        <div style={{ color: 'var(--text-dim)', padding: 20 }}>{t('devices.loading')}</div>
      ) : showQseriesUnresponsive ? (
        <EmptyState
          icon={<Unplug size={48} />}
          title={t(qseriesUnauthorized ? 'devices.qseries.unauthorized.title' : 'devices.qseries.unresponsive.title')}
          hint={t(qseriesUnauthorized ? 'devices.qseries.unauthorized.hint' : 'devices.qseries.unresponsive.hint')}
          action={
            <div className={styles.emptyActions}>
              <Button type="button" tone="accent" loading={repairingQseriesLink} onClick={() => { void repairQseriesLinkNow(); }}>
                {t('devices.qseries.unresponsive.cta')}
              </Button>
              {qseriesTroubleshootLink(t('devices.qseries.troubleshoot.connection'))}
            </div>
          }
        />
      ) : showQseriesNeedsHostReboot ? (
        <EmptyState
          icon={<Unplug size={48} />}
          title={t('devices.qseries.needsHostReboot.title')}
          hint={t('devices.qseries.needsHostReboot.hint')}
          action={qseriesTroubleshootLink(t('devices.qseries.troubleshoot.connection'))}
        />
      ) : showDisconnected ? (
        <EmptyState
          icon={<Unplug size={48} />}
          title={t('devices.qseries.disconnected.title')}
          hint={t('devices.qseries.disconnected.hint')}
          action={qseriesTroubleshootLink(t('devices.qseries.troubleshoot.connection'))}
        />
      ) : showFwGate ? (
        <EmptyState
          icon={<Download size={48} />}
          title={t('devices.qseries.fwGate.title')}
          hint={t('devices.qseries.fwGate.hint')}
          action={
            <div className={styles.emptyActions}>
              <Button type="button" tone="accent" onClick={onOpenFirmware}>
                {t('devices.qseries.fwGate.cta')}
              </Button>
              {qseriesTroubleshootLink(t('devices.qseries.troubleshoot.connection'))}
            </div>
          }
        />
      ) : (
        <div className={styles.splitLayout} data-layout={dockPreview ? 'stacked' : 'columns'}>
          {/* Options pane on the left; live preview on the right. Landscape
              strip panels stack instead: options above, canvas docked below. */}
          <div className={styles.leftPane}>
            {configuringWidget ? (
              <PanelPagesProvider value={pagesAllowed ? panelPagesValue : null}>
              <PanelGaugeGradientProvider value={gaugeGradientValue}>
              <InlineWidgetSettings
                key={configuringWidget.id}
                widget={configuringWidget}
                initialDeckKey={linkedTarget?.widgetId === configuringWidget.id ? linkedTarget.deckKey : undefined}
                surface={surface}
                deviceTouch={registryTouch}
                forcedGrid={forcedGrid}
                transposedTile={transposedTile}
                themeMode={desktopResolvedThemeMode}
                themeStyle={panelPreviewThemeStyle}
                skinAttrs={panelPreviewSkinAttrs}
                fitToSpace={fitToSpaceActive(surface, theme.fitToSpace)}
                docked={dockPreview}
                onBack={() => setConfiguringWidgetId(null)}
                onUpdate={handleUpdateWidgetConfig}
                onResize={handleResizeWidget}
                onRemove={handleRemoveWidget}
                panelDockAvailable={panelDockAvailable && canDockWidget(configuringWidget)}
                panelDocked={layout.docked}
                onTogglePanelDock={handleToggleWidgetDock}
                onPanelDockEdgeChange={handleDockEdgeChange}
                immersiveOnLoadAvailable={
                  canMarkImmersiveOnLoad(layout, configuringWidget, surface, previewLandscape, deviceTouch)
                }
                immersiveOnLoad={isImmersiveOnLoadWidget(layout, configuringWidget.id)}
                onImmersiveOnLoadChange={handleImmersiveOnLoad}
                onSectionNavigate={onSectionNavigate}
              />
              </PanelGaugeGradientProvider>
              </PanelPagesProvider>
            ) : (
              <>
                <TabScroller tabKey={activeTab} className={`${styles.tabContent}${activeTab === 'widgets' ? ` ${styles.tabContentCatalog}` : ''}`}>
                  {recordStreamed && !recordDisplayBound && <PanelRendererNotice className={styles.rendererNotice} />}
                  {activeTab === 'widgets' && (
                    <>
                      <div className={styles.catalogHost}>
                        {widgetPlaylist && (
                          <Card compact className={styles.playlistPanel}>
                            {widgetPlaylist && (
                              <SettingToggle
                                label={t('panel.playlist.playlist')}
                                checked={playlistMode}
                                onChange={on => updateLayout(setWidgetPlaylistEnabled(
                                  layout,
                                  on,
                                  catalogEntriesFor(surface, { remote: remotePanel, servedOffHost, deviceTouch: registryTouch, displayBound: isMonitorPanel, genericDisplay }).map(([type]) => type),
                                ))}
                              />
                            )}
                            {widgetPlaylist && playlistMode && (
                              <WidgetPlaylistEditor
                                playlist={widgetPlaylist}
                                onChange={patch => updateLayout(updateWidgetPlaylist(layout, patch))}
                              />
                            )}
                          </Card>
                        )}
                        <PanelWidgetCatalog
                          surface={surface}
                          deviceTouch={registryTouch}
                          displayBound={isMonitorPanel}
                          genericDisplay={genericDisplay}
                          forcedGrid={forcedGrid}
                          transposedTile={transposedTile}
                          glassAspect={editorCanvas ? editorCanvas.width / editorCanvas.height : undefined}
                          onAdd={handleAddWidget}
                          canAddSize={canAddSize}
                          onEditWidget={setConfiguringWidgetId}
                          placedTypes={placedTypes}
                          variant="desktop-modal"
                          remote={remotePanel}
                          servedOffHost={servedOffHost}
                          className={styles.catalog}
                          selectedWidgetType={currentSingleWidget?.type}
                          playlist={playlistMode && widgetPlaylist ? {
                            order: widgetPlaylist.order,
                            enabled: widgetPlaylist.types,
                            onChange: next => updateLayout(updateWidgetPlaylist(layout, next)),
                          } : undefined}
                          themeMode={desktopResolvedThemeMode}
                          themeStyle={panelPreviewThemeStyle}
                          skinAttrs={panelPreviewSkinAttrs}
                        />
                      </div>
                    </>
                  )}
                  {(activeTab === 'theme' || activeTab === 'background') && (() => {
                    // Aspect from live CSS viewport (DPR cancels); bake target =
                    // the device's physical resolution. Shared with the
                    // screenshot export above.
                    const native = resolvePanelNativeCanvas({
                      surface: glassSurface,
                      liveCanvas,
                      liveDpr,
                      previewSize: device?.previewSize,
                      previewDpr: device?.previewDpr,
                    });
                    const devAspect = native.cssWidth / native.cssHeight;
                    const nativeW = native.nativeWidth;
                    const nativeH = native.nativeHeight;
                    return (
                      <>
                        <div>
                          <PanelThemeSettings
                            theme={theme}
                            deviceId={editingDeviceId}
                            showEffectSearch
                            resolvedThemeMode={resolvedPanelThemeMode}
                            onThemeSyncCommit={panelTheme.commitThemeSync}
                            onThemeModeCommit={panelTheme.commitThemeMode}
                            onAccentSyncCommit={panelTheme.commitAccentSync}
                            onAccentPreview={panelTheme.previewAccent}
                            onAccentCommit={panelTheme.commitAccent}
                            onBackgroundPreview={panelTheme.previewBackground}
                            onBackgroundCommit={panelTheme.commitBackground}
                            onBackgroundModeCommit={panelTheme.commitBackgroundMode}
                            onBackdropCommit={panelTheme.commitBackdrop}
                            showBackdropSelector={supportsDesktopWallpaper(glassSurface, !!device?.displayId)}
                            onBackgroundEffectCommit={panelTheme.commitBackgroundEffect}
                            onBackgroundTemplateCommit={panelTheme.commitBackgroundTemplate}
                            onBackgroundEffectStatePreview={panelTheme.previewBackgroundEffectState}
                            onBackgroundEffectStateCommit={panelTheme.commitBackgroundEffectState}
                            onBackgroundOpacityPreview={panelTheme.previewBackgroundOpacity}
                            onBackgroundOpacityCommit={panelTheme.commitBackgroundOpacity}
                            onBackgroundMediaCommit={panelTheme.commitBackgroundMedia}
                            onBackgroundSlideshowCommit={panelTheme.commitBackgroundSlideshow}
                            onBackgroundMediaOrderCommit={panelTheme.commitBackgroundMediaOrder}
                            onBackgroundFrostPreview={panelTheme.previewBackgroundFrost}
                            onBackgroundFrostCommit={panelTheme.commitBackgroundFrost}
                            onImmersiveBackdropCommit={panelTheme.commitImmersiveBackdrop}
                            onWidgetOpacityPreview={panelTheme.previewWidgetOpacity}
                            onWidgetOpacityCommit={panelTheme.commitWidgetOpacity}
                            onWidgetLabelsCommit={panelTheme.commitWidgetLabels}
                            onFitToSpaceCommit={panelFitToSpaceAvailable(surface) ? panelTheme.commitFitToSpace : undefined}
                            onWidgetPaddingPreview={panelTheme.previewWidgetPadding}
                            onWidgetPaddingCommit={panelTheme.commitWidgetPadding}
                            onTextColorModeCommit={panelTheme.commitTextColorMode}
                            onTextColorPreview={panelTheme.previewTextColor}
                            onTextColorCommit={panelTheme.commitTextColor}
                            onFontCommit={panelTheme.commitFont}
                            onSkinCommit={panelTheme.commitSkin}
                            onSkinReset={panelTheme.resetSkin}
                            showMediaTab={surface !== 'desktop'}
                            showSystemFonts={isSimulated ? isLocalPanelClient() : panelSystemFontsAvailable(glassSurface)}
                            backgroundHeldBy={backgroundHeldBy}
                            audioReactive={panelAudioReactiveAllowed(device?.runtimeSurface, isLocalPanelClient())}
                            deviceAspect={devAspect}
                            roundDisplay={surfaceDisplayShape(surface) === 'round'}
                            deviceW={nativeW}
                            deviceH={nativeH}
                            hideWidgetLabelsToggle={singleWidget}
                            hideWidgetChromeControls={singleWidget}
                            widgetScaleRow={
                              widgetSizeOptions && widgetSizeMode && widgetSizeStops.length > 1 ? (
                                <SettingSlider
                                  editable
                                  trackFill
                                  label={t('devices.panels.widgetSize.label')}
                                  description={t('devices.panels.widgetSize.description')}
                                  descriptionBelow
                                  value={trackIndexOfPercent(widgetSizeTrack, widgetSizePercentOf(widgetSizeDraft ?? widgetSizeMode))}
                                  min={0}
                                  max={widgetSizeTrack.length - 1}
                                  step={1}
                                  formatValue={i => `${percentAtTrackIndex(widgetSizeTrack, i)}%`}
                                  valueText={`${percentAtTrackIndex(widgetSizeTrack, trackIndexOfPercent(widgetSizeTrack, widgetSizePercentOf(widgetSizeDraft ?? widgetSizeMode)))}%`}
                                  entryMap={{
                                    toEntry: i => percentAtTrackIndex(widgetSizeTrack, i),
                                    fromEntry: typed => trackIndexOfPercent(widgetSizeTrack, typed),
                                  }}
                                  disabled={!editingDeviceId}
                                  onChange={i => setWidgetSizeDraft(widgetSizeTrack[Math.round(i)]?.mode ?? null)}
                                  onCommit={i => {
                                    setWidgetSizeDraft(null);
                                    const stop = widgetSizeTrack[Math.round(i)];
                                    if (stop) requestWidgetSize(stop.mode);
                                  }}
                                />
                              ) : null
                            }
                            showImmersiveBackdrop={surfaceSupportsTouch(surface, deviceTouch)}
                            sections={activeTab}
                          />
                        </div>
                      </>
                    );
                  })()}
                  {activeTab === 'settings' && (isMonitorPanel || ddcSupported) && !supportsDisplayControls && !supportsAutoLaunch && (
                    <MonitorSettingsPanel
                      schedule={scheduleBinding ?? undefined}
                      brightness={ddcSupported ? (ddcBrightness ?? 50) : null}
                      // A drag moves local state only; the release writes once.
                      onBrightnessPreview={setDdcBrightness}
                      onBrightness={(value) => {
                        setDdcBrightness(value);
                        if (ddcDisplayId) void setDisplayBrightness(ddcDisplayId, value).catch(() => {});
                      }}
                      orientation={monitorRotation ? orientation : null}
                      onOrientation={(next) => {
                        setOrientation(next);
                        if (device?.displayId) void rotateDisplay(device.displayId, next).catch(() => {});
                      }}
                      orientationOptions={Y70_ORIENTATIONS}
                      screenOff={null}
                      onScreenOffToggle={() => {}}
                      sleepWithHost={null}
                      onSleepWithHostToggle={() => {}}
                      sleepWhenLocked={null}
                      onSleepWhenLockedToggle={() => {}}
                      autoOrient={monitorAutoOrient ? recordAutoOrient : null}
                      onAutoOrientToggle={() => {
                        const next = !recordAutoOrient;
                        setRecordAutoOrient(next);
                        if (device?.panelRecordId) void patchPanelDevice(device.panelRecordId, { autoOrient: next }).catch(() => {});
                      }}
                      alwaysOnTop={isMonitorPanel && alwaysOnTopAvailable ? (genericDisplay ? recordAlwaysOnTop && theme.backdrop === 'desktop' : recordAlwaysOnTop) : null}
                      alwaysOnTopDisabled={genericDisplay && theme.backdrop !== 'desktop'}
                      onAlwaysOnTopToggle={() => {
                        if (genericDisplay && theme.backdrop !== 'desktop') return;
                        const next = !recordAlwaysOnTop;
                        setRecordAlwaysOnTop(next);
                        if (device?.panelRecordId) void patchPanelDevice(device.panelRecordId, { alwaysOnTop: next }).catch(() => {});
                      }}
                      restrictedMode={restrictedToggleShown ? recordRestricted : null}
                      onRestrictedModeToggle={toggleRestricted}
                      widgetsLocked={genericDisplay ? recordWidgetsLocked : null}
                      onWidgetsLockedToggle={() => {
                        const next = !recordWidgetsLocked;
                        setRecordWidgetsLocked(next);
                        if (device?.panelRecordId) void patchPanelDevice(device.panelRecordId, { widgetsLocked: next }).catch(() => {});
                      }}
                      reserveMonitor={monitorGuards ? recordReserve : null}
                      onReserveMonitorToggle={() => {
                        const next = !recordReserve;
                        setRecordReserve(next);
                        if (device?.panelRecordId) void patchPanelDevice(device.panelRecordId, { reserveMonitor: next }).catch(() => {});
                      }}
                      keepCursorOff={monitorGuards ? recordKeepCursorOff : null}
                      onKeepCursorOffToggle={() => {
                        const next = !recordKeepCursorOff;
                        setRecordKeepCursorOff(next);
                        if (device?.panelRecordId) void patchPanelDevice(device.panelRecordId, { keepCursorOff: next }).catch(() => {});
                      }}
                      xeneonSettings={isXeneonEdgePanel ? xeneonSettings : null}
                      onXeneonChange={previewXeneonControl}
                      onXeneonCommit={commitXeneonControl}
                      hardwareResetBusy={resettingHardware}
                      touchPermissionNeeded={device?.warning === 'touch-permission'}
                      onOpenTouchPermission={() => { void openTouchPermissionSettings().catch(() => {}); }}
                    />
                  )}
                  {activeTab === 'settings' && (supportsDisplayControls || supportsAutoLaunch) && (
                    <SettingsPanel
                      schedule={scheduleBinding ?? undefined}
                      brightness={brightness}
                      onBrightness={pushBrightness}
                      orientation={orientation}
                      onOrientation={(next) => {
                        setOrientation(next);
                        if (!supportsDisplayControls) return;
                        postService('/y70/rotation', { orientation: next }).catch(() => {});
                      }}
                      orientationOptions={Y70_ORIENTATIONS}
                      forceOrientation={forceOrientation}
                      onForceOrientationToggle={() => {
                        const next = !forceOrientation;
                        setForceOrientation(next);
                        if (!supportsDisplayControls) return;
                        postService('/y70/rotation', { forceOrientation: next }).catch(() => {});
                      }}
                      compatibilityRendering={compatibilityRendering?.supported ? compatibilityRendering.enabled : undefined}
                      onCompatibilityRenderingToggle={() => {
                        if (!compatibilityRendering) return;
                        const next = !compatibilityRendering.enabled;
                        setCompatibilityRendering({ ...compatibilityRendering, enabled: next });
                        postService('/y70/compatibility-rendering', { enabled: next }).catch(() => {});
                      }}
                      keepCursorOff={keepCursorOff?.supported ? keepCursorOff.enabled : undefined}
                      onKeepCursorOffToggle={() => {
                        if (!keepCursorOff) return;
                        const next = !keepCursorOff.enabled;
                        setKeepCursorOff({ ...keepCursorOff, enabled: next });
                        postService('/y70/keep-cursor-off', { enabled: next }).catch(() => {});
                      }}
                      screenOn={screenOn}
                      onScreenToggle={() => {
                        const next = !screenOn;
                        setScreenOn(next);
                        if (!supportsDisplayControls) return;
                        postService('/y70/toggle', { toggle: !next }).catch(() => {});
                      }}
                      autoLaunch={autoLaunch}
                      onAutoLaunchToggle={() => {
                        const next = !autoLaunch;
                        setAutoLaunch(next);
                        if (!supportsAutoLaunch) return;
                        savePreferences({ panel: { autoLaunch: next } }).catch(() => {});
                      }}
                      reserveMonitor={reserveMonitor}
                      onReserveMonitorToggle={() => {
                        const next = !reserveMonitor;
                        setReserveMonitor(next);
                        if (!supportsAutoLaunch) return;
                        savePreferences({ panel: { reserveMonitor: next } }).catch(() => {});
                      }}
                      alwaysOnTop={alwaysOnTopAvailable ? panelAlwaysOnTop : undefined}
                      onAlwaysOnTopToggle={() => {
                        if (panelAlwaysOnTop === undefined) return;
                        const next = !panelAlwaysOnTop;
                        setPanelAlwaysOnTop(next);
                        if (!supportsAutoLaunch) return;
                        savePreferences({ panel: { alwaysOnTop: next } }).catch(() => {});
                      }}
                      restrictedMode={restrictedToggleShown ? recordRestricted : undefined}
                      onRestrictedModeToggle={toggleRestricted}
                      showDisplayControls={supportsDisplayControls}
                      showAutoLaunch={supportsAutoLaunch}
                      usbDisconnected={usbDisconnected}
                      displayDisconnected={displayDisconnected}
                      touchMissing={touchMissing}
                      // The handler reports the plain id until the serial
                      // controller identifies the variant; showing that
                      // fallback would read as an identified base model.
                      variant={device?.firmwareType !== device?.sourceId ? device?.firmwareType : undefined}
                    />
                  )}
                  {activeTab === 'settings' && scheduleModal}
                  {activeTab === 'settings' && glassSurface === 'q60' && !isSimulated && (
                    <div className={styles.settingsContent}>
                      <MonitorSettingsPanel
                        brightness={qSeriesBrightness}
                        onBrightness={(value) => {
                          setQSeriesBrightness(value);
                          void setQSeriesDisplay({ brightness: value }).catch(() => {});
                        }}
                        orientation={orientation}
                        onOrientation={(next) => {
                          setOrientation(next);
                          void setQSeriesRotation(next as QSeriesOrientation).catch(() => {});
                        }}
                        orientationOptions={QSERIES_ORIENTATIONS}
                        screenOff={qSeriesScreenOff}
                        onScreenOffToggle={() => {
                          const next = !qSeriesScreenOff;
                          setQSeriesScreenOff(next);
                          void setQSeriesDisplay({ screenOff: next }).catch(() => {});
                        }}
                        sleepWithHost={qSeriesSleepWithHost}
                        onSleepWithHostToggle={() => {
                          const next = !qSeriesSleepWithHost;
                          setQSeriesSleepWithHost(next);
                          void setQSeriesDisplay({ sleepWithHost: next }).catch(() => {});
                        }}
                        sleepWhenLocked={qSeriesSleepWhenLocked}
                        onSleepWhenLockedToggle={() => {
                          const next = !qSeriesSleepWhenLocked;
                          setQSeriesSleepWhenLocked(next);
                          void setQSeriesDisplay({ sleepWhenLocked: next }).catch(() => {});
                        }}
                        alwaysOnTop={null}
                        onAlwaysOnTopToggle={() => {}}
                        widgetsLocked={null}
                        onWidgetsLockedToggle={() => {}}
                        reserveMonitor={null}
                        onReserveMonitorToggle={() => {}}
                        keepCursorOff={null}
                        onKeepCursorOffToggle={() => {}}
                        // Q-series has no orientation sensor and no vendor
                        // settings channel: null hides both blocks, leaving the
                        // manual picker unconditional.
                        autoOrient={null}
                        onAutoOrientToggle={() => {}}
                        xeneonSettings={null}
                        onXeneonChange={() => {}}
                        onXeneonCommit={() => {}}
                        hardwareResetBusy={resettingHardware}
                      />
                      <QSeriesCoolerSettings refreshNonce={settingsRefreshNonce} />
                      <SettingsSection boxClassName={styles.deviceSettingsBox}>
                        <TroubleshootingRow page="q-series-panels" />
                      </SettingsSection>
                    </div>
                  )}
                  {activeTab === 'settings' && isDimmableLcdPanel && (
                    <MonitorSettingsPanel
                      schedule={scheduleBinding ?? undefined}
                      brightness={recordLcdBrightness}
                      onBrightnessPreview={setRecordLcdBrightness}
                      onBrightness={(value) => {
                        setRecordLcdBrightness(value);
                        if (device?.panelRecordId) void patchPanelDevice(device.panelRecordId, { lcdBrightness: value }).catch(() => {});
                      }}
                      // Backlight is the only hardware control this panel family
                      // exposes; mounting lives in its own section below.
                      orientation={null}
                      onOrientation={() => {}}
                      orientationOptions={[]}
                      screenOff={null}
                      onScreenOffToggle={() => {}}
                      sleepWithHost={null}
                      onSleepWithHostToggle={() => {}}
                      sleepWhenLocked={recordSleepWhenLocked}
                      onSleepWhenLockedToggle={() => {
                        const next = !recordSleepWhenLocked;
                        setRecordSleepWhenLocked(next);
                        const id = device?.panelRecordId;
                        if (!id) return;
                        void patchPanelDevice(id, { sleepWhenLocked: next })
                          .then(r => { if (!r) setRecordSleepWhenLocked(!next); })
                          .catch(() => setRecordSleepWhenLocked(!next));
                      }}
                      autoOrient={null}
                      onAutoOrientToggle={() => {}}
                      alwaysOnTop={null}
                      onAlwaysOnTopToggle={() => {}}
                      widgetsLocked={null}
                      onWidgetsLockedToggle={() => {}}
                      reserveMonitor={null}
                      onReserveMonitorToggle={() => {}}
                      keepCursorOff={null}
                      onKeepCursorOffToggle={() => {}}
                      xeneonSettings={null}
                      onXeneonChange={() => {}}
                      onXeneonCommit={() => {}}
                      hardwareResetBusy={resettingHardware}
                    />
                  )}
                  {activeTab === 'settings' && hasFrameRateSetting && (
                    <div className={styles.settingsContent}>
                      <SettingsSection title={t('devices.lcd.rendering')} boxClassName={styles.deviceSettingsBox}>
                        {hasFrameRateSetting && <FrameRateSetting recordId={device?.panelRecordId ?? null} cap={recordFpsCap} />}
                      </SettingsSection>
                    </div>
                  )}
                  {/* The iCUE LINK LCD rotates in firmware across all four quarter turns
                      (its own section below), so the software rotation would double-apply. */}
                  {activeTab === 'settings' && (supportsMountOrientation || recordSupportsPortrait || recordOffersRotation)
                    && !isSimulated && !isCorsairLinkLcdPanel && (
                    <div className={styles.settingsContent}>
                      <SettingsSection title={t('devices.lcd.mounting')} boxClassName={styles.deviceSettingsBox}>
                        {recordSupportedRotations.length > 1 && (
                          <SettingSelect
                            label={t('devices.y70.orientation')}
                            value={String(recordRotation)}
                            onChange={(v) => {
                              const next = normalizeRotation(Number(v));
                              if (next === undefined) return;
                              const seq = ++rotationSeqRef.current;
                              const previous = confirmedRotationRef.current;
                              setRecordRotation(next);
                              const id = device?.panelRecordId;
                              if (!id) return;
                              void patchPanelDevice(id, { rotation: next })
                                .then(r => {
                                  if (r) {
                                    confirmedRotationRef.current = next;
                                    // The service keeps a layout per orientation class, so crossing one reads the other slot and the new render size.
                                    if (rotationCrossesClass(previous, next)) refetchDeviceRecord();
                                  } else if (seq === rotationSeqRef.current) setRecordRotation(confirmedRotationRef.current);
                                })
                                .catch(() => { if (seq === rotationSeqRef.current) setRecordRotation(confirmedRotationRef.current); });
                            }}
                            options={rotationOptions(recordSupportedRotations)}
                          />
                        )}
                        <SettingToggle
                          label={t('devices.lcd.mirror')}
                          checked={recordMirror}
                          onChange={() => {
                            const next = !recordMirror;
                            setRecordMirror(next);
                            if (device?.panelRecordId) void patchPanelDevice(device.panelRecordId, { mirror: next }).catch(() => {});
                          }}
                        />
                      </SettingsSection>
                    </div>
                  )}
                  {activeTab === 'settings' && isSecondaryMonitorCapablePanel && (
                    <div className={styles.settingsContent}>
                      <SettingsSection title={t('devices.lcd.secondaryMonitorSection')} boxClassName={styles.deviceSettingsBox}>
                        <SettingToggle
                          label={t('devices.lcd.secondaryMonitor')}
                          description={t('devices.lcd.secondaryMonitorHint')}
                          checked={recordSecondaryMonitor}
                          onChange={() => {
                            const next = !recordSecondaryMonitor;
                            setRecordSecondaryMonitor(next);
                            if (!next) setRecordSecondaryMonitorState(null);
                            if (device?.panelRecordId) void patchPanelDevice(device.panelRecordId, { secondaryMonitor: next }).catch(() => {});
                          }}
                        />
                        {recordSecondaryMonitor && recordSecondaryMonitorState === 'driver-missing' && (
                          <Notice tone="warning" role="status">{t('devices.lcd.secondaryMonitorDriverMissing')}</Notice>
                        )}
                        {recordSecondaryMonitor && recordSecondaryMonitorState === 'in-use' && (
                          <Notice tone="warning" role="status">
                            {recordSecondaryMonitorHolder
                              ? t('devices.lcd.secondaryMonitorInUse', { name: recordSecondaryMonitorHolder })
                              : t('devices.lcd.secondaryMonitorInUseUnnamed')}
                          </Notice>
                        )}
                        {recordSecondaryMonitor && recordSecondaryMonitorState === 'failed' && (
                          <Notice tone="critical" role="status">{t('devices.lcd.secondaryMonitorFailed')}</Notice>
                        )}
                        {recordSecondaryMonitor && recordSecondaryMonitorState === 'starting' && (
                          <SettingRow label={t('devices.lcd.secondaryMonitorStarting')} />
                        )}
                      </SettingsSection>
                    </div>
                  )}
                  {activeTab === 'settings' && isCorsairLinkLcdPanel && (
                    <div className={styles.settingsContent}>
                      <CorsairLcdSettings />
                    </div>
                  )}
                  {activeTab === 'settings' && isHydroShift2Panel && (
                    <div className={styles.settingsContent}>
                      <HydroShift2RingSettings onSectionNavigate={onSectionNavigate} />
                    </div>
                  )}
                  {activeTab === 'settings' && isHydroShift2CurvePanel && (
                    <div className={styles.settingsContent}>
                      <HydroShift2CurveHeadSettings />
                      <HydroShift2CurveSettings screen={curveScreen} />
                    </div>
                  )}
                  {activeTab === 'settings' && isGlacialLcdPanel && (
                    <div className={styles.settingsContent}>
                      <AsusGlacialLcdControls />
                    </div>
                  )}
                  {activeTab === 'settings' && isGalahad2LcdPanel && (
                    <div className={styles.settingsContent}>
                      <Galahad2LcdRingEffectSection onSectionNavigate={onSectionNavigate} />
                    </div>
                  )}
                  {activeTab === 'settings' && isKrakenPanel && !isSimulated && (
                    <div className={styles.settingsContent}>
                      <KrakenCoolerSettings onSectionNavigate={onSectionNavigate} screenStreamed />
                    </div>
                  )}
                  {/* Panel devices with a settings tab (Y70 / Q-series /
                      promoted monitors) get the per-device resets below the
                      surface-specific settings: personalization (the Widgets +
                      Theme tabs) and hardware settings (this tab). Gated on the
                      device, not its panel record: the record is created by the
                      panel page's first load, Reboot panel takes no record id,
                      and the record-bound resets disable until one binds. */}
                  {activeTab === 'settings' && !isSimulated && (
                    <div className={styles.settingsContent}>
                      {/* eslint-disable-next-line i18next/no-literal-string -- CSS variable token */}
                      <SettingsSection title={t('settings.dangerZone')} titleStyle={{ color: 'var(--bad)' }}>
                        <SettingRow
                          label={t('devices.panels.resetPersonalization.label')}
                          description={t('devices.panels.resetPersonalization.description')}
                        >
                          <Button
                            type="button"
                            tone="danger"
                            size="sm"
                            onClick={() => setResetPersonalizationConfirmOpen(true)}
                            disabled={resettingPersonalization || !editingDeviceId}
                          >
                            {t('devices.panels.resetPersonalization.button')}
                          </Button>
                        </SettingRow>
                        <SettingRow
                          label={t('devices.panels.resetHardware.label')}
                          description={t(isQSeries
                            ? 'devices.panels.resetHardware.descriptionQSeries'
                            : 'devices.panels.resetHardware.description')}
                        >
                          <Button
                            type="button"
                            tone="danger"
                            size="sm"
                            onClick={() => setResetHardwareConfirmOpen(true)}
                            disabled={resettingHardware || !editingDeviceId}
                          >
                            {t('devices.panels.resetHardware.button')}
                          </Button>
                        </SettingRow>
                        {isQSeries && (
                          <>
                            <SettingRow
                              label={t('devices.q60.rebootPanel.label')}
                              description={t('devices.q60.rebootPanel.description')}
                            >
                              <Button
                                type="button"
                                tone="danger"
                                size="sm"
                                onClick={() => setRebootPanelConfirmOpen(true)}
                                disabled={rebootingPanel || factoryResettingPanel}
                              >
                                {rebootingPanel
                                  ? t('devices.q60.rebootPanel.busy')
                                  : t('devices.q60.rebootPanel.button')}
                              </Button>
                            </SettingRow>
                            <SettingRow
                              label={t('devices.q60.factoryResetPanel.label')}
                              description={t('devices.q60.factoryResetPanel.description')}
                            >
                              <Button
                                type="button"
                                tone="danger"
                                size="sm"
                                onClick={() => setFactoryResetConfirmOpen(true)}
                                disabled={factoryResettingPanel || rebootingPanel || !editingDeviceId}
                              >
                                {factoryResettingPanel
                                  ? t('devices.q60.factoryResetPanel.busy')
                                  : t('devices.q60.factoryResetPanel.button')}
                              </Button>
                            </SettingRow>
                          </>
                        )}
                      </SettingsSection>
                    </div>
                  )}
                </TabScroller>
              </>
            )}
          </div>

          <div
            className={styles.previewPane}
            data-surface={glassSurface}
            data-family={recordFamily}
            data-troubleshoot={showPreviewTroubleshoot || undefined}
            ref={previewPaneRef}
          >
            {isMonoFamily(recordFamily) && <MonoPreviewFilter />}
            <div className={styles.previewStage}>
              <>
              {showPageArrows && (
                <PanelArrowButton
                  side="prev"
                  className={styles.pageArrow}
                  disabled={currentSlot <= 0}
                  onClick={() => goToPage(-1)}
                  ariaLabel={t('devices.panels.prevPage')}
                />
              )}
              {showPageArrows && (
                <PanelArrowButton
                  side="next"
                  className={styles.pageArrow}
                  disabled={currentSlot >= pageSlots.length - 1}
                  onClick={() => goToPage(1)}
                  ariaLabel={t('devices.panels.nextPage')}
                />
              )}
              {showPlaylistArrows && (
                <PanelArrowButton
                  side="prev"
                  className={styles.pageArrow}
                  onClick={() => stepPlaylist(-1)}
                  ariaLabel={t('panel.playlist.prev')}
                />
              )}
              {showPlaylistArrows && (
                <PanelArrowButton
                  side="next"
                  className={styles.pageArrow}
                  onClick={() => stepPlaylist(1)}
                  ariaLabel={t('panel.playlist.next')}
                />
              )}
              <PanelEmbedFrame
                // The simulator takes these once, at init: a Widget size change remounts it.
                key={`${surface}:${servedOffHost}`}
                surface={surface}
                servedOffHost={servedOffHost}
                family={recordFamily}
                captureRef={embedFrameRef}
                layout={layout}
                theme={theme}
                themeMode={resolvedPanelThemeMode}
                selectedWidgetId={configuringWidget?.id ?? null}
                flashSignal={flashSignal}
                onLayoutChange={updateLayout}
                onWidgetClicked={handleConfigureWidget}
                onBackgroundClicked={() => setConfiguringWidgetId(null)}
                onBackgroundMenu={setBackgroundMenu}
                onBackgroundCovered={setBackgroundCovered}
                canvasSize={liveCanvas ?? device?.previewSize}
                canvasDpi={device?.previewDpi}
                // Hosted-monitor previewSize is CSS px (record cssWidth/
                // cssHeight), so it must skip the native->CSS /DPR even before
                // the record fetch fills liveCanvas.
                canvasIsCssPixels={!!liveCanvas || isMonitorPanel}
                gridDpi={previewGridDpi}
                screenOn={supportsDisplayControls ? screenOn : true}
                showPanel={supportsAutoLaunch ? autoLaunch : true}
                deviceId={editingDeviceId ?? undefined}
                deviceTouch={deviceTouch}
                shortSideSlots={shortSideSlots}
                exactGrid={exactGrid}
                transposedTile={transposedTile}
                chromeGrid={previewChrome}
                displayBound={!!device?.displayId}
                genericDisplay={genericDisplay}
                monoFilterId={isMonoFamily(recordFamily) ? MONO_FILTER_ID : undefined}
                onPlaylistShown={handlePlaylistShown}
              />
              {isHydroShift2CurvePanel && curveScreen.playingClip && (
                <video
                  key={curveScreen.playingClip}
                  className={styles.curveVideoPreview}
                  src={hydroShift2CurveMediaPreviewUrl(curveScreen.playingClip)}
                  autoPlay
                  loop
                  muted
                  playsInline
                  aria-hidden="true"
                />
              )}
              </>
            </div>
            {previewNoticeVisible && (
              <div className={styles.previewNotice} data-below={noticeBelow ? 'true' : 'false'} ref={previewNoticeRef}>
                <Notice tone="info" role="status" onDismiss={mediaNotice.dismiss} dismissLabel={t('app.window.close')}>
                  {t('devices.panels.backgroundCovered')}
                </Notice>
              </div>
            )}
            {showPreviewTroubleshoot && qseriesTroubleshootLink(t('devices.qseries.troubleshoot.mismatch'))}
          </div>
        </div>
      )}
      </div>
      {backgroundMenu && (
        <WidgetContextMenu
          x={backgroundMenu.x}
          y={backgroundMenu.y}
          title={t('panel.background.options')}
          // The menu lives in the dashboard, not the panel: the panel surface would apply its chrome scale.
          // eslint-disable-next-line i18next/no-literal-string -- surface id
          surface="desktop"
          themeMode={desktopResolvedThemeMode}
          themeStyle={dashboardMenuThemeStyle}
          onOpen={openBackgroundOptions}
          items={[
            // eslint-disable-next-line i18next/no-literal-string -- menu item id
            { key: 'import', label: t('panel.background.importMedia'), icon: Upload, onSelect: () => quickImportRef.current?.openFiles() },
            // eslint-disable-next-line i18next/no-literal-string -- menu item id
            { key: 'gifs', label: t('lighting.controls.klipyBrowse'), icon: Sparkles, onSelect: () => quickImportRef.current?.openGifs() },
          ]}
          onClose={() => setBackgroundMenu(null)}
        />
      )}
      {editingDeviceId && (() => {
        const native = resolvePanelNativeCanvas({
          surface: glassSurface,
          liveCanvas,
          liveDpr,
          previewSize: device?.previewSize,
          previewDpr: device?.previewDpr,
        });
        return (
          <BackgroundQuickImport
            ref={quickImportRef}
            deviceId={editingDeviceId}
            deviceAspect={native.cssWidth / native.cssHeight}
            round={surfaceDisplayShape(surface) === 'round'}
            deviceW={native.nativeWidth}
            deviceH={native.nativeHeight}
            onSelect={panelTheme.commitBackgroundMedia}
            slideshow={{
              enabled: theme.backgroundSlideshow,
              interval: theme.backgroundSlideshowInterval,
              shuffle: theme.backgroundSlideshowShuffle,
              finishVideos: theme.backgroundSlideshowFinishVideos,
            }}
            onSlideshowChange={panelTheme.commitBackgroundSlideshow}
          />
        );
      })()}
      <ConfirmModal
        open={pendingWidgetSize !== null}
        title={t('devices.panels.widgetSize.confirmTitle')}
        message={t('devices.panels.widgetSize.confirmMessage')}
        bullets={pendingWidgetSizeRemovals.map(w => {
          const def = lookupApp(w.type);
          return def ? (t(def.meta.i18nKey) || w.type) : w.type;
        })}
        // eslint-disable-next-line i18next/no-literal-string -- bullet tone enum value
        bulletTone="warning"
        confirmLabel={t('devices.panels.widgetSize.confirm')}
        destructive
        onConfirm={() => { if (pendingWidgetSize) applyWidgetSize(pendingWidgetSize); }}
        onCancel={() => setPendingWidgetSize(null)}
      />
      <ConfirmModal
        open={resetPersonalizationConfirmOpen}
        title={t('devices.panels.resetPersonalization.confirmTitle')}
        message={t('devices.panels.resetPersonalization.confirmMessage')}
        bullets={t('devices.panels.resetPersonalization.wipeList').split('\n')}
        note={t('settings.factoryReset.confirmNote')}
        // eslint-disable-next-line i18next/no-literal-string -- note tone enum value
        noteTone="warning"
        confirmLabel={t('devices.panels.resetPersonalization.confirmButton')}
        destructive
        onConfirm={() => void resetPersonalization()}
        onCancel={() => setResetPersonalizationConfirmOpen(false)}
      />
      <ConfirmModal
        open={resetHardwareConfirmOpen}
        title={t('devices.panels.resetHardware.confirmTitle')}
        message={t('devices.panels.resetHardware.confirmMessage')}
        bullets={t(isQSeries
          ? 'devices.panels.resetHardware.wipeListQSeries'
          : 'devices.panels.resetHardware.wipeList').split('\n')}
        note={t('devices.panels.resetHardware.confirmNote')}
        confirmLabel={t('devices.panels.resetHardware.confirmButton')}
        destructive
        onConfirm={() => void resetHardware()}
        onCancel={() => setResetHardwareConfirmOpen(false)}
      />
      <ConfirmModal
        open={rebootPanelConfirmOpen}
        title={t('devices.q60.rebootPanel.confirmTitle')}
        message={t('devices.q60.rebootPanel.confirmMessage')}
        note={t('devices.q60.rebootPanel.confirmNote')}
        confirmLabel={t('devices.q60.rebootPanel.confirmButton')}
        onConfirm={() => void rebootPanel()}
        onCancel={() => setRebootPanelConfirmOpen(false)}
      />
      <ConfirmModal
        open={factoryResetConfirmOpen}
        title={t('devices.q60.factoryResetPanel.confirmTitle')}
        message={t('devices.q60.factoryResetPanel.confirmMessage')}
        bullets={t('devices.q60.factoryResetPanel.wipeList').split('\n')}
        note={t('devices.q60.factoryResetPanel.confirmNote')}
        // eslint-disable-next-line i18next/no-literal-string -- note tone enum value
        noteTone="warning"
        confirmLabel={t('devices.q60.factoryResetPanel.confirmButton')}
        destructive
        onConfirm={() => void factoryResetPanel()}
        onCancel={() => setFactoryResetConfirmOpen(false)}
      />
    </section>
  );
}

// --- Inline Widget Settings (replaces left pane when editing a widget) ---

interface InlineWidgetSettingsProps {
  widget: PanelWidget;
  surface: PanelSurface;
  deviceTouch?: boolean;
  forcedGrid?: ForcedGrid;
  transposedTile?: boolean;
  themeMode?: 'dark' | 'light';
  // The panel's Fit to space, so the preview tile is sized like the live one.
  fitToSpace?: boolean;
  // Panel accent vars injected onto the preview root so the widget preview
  // highlights in the panel's accent, not the desktop chrome's.
  themeStyle?: CSSProperties;
  skinAttrs?: Readonly<Record<string, string>>;
  // Set when the canvas is docked below (landscape strips), which gives this
  // block the full page width.
  docked?: boolean;
  onBack: () => void;
  onUpdate: (widgetId: string, config: Record<string, PanelConfigValue>) => void;
  onResize: (widgetId: string, size: PanelWidgetSize) => void;
  onRemove: (widgetId: string) => void;
  initialDeckKey?: PanelEditorTarget['deckKey'];
  // Widget dock across pages (distinct from `docked` above which is the landscape preview layout).
  panelDockAvailable?: boolean;
  panelDocked?: PanelWidget;
  onTogglePanelDock: (widgetId: string) => void;
  onPanelDockEdgeChange: (widgetId: string, edge: DockEdge) => void;
  // Whether this widget can be marked immersive-on-load: a first-page widget
  // with an immersive view in the panel's current orientation.
  immersiveOnLoadAvailable?: boolean;
  immersiveOnLoad?: boolean;
  onImmersiveOnLoadChange?: (widgetId: string, on: boolean) => void;
  onSectionNavigate?: (section: string) => void;
}

function InlineWidgetSettings({ widget, surface, deviceTouch, forcedGrid, transposedTile = false, themeMode = 'dark', themeStyle, skinAttrs, fitToSpace = false, docked, onBack, onUpdate, onResize, onRemove, initialDeckKey, panelDockAvailable = false, panelDocked, onTogglePanelDock, onPanelDockEdgeChange, immersiveOnLoadAvailable = false, immersiveOnLoad = false, onImmersiveOnLoadChange, onSectionNavigate }: InlineWidgetSettingsProps) {
  const { t } = useTranslation();
  const def = lookupApp(widget.type);
  const widgetLabel = def ? (t(def.meta.i18nKey) || widget.type) : widget.type;
  const sizes = def ? sizesForSurface(def.meta, surface, deviceTouch, forcedGrid, transposedTile) : [];
  const Settings = def?.Settings;
  const isMonitoringWidget = widget.type === 'monitoring';
  // Slot selection (clicking a sub-cell in the live preview to edit it) is a
  // manifest capability shared by monitoring and the deck, NOT a monitoring
  // type check. Gate the interactive preview + slot wiring on this flag.
  const usesSlotSelection = !!def?.meta.usesSlotSelection;
  const slotLayoutOptions = isMonitoringWidget ? slotLayoutOptionsForSize(widget.size) : [];
  const slotLayout = resolvedSlotLayout(widget.size, widget.config);
  const [selectedMonitoringSlot, setSelectedMonitoringSlot] = useState(initialDeckKey?.slot ?? 0);
  const [deckEditView, setDeckEditView] = useState<DeckEditView>({ page: initialDeckKey?.page ?? 0, folderPath: initialDeckKey?.folderPath ?? [] });

  // The preview tile (draggable in edit mode) and DeckSettings below it both
  // bind to this same instance; sharing one useDeckInstance call through
  // DeckInstanceProvider keeps a tile drag and an inspector edit from racing
  // each other's independent auto-saves (see useDeckInstance.ts).
  const isDeckWidget = widget.type === 'deck';
  const deckInstanceId = isDeckWidget ? `widget:${widget.id}` : null;
  const deckInstanceGrid = isDeckWidget ? innerGridForSize(widget.size) : { cols: 0, rows: 0 };
  const sharedDeckInstance = useDeckInstance(deckInstanceId, 'widget', deckInstanceGrid, true);

  const handleConfigUpdate = (config: Record<string, PanelConfigValue>) => {
    onUpdate(widget.id, { ...widget.config, ...config });
  };

  const handleResize = (size: PanelWidgetSize) => {
    setSelectedMonitoringSlot(slot => Math.min(slot, resolvedSlotLayout(size, widget.config).count - 1));
    onResize(widget.id, size);
  };

  const handleSlotLayout = (layout: SlotLayout) => {
    setSelectedMonitoringSlot(slot => Math.min(slot, layout.count - 1));
    handleConfigUpdate(slotLayoutPatch(layout));
  };

  const Icon = def?.meta.icon;

  return (
    <DeckInstanceProvider value={isDeckWidget ? { instanceId: deckInstanceId!, value: sharedDeckInstance } : null}>
    <div className={styles.inlineSettings} data-docked={docked ? 'true' : undefined}>
      <div className={styles.inlineSettingsHeader}>
        <button type="button" className={styles.backBtn} onClick={onBack} aria-label={t('devices.panels.widgetSettings.back')}>
          <ArrowLeft size={16} />
        </button>
        <div className={styles.inlineSettingsTitle}>
          {Icon && <Icon size={16} />}
          <span>{widgetLabel}</span>
        </div>
        <div className={styles.inlineSettingsActions}>
          <button
            type="button"
            className={styles.inlineRemoveBtn}
            onClick={() => onRemove(widget.id)}
            aria-label={t('devices.panels.widgetSettings.remove')}
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      {def && (
        <div className={styles.inlineSettingsPreview}>
          {(() => {
            const Comp = def.Widget;
            const span = sizeToSpan(widget.size);
            const fit = previewFit(span.cols, span.rows);
            const previewW = fit.width;
            const previewH = fit.height;
            // The round fit scale sits on a wrapper, as on the canvas .cellScaler,
            // so the widget root keeps its own transform.
            const previewBody = (
              <ErrorBoundary label={widget.type}>
                <Comp
                  widget={widget}
                  // The preview mirrors the target surface's interactivity.
                  surface={surface}
                  deviceTouch={deviceTouch}
                  selectedSlot={usesSlotSelection ? selectedMonitoringSlot : undefined}
                  onSelectSlot={usesSlotSelection ? setSelectedMonitoringSlot : undefined}
                  editView={usesSlotSelection ? deckEditView : undefined}
                  onEditViewChange={usesSlotSelection ? setDeckEditView : undefined}
                  // Same semantics as the canvas tile: this preview shows the
                  // same nav arrows, so pressing one has to mean the same
                  // thing rather than moving a throwaway view.
                  onUpdate={def.meta.persistsFromTile ? handleConfigUpdate : undefined}
                  editorPreview={def.meta.persistsFromTile ? true : undefined}
                />
              </ErrorBoundary>
            );
            const root = (
              <div
                className={`panel-root ${usesSlotSelection ? styles.inlineSettingsPreviewRootInteractive : styles.inlineSettingsPreviewRoot}`}
                {...skinAttrs}
                data-theme={themeMode}
                data-fit-to-space={fitToSpace ? 'true' : undefined}
                style={{ ...themeStyle, width: previewW, height: previewH, ...(fit.scale < 1 ? { transform: `scale(${fit.scale})`, transformOrigin: 'top left' } : {}) }}
              >
                <div className={`panel-card ${styles.inlineSettingsPreviewCard}`} data-size={widget.size} data-widget-type={widget.type}>
                  {widget.size === '2x2round'
                    ? <div className={styles.inlineSettingsPreviewFit}>{previewBody}</div>
                    : previewBody}
                </div>
              </div>
            );
            // A scaled box keeps its full layout size, so the wrapper reserves the scaled one.
            return fit.scale < 1
              ? <div style={{ width: previewW * fit.scale, height: previewH * fit.scale }}>{root}</div>
              : root;
          })()}
        </div>
      )}

      <div className={styles.inlineSettingsBody}>
        {(sizes.length > 1 || slotLayoutOptions.length > 1) && (
          <div className={styles.inlineControlsRow}>
            {sizes.length > 1 && (
              <WidgetControlGroup title={isMonitoringWidget ? t('devices.panels.widgetSettings.layout') : t('devices.panels.widgetSettings.size')}>
                {sizes.map(s => {
                  const SizeIcon = SIZE_ICONS[s];
                  return (
                    <IconLabelButton
                      key={s}
                      className={styles.inlineIconButton}
                      active={s === widget.size}
                      icon={SizeIcon ? <SizeIcon aria-hidden="true" /> : undefined}
                      ariaLabel={`${isMonitoringWidget ? t('devices.panels.widgetSettings.layout') : t('devices.panels.widgetSettings.size')} ${s}`}
                      onPress={() => handleResize(s)}
                      title={s}
                    />
                  );
                })}
              </WidgetControlGroup>
            )}
            {isMonitoringWidget && slotLayoutOptions.length > 0 && (
              <WidgetControlGroup title={t('devices.panels.widgetSettings.slots')}>
                {slotLayoutOptions.map(option => {
                  const named = slotLayoutLabelKey(widget.size, option);
                  const slotLabel = named
                    ? t(`devices.panels.widgetSettings.${named}`)
                    : t('devices.panels.widgetSettings.slotCount', { count: option.count });
                  return (
                    <IconLabelButton
                      key={slotLayoutKey(option)}
                      className={styles.inlineIconButton}
                      active={slotLayoutKey(option) === slotLayoutKey(slotLayout)}
                      icon={<SlotLayoutIcon layout={option} size={widget.size} aria-hidden="true" />}
                      ariaLabel={slotLabel}
                      title={slotLabel}
                      onPress={() => handleSlotLayout(option)}
                    />
                  );
                })}
              </WidgetControlGroup>
            )}
          </div>
        )}

        {Settings ? (
          <Settings
            widget={widget}
            surface={surface}
            desktopEditor
            onUpdate={handleConfigUpdate}
            onResize={handleResize}
            selectedSlot={usesSlotSelection ? selectedMonitoringSlot : undefined}
            onSelectedSlotChange={usesSlotSelection ? setSelectedMonitoringSlot : undefined}
            editView={usesSlotSelection ? deckEditView : undefined}
            onEditViewChange={usesSlotSelection ? setDeckEditView : undefined}
            onSectionNavigate={onSectionNavigate}
          />
        ) : (immersiveOnLoadAvailable || panelDockAvailable) ? null : (
          <div className={styles.inlineSettingsEmpty}>
            {t('peripheral.noCapabilities') || t('devices.panels.widgetSettings.noConfigurableSettings')}
          </div>
        )}

        {panelDockAvailable && (
          <DockSettings
            edge={panelDocked?.id === widget.id ? dockEdge(panelDocked) : null}
            taken={Boolean(panelDocked) && panelDocked?.id !== widget.id}
            onToggle={() => onTogglePanelDock(widget.id)}
            onEdgeChange={edge => onPanelDockEdgeChange(widget.id, edge)}
          />
        )}

        {immersiveOnLoadAvailable && onImmersiveOnLoadChange && (
          <SettingsSection title={t('devices.panels.widgetSettings.immersiveOnLoad.title')}>
            <SettingToggle
              label={t('devices.panels.widgetSettings.immersiveOnLoad')}
              description={t('devices.panels.widgetSettings.immersiveOnLoad.hint')}
              checked={immersiveOnLoad}
              onChange={on => onImmersiveOnLoadChange(widget.id, on)}
            />
          </SettingsSection>
        )}
      </div>
    </div>
    </DeckInstanceProvider>
  );
}

// --- Orientation select row ---
//
// Shared by the Y70, monitor, and Q-series display settings panels below;
// only the option list and the commit handler differ per surface.

interface OrientationSelectRowProps {
  value: Y70Orientation;
  onChange: (value: Y70Orientation) => void;
  options: readonly Y70Orientation[];
}

function OrientationSelectRow({ value, onChange, options }: OrientationSelectRowProps) {
  const { t } = useTranslation();
  return (
    <SettingSelect
      label={t('devices.y70.orientation')}
      value={value}
      onChange={(v) => onChange(v as Y70Orientation)}
      options={options.map(o => ({
        value: o,
        label: t(`devices.y70.orientation.${o}`),
      }))}
    />
  );
}

// --- Monitor (promoted display) settings ---
//
// Per-panel persisted settings for display-bound panels: DDC/CI brightness
// (when the monitor exposes it), OS rotation, and the per-record
// "keep panel clear of other windows" reserve. Null props hide a row - also
// reused for the Q-series hub, which only ever supplies orientation.

interface MonitorSettingsPanelProps {
  /** Binds the brightness slider to the universal schedule; omitted hides the sun. */
  schedule?: BrightnessScheduleBinding;
  brightness: number | null;
  onBrightness: (v: number) => void;
  // Live value during a drag. Given one, the row persists on commit only - a
  // consumer whose brightness is a panel-record field cannot afford a write per
  // tick. Without one every change persists, which is what the DDC and
  // Q-series rows have always done.
  onBrightnessPreview?: (v: number) => void;
  orientation: Y70Orientation | null;
  onOrientation: (v: Y70Orientation) => void;
  orientationOptions: readonly Y70Orientation[];
  screenOff: boolean | null;
  onScreenOffToggle: () => void;
  sleepWithHost: boolean | null;
  onSleepWithHostToggle: () => void;
  sleepWhenLocked: boolean | null;
  onSleepWhenLockedToggle: () => void;
  // Null hides the row (no orientation sensor on this panel family).
  autoOrient: boolean | null;
  onAutoOrientToggle: () => void;
  alwaysOnTop: boolean | null;
  // A generic display allows it only with the see-through background: the row shows off and disabled.
  alwaysOnTopDisabled?: boolean;
  onAlwaysOnTopToggle: () => void;
  widgetsLocked: boolean | null;
  onWidgetsLockedToggle: () => void;
  // Null hides the row (not a touch panel).
  restrictedMode?: boolean | null;
  onRestrictedModeToggle?: () => void;
  reserveMonitor: boolean | null;
  onReserveMonitorToggle: () => void;
  keepCursorOff: boolean | null;
  onKeepCursorOffToggle: () => void;
  // Short-axis cell count of the grid; null hides the slider.
  // Corsair Xeneon Edge native settings (brightness/backlight/contrast/RGB).
  // Null hides the whole block: not this panel family, or the ~1s HID read
  // hasn't resolved yet.
  xeneonSettings: XeneonEdgeSettingsValues | null;
  // Live preview during drag - no HID write.
  onXeneonChange: (key: XeneonEdgeControlKey, value: number) => void;
  // Fires the HID write; called once per drag gesture or typed edit.
  onXeneonCommit: (key: XeneonEdgeControlKey, value: number) => void;
  // True while the danger-zone hardware reset is rewriting the controls.
  hardwareResetBusy: boolean;
  // macOS has not granted the touch router: touches land on the main display.
  touchPermissionNeeded?: boolean;
  onOpenTouchPermission?: () => void;
}

function MonitorSettingsPanel({
  schedule,
  brightness, onBrightness, onBrightnessPreview,
  orientation, onOrientation, orientationOptions,
  screenOff, onScreenOffToggle,
  sleepWithHost, onSleepWithHostToggle,
  sleepWhenLocked, onSleepWhenLockedToggle,
  autoOrient, onAutoOrientToggle,
  alwaysOnTop, alwaysOnTopDisabled, onAlwaysOnTopToggle, widgetsLocked, onWidgetsLockedToggle,
  restrictedMode = null, onRestrictedModeToggle,
  reserveMonitor, onReserveMonitorToggle,
  keepCursorOff, onKeepCursorOffToggle,
  xeneonSettings, onXeneonChange, onXeneonCommit,
  hardwareResetBusy,
  touchPermissionNeeded, onOpenTouchPermission,
}: MonitorSettingsPanelProps) {
  const { t } = useTranslation();
  return (
    <div className={styles.settingsContent}>
      <SettingsSection title={t('devices.y70.display')} boxClassName={styles.deviceSettingsBox}>
      {touchPermissionNeeded && (
        <Notice
          tone="warning"
          role="status"
          actions={onOpenTouchPermission && (
            <Button type="button" size="sm" onClick={onOpenTouchPermission}>
              {t('devices.panels.touchPermission.button')}
            </Button>
          )}
        >
          {t('devices.panels.touchPermission.notice')}
        </Notice>
      )}
      {brightness !== null && (
        <SettingSlider
          editable
          trackFill
          label={t('devices.y70.brightness')}
          schedule={schedule}
          value={brightness}
          min={0}
          max={100}
          // A reset that owns this value rewrites it, so the row must not take
          // input while one is in flight.
          disabled={hardwareResetBusy}
          onChange={(value) => {
            // With a preview handler every write comes from onCommit, which the
            // slider fires for a drag, a keyboard step and a typed edit alike.
            // Persisting here too would write a typed edit twice.
            if (onBrightnessPreview) onBrightnessPreview(value);
            else onBrightness(value);
          }}
          onCommit={onBrightness}
        />
      )}
      {xeneonSettings !== null && XENEON_EDGE_CONTROLS.map(({ key, labelKey, min, max }) => (
        <SettingSlider
          key={key}
          editable
          trackFill
          label={t(labelKey)}
          // The service scales the top Brightness register, not Backlight.
          schedule={brightness === null && key === 'brightness' ? schedule : undefined}
          value={xeneonSettings[key]}
          min={min}
          max={max}
          // A hardware reset is a serialized HID round-trip per control (no
          // server-side coalescing) and rewrites all six, so block a
          // concurrent drag on any field it is about to overwrite.
          disabled={hardwareResetBusy}
          onChange={(value, commit) => {
            onXeneonChange(key, value);
            if (commit) onXeneonCommit(key, value);
          }}
          onCommit={(value) => onXeneonCommit(key, value)}
        />
      ))}
      {autoOrient !== null && (
        <SettingToggle
          label={t('devices.xeneonEdge.autoOrient')}
          description={t('devices.xeneonEdge.autoOrientHint')}
          checked={autoOrient}
          onChange={onAutoOrientToggle}
        />
      )}
      {/* Auto-orient on means the sensor owns the orientation, so the manual
          picker only shows when it is off. Null autoOrient = a panel family
          with no sensor, which keeps the picker unconditionally. */}
      {orientation !== null && (autoOrient === null || !autoOrient) && (
        <OrientationSelectRow value={orientation} onChange={onOrientation} options={orientationOptions} />
      )}
      {screenOff !== null && (
        <SettingToggle
          label={t('devices.qseries.screen')}
          checked={!screenOff}
          onChange={onScreenOffToggle}
        />
      )}
      {sleepWithHost !== null && (
        <SettingToggle
          label={t('devices.qseries.sleepWithHost')}
          checked={sleepWithHost}
          onChange={onSleepWithHostToggle}
        />
      )}
      {sleepWhenLocked !== null && (
        <SettingToggle
          label={t('devices.lcd.sleepWhenLocked')}
          checked={sleepWhenLocked}
          onChange={onSleepWhenLockedToggle}
        />
      )}
      {alwaysOnTop !== null && (
        <SettingToggle
          label={t('devices.y70.panelAlwaysOnTop')}
          description={t('devices.y70.panelAlwaysOnTopHint')}
          checked={alwaysOnTop}
          disabled={alwaysOnTopDisabled}
          onChange={onAlwaysOnTopToggle}
        />
      )}
      {widgetsLocked !== null && (
        <SettingToggle
          label={t('panel.widget.menu.lockWidgets')}
          checked={widgetsLocked}
          onChange={onWidgetsLockedToggle}
        />
      )}
      {reserveMonitor !== null && (
        <SettingToggle
          label={t('devices.y70.reserveMonitor')}
          description={t('devices.y70.reserveMonitorHint')}
          checked={reserveMonitor}
          onChange={onReserveMonitorToggle}
        />
      )}
      {keepCursorOff !== null && (
        <SettingToggle
          label={t('devices.y70.keepCursorOff')}
          description={t('devices.y70.keepCursorOffHint')}
          checked={keepCursorOff}
          onChange={onKeepCursorOffToggle}
        />
      )}
      {restrictedMode !== null && onRestrictedModeToggle && (
        <SettingToggle
          label={t('devices.y70.restrictedMode')}
          description={t('devices.y70.restrictedModeHint')}
          checked={restrictedMode}
          onChange={onRestrictedModeToggle}
        />
      )}
      </SettingsSection>
    </div>
  );
}

// --- Settings Panel ---

function TroubleshootingRow({ page }: { page: 'q-series-panels' | 'y70-touch' }) {
  const { t, language } = useTranslation();
  return (
    <SettingRow label={t('devices.panels.troubleshooting.label')}>
      <Button
        tone="neutral"
        size="sm"
        icon={<ExternalLink size={14} />}
        href={troubleshootingUrl(page, language)}
        target="_blank"
        rel="noopener noreferrer"
      >
        {t('devices.panels.troubleshooting.open')}
      </Button>
    </SettingRow>
  );
}

interface SettingsPanelProps {
  /** Binds the brightness slider to the universal schedule; omitted hides the sun. */
  schedule?: BrightnessScheduleBinding;
  brightness: number;
  onBrightness: (v: number) => void;
  orientation: Y70Orientation;
  onOrientation: (v: Y70Orientation) => void;
  orientationOptions: readonly Y70Orientation[];
  forceOrientation: boolean;
  onForceOrientationToggle: () => void;
  // Undefined hides the toggle: the host's panel window does not support it.
  compatibilityRendering?: boolean;
  onCompatibilityRenderingToggle: () => void;
  // Undefined hides the toggle, as for compatibilityRendering.
  keepCursorOff?: boolean;
  onKeepCursorOffToggle: () => void;
  // Undefined hides the row (not a touch panel).
  restrictedMode?: boolean;
  onRestrictedModeToggle?: () => void;
  screenOn: boolean;
  onScreenToggle: () => void;
  autoLaunch: boolean;
  onAutoLaunchToggle: () => void;
  reserveMonitor: boolean;
  onReserveMonitorToggle: () => void;
  // Undefined hides the toggle: the host predates the setting.
  alwaysOnTop?: boolean;
  onAlwaysOnTopToggle: () => void;
  showDisplayControls: boolean;
  showAutoLaunch: boolean;
  // Y70 connected as a monitor only (no USB serial channel): brightness and
  // screen power have no hardware path to apply to.
  usbDisconnected: boolean;
  // Y70 serial/USB up but no video display attached: nothing to render on.
  displayDisconnected: boolean;
  // The display is attached but its touch controller has dropped off USB.
  touchMissing: boolean;
  // Firmware-catalog variant key (e.g. "y70-truly") for support diagnosis.
  variant?: string;
}

function SettingsPanel({
  schedule,
  brightness, onBrightness,
  orientation, onOrientation, orientationOptions,
  forceOrientation, onForceOrientationToggle,
  compatibilityRendering, onCompatibilityRenderingToggle,
  keepCursorOff, onKeepCursorOffToggle,
  restrictedMode, onRestrictedModeToggle,
  screenOn, onScreenToggle,
  autoLaunch, onAutoLaunchToggle,
  reserveMonitor, onReserveMonitorToggle,
  alwaysOnTop, onAlwaysOnTopToggle,
  showDisplayControls,
  showAutoLaunch,
  usbDisconnected,
  displayDisconnected,
  touchMissing,
  variant,
}: SettingsPanelProps) {
  const { t } = useTranslation();
  const { push } = useToast();
  const [touchRepairBusy, setTouchRepairBusy] = useState(false);
  const [touchWizardConfirmOpen, setTouchWizardConfirmOpen] = useState(false);

  const handleRepairTouchMapping = useCallback(async () => {
    setTouchRepairBusy(true);
    try {
      const result = await repairTouchMapping();
      const status = result?.status ?? 'failed';
      if (status === 'repaired') {
        push({ title: t('devices.y70.touchRepair.repaired') });
        return;
      }
      if (status === 'alreadyCorrect') {
        push({ title: t('devices.y70.touchRepair.alreadyCorrect') });
        return;
      }
      const errorStatus = toTouchRepairErrorStatus(status);
      push({ title: t(`devices.y70.touchRepair.error.${errorStatus}`) });
      if (errorStatus === 'failed') setTouchWizardConfirmOpen(true);
    } finally {
      setTouchRepairBusy(false);
    }
  }, [push, t]);

  const handleLaunchTouchWizard = useCallback(async () => {
    setTouchWizardConfirmOpen(false);
    let launched = false;
    try {
      launched = await launchTouchSetupWizard();
    } finally {
      push({ title: t(launched ? 'devices.y70.touchRepair.wizardLaunched' : 'devices.y70.touchRepair.wizardLaunchFailed') });
    }
  }, [push, t]);

  return (
    <div className={styles.settingsContent}>
      {showDisplayControls && (
        <SettingsSection title={t('devices.y70.display')} boxClassName={styles.deviceSettingsBox}>
          {usbDisconnected && (
            <Notice tone="warning" role="status">{t('devices.y70.usbDisconnectedNotice')}</Notice>
          )}

          {displayDisconnected && (
            <Notice tone="warning" role="status">{t('devices.y70.displayDisconnectedNotice')}</Notice>
          )}

          {touchMissing && (
            <Notice tone="warning" role="status">
              <NoticeHeadline>{t('devices.y70.touchMissing.title')}</NoticeHeadline>
              <NoticeSecondary>{t('devices.y70.touchMissing.body')}</NoticeSecondary>
            </Notice>
          )}

          <SettingToggle
            label={t('devices.y70.screen')}
            checked={screenOn}
            onChange={onScreenToggle}
            disabled={usbDisconnected}
          />

          <SettingSlider
            editable
            trackFill
            label={t('devices.y70.brightness')}
            schedule={schedule}
            value={brightness}
            min={0}
            max={100}
            onChange={onBrightness}
            onCommit={onBrightness}
            disabled={usbDisconnected}
          />

          <SettingToggle
            label={t('devices.y70.forceOrientation')}
            description={t('devices.y70.forceOrientationHint')}
            checked={forceOrientation}
            onChange={onForceOrientationToggle}
          />

          {!forceOrientation && (
            <OrientationSelectRow value={orientation} onChange={onOrientation} options={orientationOptions} />
          )}

          {compatibilityRendering !== undefined && (
            <SettingToggle
              label={t('devices.y70.compatibilityRendering')}
              description={t('devices.y70.compatibilityRenderingHint')}
              checked={compatibilityRendering}
              onChange={onCompatibilityRenderingToggle}
            />
          )}

          <SettingRow
            label={t('devices.y70.touchRepair')}
            description={t('devices.y70.touchRepairHint')}
          >
            <Button
              type="button"
              tone="neutral"
              size="sm"
              loading={touchRepairBusy}
              disabled={usbDisconnected}
              onClick={() => void handleRepairTouchMapping()}
            >
              {t('devices.y70.touchRepairButton')}
            </Button>
          </SettingRow>

          <TroubleshootingRow page="y70-touch" />

          {!!variant && (
            <SettingRow label={t('devices.y70.variant')}>
              <span className={styles.variantValue}>{variant}</span>
            </SettingRow>
          )}
        </SettingsSection>
      )}

      {showAutoLaunch && (
        <SettingsSection title={t('devices.y70.panel')} boxClassName={styles.deviceSettingsBox}>
          <SettingToggle
            label={t('devices.y70.panelAutoLaunch')}
            description={t('devices.y70.panelAutoLaunchHint')}
            checked={autoLaunch}
            onChange={onAutoLaunchToggle}
          />

          {alwaysOnTop !== undefined && (
            <SettingToggle
              label={t('devices.y70.panelAlwaysOnTop')}
              description={t('devices.y70.panelAlwaysOnTopHint')}
              checked={alwaysOnTop}
              onChange={onAlwaysOnTopToggle}
            />
          )}

          <SettingToggle
            label={t('devices.y70.reserveMonitor')}
            description={t('devices.y70.reserveMonitorHint')}
            checked={reserveMonitor}
            onChange={onReserveMonitorToggle}
          />

          {restrictedMode !== undefined && onRestrictedModeToggle && (
            <SettingToggle
              label={t('devices.y70.restrictedMode')}
              description={t('devices.y70.restrictedModeHint')}
              checked={restrictedMode}
              onChange={onRestrictedModeToggle}
            />
          )}

          {keepCursorOff !== undefined && (
            <SettingToggle
              label={t('devices.y70.keepCursorOff')}
              description={t('devices.y70.keepCursorOffHint')}
              checked={keepCursorOff}
              onChange={onKeepCursorOffToggle}
            />
          )}
        </SettingsSection>
      )}

      <ConfirmModal
        open={touchWizardConfirmOpen}
        title={t('devices.y70.touchRepair.wizardConfirmTitle')}
        message={t('devices.y70.touchRepair.wizardConfirmMessage')}
        confirmLabel={t('devices.y70.touchRepair.wizardConfirmButton')}
        destructive={false}
        onConfirm={() => void handleLaunchTouchWizard()}
        onCancel={() => setTouchWizardConfirmOpen(false)}
      />
    </div>
  );
}
