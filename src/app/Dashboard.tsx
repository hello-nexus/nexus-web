import { useCallback, useEffect, useMemo, useRef, useState, lazy, Suspense } from 'react';
import { createPortal } from 'react-dom';
import classNames from 'classnames';
import { Placeholder } from '../components/views/Placeholder';
import { ErrorBoundary } from '../components/common/ErrorBoundary/ErrorBoundary';
import { AppsView } from '../components/views/AppsView/AppsView';
import { OpenInAppBanner } from '../components/common/OpenInAppBanner/OpenInAppBanner';
import { SettingsView } from '../components/views/SettingsView/SettingsView';
import { ProfilesView } from '../components/views/SettingsView/ProfilesView';
import { AccountView } from '../components/views/SettingsView/Account/AccountView';
import { AccountSignInModal } from '../components/views/SettingsView/Account/AccountSignInModal';
import { ToolsView } from '../components/views/ToolsView';
import { DevicePage } from '../components/views/DevicePage/DevicePage';
// Widget Pages are code-split: the dashboard only loads the immersive view
// when the user navigates into it. Cuts ~500KB off the main bundle so the
// iOS panel (which never renders any Page) doesn't ship them at all.
const CoolingPage = lazy(() => import('../panel/widgets/cooling/CoolingPage').then(m => ({ default: m.CoolingPage })));
const MonitoringPage = lazy(() => import('../panel/widgets/monitoring/MonitoringPage').then(m => ({ default: m.MonitoringPage })));
const DevicesPage = lazy(() => import('../panel/widgets/devices/DevicesPage').then(m => ({ default: m.DevicesPage })));
const LightingPage = lazy(() => import('../panel/widgets/lighting/LightingPage').then(m => ({ default: m.LightingPage })));
const SmartLightsPage = lazy(() => import('../panel/widgets/smart-lights/SmartLightsPage').then(m => ({ default: m.SmartLightsPage })));
const HomeAssistantPage = lazy(() => import('../panel/widgets/home-assistant/HomeAssistantPage').then(m => ({ default: m.HomeAssistantPage })));
const StorePage = lazy(() => import('../components/views/StorePage/StorePage').then(m => ({ default: m.StorePage })));
const CalendarPage = lazy(() => import('../panel/widgets/calendar/page/CalendarPage').then(m => ({ default: m.CalendarPage })));
const RemindersPage = lazy(() => import('../panel/widgets/reminders/page/RemindersPage').then(m => ({ default: m.RemindersPage })));
const ClockPage = lazy(() => import('../panel/widgets/clock/ClockPage').then(m => ({ default: m.ClockPage })));
const WeatherPage = lazy(() => import('../panel/widgets/weather/WeatherPage').then(m => ({ default: m.WeatherPage })));
const SteamPage = lazy(() => import('../panel/widgets/steam/SteamPage').then(m => ({ default: m.SteamPage })));
const GalleryPage = lazy(() => import('../panel/widgets/gallery/page/GalleryPage').then(m => ({ default: m.GalleryPage })));
const ScreentimePage = lazy(() => import('../panel/widgets/screentime/ScreentimePage').then(m => ({ default: m.ScreentimePage })));
const BenchmarkPage = lazy(() => import('../panel/widgets/benchmark/BenchmarkPage').then(m => ({ default: m.BenchmarkPage })));
const DiagnosticsPage = lazy(() => import('../panel/widgets/diagnostics/DiagnosticsPage').then(m => ({ default: m.DiagnosticsPage })));
const FramesPage = lazy(() => import('../panel/widgets/frames/FramesPage').then(m => ({ default: m.FramesPage })));
const BuildPage = lazy(() => import('../components/views/BuildPage/BuildPage').then(m => ({ default: m.BuildPage })));
import { getMarketplaceListing, isMarketplaceType, loadMarketplaceApps, marketplaceIdFromType } from '../widgets/marketplaceRegistry';
import { lookupApp } from '../panel/widgets/registry';
import { useServiceStatus } from '../hooks/useServiceStatus';
import { DESKTOP_OFFLINE_GRACE_MS } from '../lib/serviceLiveness';
import { useServiceState } from '../hooks/useServiceState';
import { useOnboardingStatus } from '../hooks/useOnboardingStatus';
import { useConflictApps } from '../hooks/useConflictApps';
import { completeFeaturesOnboarding, completeLightingOnboarding, completeOnboarding } from '../api/onboarding';
import { dismissNexus2Welcome } from '../api/migration';
import { dismissFanControlImport } from '../api/fancontrol';
import { ConflictOnboardingScreen } from '../components/common/ConflictOnboardingScreen/ConflictOnboardingScreen';
import { useFanControlStatus } from '../hooks/useFanControlStatus';
import { useNexus2WelcomeStatus } from '../hooks/useNexus2WelcomeStatus';
import { useProfiles } from '../hooks/useProfiles';
import { useCloudAccounts } from '../hooks/useCloudAccounts';
import { useSyncStatus } from '../hooks/useSyncStatus';
import { useRoute, type Section } from '../hooks/useRoute';
import { useLastRoute } from '../hooks/useLastRoute';
import { onDeckOpenMonitoring } from '../panel/widgets/deck/deckMonitoringNav';
import { onOpenFramesGame } from '../panel/widgets/frames/framesNav';
import { onOpenMonitoringRange } from '../panel/widgets/monitoring/monitoringRangeNav';
import { onOpenBuild, useBuildFrameHistory } from '../components/views/BuildPage/buildNav';
import { requestBenchmarkStart, takeBenchmarkStartRequest } from '../panel/widgets/benchmark/benchmarkNav';
import { requestOpenDeckEditor } from '../panel/widgets/deck/deckOpenEditorNav';
import { stashPanelEditorTarget } from '../panel/engine/panelEditorLink';
import { getPendingDeckEdit, type PendingDeckEdit } from '../api/streamdeck';
import { useUnifiedDevices, deviceTitle } from '../hooks/useUnifiedDevices';
import { fetchPanelRemoteControlState } from '../api/panel';
import { isLocalhostUnreachable, isRemoteOrigin } from '../api/service';
import { getAssistTransport, isAssistMode, isAssistViewAllowed } from '../api/assistTransport';
import { AssistBanner } from './AssistBanner';
import { Notice } from '../components/common/Notice/Notice';
import { MultiplexContext, useMultiplexConnection, useTopicCallback } from '../hooks/useMultiplexSocket';
import { UiSettingsProvider } from '../hooks/useUiSettings';
import { LightingFeatureSeed } from './LightingFeatureSeed';
import { PillarsReporter } from './PillarsReporter';
import { importStepOffered } from './importStep';
import { usePillarsLatch } from './usePillarsLatch';
import { deriveEarlyGates, deriveOnboardingGates, featuresBackTarget, hyteBackTarget, shouldReopenHyte } from './onboardingGates';
import { useConsumeSkippedOffers } from './useConsumeSkippedOffers';
import { usePageViewed } from './pageViewed';
import { useNexus2NonCoolingContent } from './useNexus2NonCoolingContent';
import { useTranslation } from '../lib/i18n';
import { applyThemeMode, applyAccentColor, cachePreferencesLocally, loadSettings } from '../lib/settings';
import type { Preferences } from '../api/profiles';
import type { Language, ThemeMode } from '../lib/settings';
import { FULLSCREEN_CAPABLE_VIEWS, NAV_ICONS, PORTAL_NAV_KEYS } from './sidebarNav';
import { PageVersionLabel } from './sidebar';
import { TopBar } from './TopBar';
import { resolveSidebarCompact } from './sidebarCompact';
import { PageChromeProvider } from './PageChrome';
import { AppBackdrop } from './AppBackdrop';
import { BackgroundEffects } from './BackgroundEffects';
import { SystemAccentSync } from './SystemAccentSync';
import { SidebarCollapsedSync } from './SidebarCollapsedSync';
import { ResolvedThemeSync } from './ResolvedThemeSync';
import { ServiceGatePage } from './ServiceGatePage';
import { PawnIoGate } from '../components/common/PawnIoGate/PawnIoGate';
import { PAWNIO_PREVIEW_PARAM, previewFor } from '../components/common/PawnIoGate/gateLogic';
import { usePawnIoGate } from './usePawnIoGate';
import { heroForView } from '../components/common/PageHero/PageHero';
import { getSidebarAppMeta } from './sidebarApps';
import { SidebarColumn } from './SidebarColumn';
import { CrossZoneDragProvider } from './CrossZoneDrag';
import { CommandPaletteProvider } from '../search/CommandPaletteProvider';
import { requestSearchScroll } from '../search/scroll';
import { requestCoolingFan } from '../lib/coolingFanIntent';
import { fireSearchSignal } from '../search/signals';
import { useSearchSignal } from '../search/signals';
import { checkHelloGreetingOnce } from '../search/helloGreetingStore';
import { PairPhoneModal } from './PairPhoneModal';
import { announcePairPhoneClosed, onPairPhoneRequest } from './pairPhoneRequest';
import { WelcomeScreen } from '../components/common/WelcomeScreen/WelcomeScreen';
import { FeaturesOnboardingScreen } from '../components/common/FeaturesOnboardingScreen/FeaturesOnboardingScreen';
import { HyteOnboardingScreen } from '../components/common/HyteOnboardingScreen/HyteOnboardingScreen';
import { LightingOnboardingScreen } from '../components/common/LightingOnboardingScreen/LightingOnboardingScreen';
import { ImportOnboardingScreen } from '../components/common/ImportOnboarding/ImportOnboardingScreen';
import { FeatureGate } from '../components/common/FeatureDisabled/FeatureDisabled';
import { UpdateModal } from '../components/common/UpdateModal/UpdateModal';
import { ChannelSwitchModal } from '../components/common/ChannelSwitchModal/ChannelSwitchModal';
import { useChannelSwitchRequests } from '../lib/channelSwitch';
import { getUpdateStatus, type UpdateChannel, type UpdateStatus } from '../api/update';
import { IncomingAssistModal, IncomingPairModal } from './IncomingPairModal';
import { AssistSessionChip } from './AssistSessionChip';
import { useAssistHostStatus } from './assistHostStatus';
import { applyMirroredUiState, publishCustomerUiState, reportCustomerViewing } from './assistUiMirror';
import { describePingTarget, playPingAt, playPingOn, resolvePingTarget } from './assistPing';
import { ToastProvider } from '../components/common/Toast/Toast';
import { TransferToasts } from './TransferToasts';
import { LibraryRestoreNotice } from './LibraryRestoreNotice';
import { MappingAppliedToasts } from './MappingAppliedToasts';
import { AppAutoInstalledToasts } from './AppAutoInstalledToasts';
import { LoadProblemToasts } from './LoadProblemToasts';
import { SyncConflictGate } from './SyncConflictGate';
import { LibraryDecisionGate } from './LibraryDecisionGate';
import { isProfileListStale } from './profilesStale';
import { pendingAccountLabel } from '../components/common/LibraryDecisionDialog/accountLabel';
import { useMonitoringStoreBridge } from './monitoringBridge';
import { isWindowsAppShell, isMacAppShell, postResizeStart, NEXUS_RESIZE_EDGES, type NexusResizeEdge } from './windowActions';
import { useWindowMaximized } from './useWindowMaximized';
import { DEV_TOOLS } from '../lib/devTools';
import { requestLightingEffect } from '../lib/lightingIntent';
import { OFFICIAL_BUILD } from '../lib/officialBuild';
import styles from '../App.module.scss';

const PORTAL_URL = 'https://hellonexus.com';

const WHATS_NEW_SHOWN_KEY = 'nexus.whatsNewShownFor';

// Query param the Windows tray appends when an update balloon is clicked; must
// match BalloonKind.UpdateReady's path in nexus-service TrayIcon.cs.
const OPEN_UPDATE_PARAM = 'openUpdate';
// The conflict-shutdown toast's "Open Settings" button opens the dashboard
// here; a query param is the only way a click reaches an already-open window.
const MANAGE_CONFLICTS_PARAM = 'manageConflicts';
// Longer than useConflictApps' REST seed on a healthy service by a wide margin.
const CONFLICT_SNAPSHOT_TIMEOUT_MS = 5000;

// True only the first time it sees a given version. The service holds
// justUpdatedTo for a fixed window after an update, so a window close+reopen
// inside that window would re-auto-open; persisting the shown version pins the
// auto-open to once per update.
function markWhatsNewShown(version: string): boolean {
  try {
    if (localStorage.getItem(WHATS_NEW_SHOWN_KEY) === version) return false;
    localStorage.setItem(WHATS_NEW_SHOWN_KEY, version);
  } catch { /* localStorage unavailable; fall through and show */ }
  return true;
}

// Auto-opens the modal when justUpdatedTo is set (post-install what's-new view).
function UpdateAutoOpener({ online, onOpen }: {
  online: boolean;
  onOpen: (status: UpdateStatus) => void;
}) {
  const firedRef = useRef(false);

  useEffect(() => {
    if (!online || firedRef.current) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let tries = 0;
    // justUpdatedTo appears once the post-install service finishes starting. A
    // fetch that lands on the pre-swap service returns empty; the service holds
    // the value for 60s, so re-check briefly until it shows rather than latching
    // empty and missing the what's-new view.
    const check = () => {
      if (cancelled || firedRef.current) return;
      getUpdateStatus().then(s => {
        if (cancelled || firedRef.current || !s) return;
        if (s.justUpdatedTo) {
          firedRef.current = true;
          // Auto-open once per update; a reopen within the service's
          // justUpdatedTo hold window must not re-trigger. Manual opens (update
          // icon / "check updates") go through onOpen directly and bypass this.
          if (markWhatsNewShown(s.justUpdatedTo)) onOpen(s);
          return;
        }
        if (++tries < 8) timer = setTimeout(check, 2000);
      });
    };
    check();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [online, onOpen]);

  return null;
}

const DECK_EDIT_SHOWN_KEY = 'nexus.deckEditShownFor';

// True only the first time it sees a given hold token, so a reload within the
// service's pending-edit hold window doesn't re-hijack navigation, and a live
// frame plus the boot-time GET of the same hold open the editor exactly once.
function markDeckEditShown(token: number): boolean {
  try {
    const key = String(token);
    if (localStorage.getItem(DECK_EDIT_SHOWN_KEY) === key) return false;
    localStorage.setItem(DECK_EDIT_SHOWN_KEY, key);
  } catch { /* localStorage unavailable; fall through and open */ }
  return true;
}

// Bridges a blank-key hold-to-edit (StreamDeckConnectionWorker) to this
// surface: the live 'editRequest' frame when the dashboard is already open, and
// a boot-time GET for a hold that fired while it was closed (the same hold's
// OpenApp launched this window). Both dedupe on the hold token.
function DeckEditAutoOpener({ online, onOpen }: {
  online: boolean;
  onOpen: (edit: PendingDeckEdit) => void;
}) {
  const fire = useCallback((edit: PendingDeckEdit) => {
    if (markDeckEditShown(edit.token)) onOpen(edit);
  }, [onOpen]);

  useTopicCallback('streamdeck', online && !isLocalhostUnreachable(), useCallback((data: unknown) => {
    const f = data as { kind?: string; serial?: string; page?: number; folderPath?: number[]; keyIndex?: number; dialIndex?: number; token?: number };
    if (f.kind !== 'editRequest' || !f.serial || typeof f.token !== 'number') return;
    fire({
      serial: f.serial,
      page: typeof f.page === 'number' ? f.page : 0,
      folderPath: Array.isArray(f.folderPath) ? f.folderPath : [],
      keyIndex: typeof f.keyIndex === 'number' ? f.keyIndex : 0,
      ...(typeof f.dialIndex === 'number' ? { dialIndex: f.dialIndex } : {}),
      token: f.token,
    });
  }, [fire]));

  // The service holds the intent until it ages out, and set it before the
  // OpenApp that launched us, so a fetch on connect catches a hold that fired
  // while the app was closed. firedRef latches only after an edit is found, so
  // an online-flip mid-fetch (reconnect while the fresh service is spinning up)
  // re-fetches instead of dropping the cold-start edit.
  const firedRef = useRef(false);
  useEffect(() => {
    if (!online || isLocalhostUnreachable() || firedRef.current) return;
    let cancelled = false;
    getPendingDeckEdit().then(edit => {
      if (cancelled || firedRef.current || !edit) return;
      firedRef.current = true;
      fire(edit);
    });
    return () => { cancelled = true; };
  }, [online, fire]);

  return null;
}

function UpdateModalWithDismiss(props: {
  open: boolean;
  onClose: () => void;
  status: UpdateStatus | null;
  onStatusRefreshed: (s: UpdateStatus) => void;
  startedInstall?: boolean;
}) {
  const { open, onClose, status, onStatusRefreshed, startedInstall } = props;

  return (
    <UpdateModal
      open={open}
      onClose={onClose}
      status={status}
      onStatusRefreshed={onStatusRefreshed}
      startedInstall={startedInstall}
    />
  );
}

// Catches mousedown on a window-edge strip and IPCs the shell, which
// then posts WM_NCLBUTTONDOWN(hitCode) to its own HWND so the OS
// resize-drag loop takes over. Preventing default + stopping prop is
// what keeps the mousedown from racing the page's click handlers.
function ResizeStrip({ className, edge }: { className: string; edge: NexusResizeEdge }) {
  return (
    <div
      className={className}
      aria-hidden
      onMouseDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        postResizeStart(edge);
      }}
    />
  );
}

// Nexus Windows shell only: the top-edge resize strips. The host keeps a native
// invisible resize frame outside the left / right / bottom edges, but the page
// runs to the top edge, so the top band IPCs nexus-overlay to start the native
// resize loop. Portaled to <body> (position: fixed, z-index above --z-modal) so
// they escape .layout's isolated stacking context and stay grabbable above
// modal backdrops. None while maximized: the window cannot resize and the top
// pixel row belongs to the caption buttons, as on native windows.
function WindowResizeStrips() {
  const maximized = useWindowMaximized();
  if (maximized) return null;
  return createPortal(
    <>
      <ResizeStrip className={styles.windowResizeStripTop} edge={NEXUS_RESIZE_EDGES.top} />
      <ResizeStrip className={styles.windowResizeStripTopEdge} edge={NEXUS_RESIZE_EDGES.top} />
      <ResizeStrip className={styles.windowResizeCornerTopLeft} edge={NEXUS_RESIZE_EDGES.topLeft} />
      <ResizeStrip className={styles.windowResizeCornerTopRight} edge={NEXUS_RESIZE_EDGES.topRight} />
    </>,
    document.body,
  );
}

/**
 * Owns the conflicts subscription for the final onboarding gate. Separate from
 * Dashboard because useTopic reads MultiplexContext from ABOVE its component,
 * and Dashboard is what renders that provider - a subscription there receives
 * the null default and never sees a frame, leaving the list frozen at whatever
 * the one-shot REST seed returned.
 */
function ConflictOnboardingGate({
  enabled, armed, done, nexus2Installed, onArm, onSpend, onComplete, onSkipOnboarding, onBack,
}: {
  enabled: boolean;
  armed: boolean;
  done: boolean;
  nexus2Installed: boolean;
  onArm: () => void;
  onSpend: () => void;
  onComplete: () => void;
  onSkipOnboarding: () => void;
  onBack: () => void;
}) {
  const { conflicts, ready } = useConflictApps(enabled);

  useEffect(() => {
    if (armed || done || !enabled || !ready) return;
    // An installed Nexus 2 is offered here even when it is not running: its
    // uninstall is this step's action. Otherwise nothing to show spends the
    // step rather than leaving it armed.
    if (conflicts.length === 0 && !nexus2Installed) onSpend();
    else onArm();
  }, [armed, done, enabled, ready, conflicts.length, nexus2Installed, onArm, onSpend]);

  // The gates behind this one wait on its decision, so a snapshot that never
  // resolves (conflicts read failed) must spend it rather than hold them.
  useEffect(() => {
    if (armed || done || !enabled || ready) return;
    const timer = setTimeout(onSpend, CONFLICT_SNAPSHOT_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [armed, done, enabled, ready, onSpend]);

  return (
    <ConflictOnboardingScreen
      open={armed && !done}
      conflicts={conflicts}
      ready={ready}
      nexus2Installed={nexus2Installed}
      onComplete={onComplete}
      onSkipOnboarding={onSkipOnboarding}
      onBack={onBack}
    />
  );
}

export function Dashboard() {
  const assistMode = __ASSIST_DASHBOARD__ && isAssistMode();
  // Before useRoute: its canonical-path redirect drops the query this reads.
  useState(() => stashPanelEditorTarget(window.location.pathname, window.location.search));
  // Dev-tools only (statically null in distribution builds). Read here, before
  // useRoute, for the same reason as the stash above.
  const [initialPawnIoPreview] = useState(() =>
    DEV_TOOLS ? previewFor(new URLSearchParams(window.location.search).get(PAWNIO_PREVIEW_PARAM)) : null);
  const [pawnIoPreviewDismissed, setPawnIoPreviewDismissed] = useState(false);
  const pawnIoPreview = DEV_TOOLS && !pawnIoPreviewDismissed ? initialPawnIoPreview : null;
  const {
    route, section, view, subtab,
    navigate, setView, setSubtab,
    canGoBack: routeCanGoBack, canGoForward: routeCanGoForward, goBack: routeGoBack, goForward: routeGoForward,
  } = useRoute();
  // While the Build frame can move, the arrows step it: its entries share this session history.
  const buildFrame = useBuildFrameHistory();
  const canGoBack = routeCanGoBack || buildFrame.canGoBack;
  const canGoForward = routeCanGoForward || buildFrame.canGoForward;
  const goBack = useCallback(() => {
    if (buildFrame.canGoBack) window.history.back();
    else routeGoBack();
  }, [buildFrame.canGoBack, routeGoBack]);
  const goForward = useCallback(() => {
    if (buildFrame.canGoForward) window.history.forward();
    else routeGoForward();
  }, [buildFrame.canGoForward, routeGoForward]);
  const status = useServiceStatus(true, DESKTOP_OFFLINE_GRACE_MS);
  const online = status.state === 'online';
  // Never blocks first paint: null until the service positively reports a not-ok driver.
  const pawnIo = usePawnIoGate(online && !isRemoteOrigin && !assistMode);
  // Re-read on every reconnect: a factory reset restarts the service and puts
  // all three flags back to pending under this same page. Counted, not keyed on
  // `online` itself: a read issued while the service is down exhausts its
  // retries and fails open to "completed" over a user who is mid-onboarding.
  const [reconnects, setReconnects] = useState(0);
  const wasOnline = useRef(online);
  useEffect(() => {
    if (online && !wasOnline.current) setReconnects(n => n + 1);
    wasOnline.current = online;
  }, [online]);
  const { status: onboardingStatus, lightingStatus, featuresStatus, featuresReplay, generation: onboardingGeneration, readAt }
    = useOnboardingStatus(reconnects);
  // Flips true once WelcomeScreen posts /onboarding/complete, so a later
  // reconnect (which re-derives onboardingStatus) can't reopen it mid-session.
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);
  const [featuresOnboardingDismissed, setFeaturesOnboardingDismissed] = useState(false);
  const [lightingOnboardingDismissed, setLightingOnboardingDismissed] = useState(false);
  const [hyteStepDismissed, setHyteStepDismissed] = useState(false);
  // Latched by FeaturesOnboardingScreen's onComplete when the user switched
  // Lighting off there. Dashboard's body can't call useUiSettings() itself
  // (it renders the provider), so this is the only way the skip decision
  // reaches the lighting gate below.
  const [lightingFeatureOff, setLightingFeatureOff] = useState(false);
  const markLightingFeatureOff = useCallback(() => setLightingFeatureOff(true), []);
  // A dismissal latch is per-session, so a reset that puts the server flag back
  // to pending has to clear it. Keyed on a NEW read, never on the value: the
  // latch is set the moment a screen completes, while the status this render
  // still holds is the stale pending one that set it.
  const seenOnboardingGeneration = useRef(0);
  // When the newest latch was set. A read that STARTED before that cannot speak
  // to it: the answer was already in flight when the screen completed.
  const latchedAt = useRef(0);
  useEffect(() => {
    if (onboardingGeneration === seenOnboardingGeneration.current) return;
    seenOnboardingGeneration.current = onboardingGeneration;
    if (readAt < latchedAt.current) return;
    if (onboardingStatus === 'pending') setOnboardingDismissed(false);
    if (featuresStatus === 'pending') setFeaturesOnboardingDismissed(false);
    if (shouldReopenHyte({ welcomeStatus: onboardingStatus })) setHyteStepDismissed(false);
    if (lightingStatus === 'pending') setLightingOnboardingDismissed(false);
  }, [onboardingGeneration, readAt, onboardingStatus, featuresStatus, lightingStatus]);

  // Set by any later gate's Back path that targets the welcome screen.
  // Reopens it even when its server flag already completed (e.g. a reload
  // mid-sequence resolved onboardingStatus to 'completed').
  const [welcomeRevisit, setWelcomeRevisit] = useState(false);
  const welcomeOpen = (onboardingStatus === 'pending' || welcomeRevisit) && !onboardingDismissed;
  // First gate after welcome: which functional pillars (lighting/cooling/
  // monitoring/diagnostics) the user wants at all.
  const featuresPending = onboardingStatus !== 'unknown'
    && (onboardingStatus === 'completed' || onboardingDismissed)
    && !welcomeOpen && featuresStatus === 'pending' && !featuresOnboardingDismissed;
  // Fetched on mount alongside onboarding (not deferred) so the handoff from
  // WelcomeScreen to this screen can land in the same render pass.
  const nexus2 = useNexus2WelcomeStatus();
  // Between welcome and features, only while HYTE Nexus 2 is installed right
  // now (`detected`, not the import offer). Features waits on the same read so
  // it never flashes before this step.
  const { hyteStepAvailable, hyteOpen, featuresOpen } = deriveEarlyGates({
    featuresPending,
    featuresReplay,
    nexus2Known: nexus2.status !== 'unknown',
    nexus2Installed: nexus2.payload?.detected === true,
    hyteDismissed: hyteStepDismissed,
  });
  const fanControl = useFanControlStatus();
  const [importDismissed, setImportDismissed] = useState(false);
  // Second gate: a returning Nexus 2 user closes/imports from the old app
  // BEFORE device selection - Nexus 2 holds the very hardware the lighting
  // gate enumerates, so it must be out of the way for that list to be
  // complete.
  // One gate for every app a setup can come from. Runs before device selection:
  // these apps hold the hardware that gate enumerates, and this is where they
  // get closed. Opens on the service's own per-app pending flags, which latch
  // on dismissal, so it is offered once per app and never for an app already
  // dealt with - whether or not that app turned out to have data to import.
  // Decided once per page load (see usePillarsLatch). Unknown only until the
  // preferences read has an outcome; a service that is down for good is an
  // outcome too, so the app is never held blank behind it.
  const serviceDown = status.state === 'offline' || status.state === 'offline-installed';
  const gateEverOpened = useRef(false);
  const { pillars, hydrated: pillarsHydrated, ready: pillarsReady, report: reportPillars } = usePillarsLatch(
    onboardingStatus === 'unknown' || welcomeOpen || hyteOpen || featuresOpen,
    serviceDown,
    gateEverOpened,
  );
  const coolingOn = pillars?.cooling ?? true;
  const nexus2NonCooling = useNexus2NonCoolingContent(pillars !== null && !coolingOn && nexus2.status === 'pending');
  // Only the import gate waits on this answer, not the dashboard.
  const importUndecided = nexus2NonCooling === null;
  const nexus2Offered = nexus2.status === 'pending' && (coolingOn || nexus2NonCooling !== false);
  const fanControlOffered = fanControl.status === 'pending' && coolingOn;
  // FanControl is a cooling import, so with Cooling off it is not offered here (the Cooling page still has it).
  const importOffered = importStepOffered(nexus2.status === 'pending', nexus2NonCooling !== false, fanControl.status === 'pending', coolingOn);
  // Third gate: conflicting apps, before device selection - they hold the
  // hardware that gate enumerates, and this is where they get ended. Opens
  // only when the sequence actually ran (a returning user with nothing
  // pending never sees it) and only when something was detected.
  const [conflictStepDone, setConflictStepDone] = useState(false);
  // Armed once, at the moment the import gate closes, and never re-armed.
  // Keying the modal on "conflicts exist right now" instead would leave the
  // gate live all session: an app launched an hour later would pop it open
  // and, because showDashboard excludes it, unmount the whole dashboard.
  // The screen opens on the latch, not on the live list, so ending the last
  // app from inside it shows the all-clear state instead of vanishing.
  const [conflictStepArmed, setConflictStepArmed] = useState(false);
  // Stable: both sit in the gate's effect deps, and a fresh identity per
  // Dashboard render would restart its snapshot timeout on every push frame.
  const armConflictStep = useCallback(() => setConflictStepArmed(true), []);
  const spendConflictStep = useCallback(() => setConflictStepDone(true), []);
  const ranEarlierGate = onboardingDismissed || featuresOnboardingDismissed || importDismissed;
  // Live from the moment the gates before it close until the step is spent
  // or completed; the gates behind it (and the dashboard) wait on it, so the
  // snapshot read cannot flash them open before the decision.
  // Skips every remaining step at once. Marks the same server flags the
  // screens themselves would, so a reload does not reopen them. Leaves all
  // four feature switches enabled - skip means "stop asking", not "turn
  // things off".
  const skipOnboarding = useCallback(() => {
    // The import gate latches on its own per-app dismiss flags, not on the
    // onboarding ones - without these it reopens on the next launch. Only the
    // apps this run actually offered: these are persistent server flags, so
    // latching one for an app not yet installed consumes its offer for good.
    // Latched only once the server has the flags: the latches are per-session,
    // and a later read that still says pending now reopens the sequence.
    void Promise.allSettled([
      completeOnboarding(),
      completeFeaturesOnboarding(),
      completeLightingOnboarding(),
      ...(nexus2Offered ? [dismissNexus2Welcome()] : []),
      ...(fanControlOffered ? [dismissFanControlImport()] : []),
    ]).then(() => { latchedAt.current = Date.now(); });
    setOnboardingDismissed(true);
    setFeaturesOnboardingDismissed(true);
    setImportDismissed(true);
    setLightingOnboardingDismissed(true);
    setConflictStepDone(true);
    setWelcomeRevisit(false);
  }, [nexus2Offered, fanControlOffered]);

  // 'unknown' renders neither the dashboard nor any onboarding gate (only
  // the app background) so a fresh install never flashes the dashboard
  // chrome while the fast local /onboarding fetch is still in flight. All
  // gates hide the chrome entirely, not just cover it: their surfaces go
  // transparent in the native-glass shell, so covered-but-mounted chrome
  // would show through. Gating on nexus2.status too (not just
  // onboardingStatus) matters for a returning user whose onboarding already
  // completed in a prior session: onboardingStatus resolves near-instantly
  // from a local flag, but the service's Nexus 2 detection ladder is a
  // heavier read - without this the dashboard would flash before
  // Nexus2WelcomeScreen pops in on top of it.
  const { importOpen, conflictStepPending, lightingOnboardingOpen, showDashboard: onboardingShowDashboard, gateOpened } = deriveOnboardingGates({
    stickyReady: pillarsReady,
    liveReady: pillars !== null || serviceDown,
    importUndecided,
    statusKnown: onboardingStatus !== 'unknown',
    nexus2Known: nexus2.status !== 'unknown',
    fanControlKnown: fanControl.status !== 'unknown',
    welcomeOpen,
    featuresOpen: featuresOpen || hyteOpen,
    welcomeDone: onboardingStatus === 'completed' || onboardingDismissed,
    importOffered,
    importDismissed,
    ranEarlierGate,
    conflictStepDone,
    lightingFeatureOff,
    lightingPending: lightingStatus === 'pending',
    lightingDismissed: lightingOnboardingDismissed,
  });
  const showDashboard = assistMode ? true : onboardingShowDashboard;
  // A late server read must never open a gate over a dashboard that is already showing.
  if (gateOpened) gateEverOpened.current = true;
  // An import offer skipped because its pillar is off is consumed when the whole
  // onboarding run is over, so it is never asked again (the Cooling page and
  // the Settings Nexus 2 entry import it on demand).
  useConsumeSkippedOffers({
    runOver: showDashboard,
    decidedFromServer: pillarsHydrated,
    coolingOn,
    fanControlPending: fanControl.status === 'pending',
    nexus2Pending: nexus2.status === 'pending',
    nexus2NonCooling,
  });
  const multiplex = useMultiplexConnection(online);
  const serviceState = useServiceState(online, multiplex);
  const profilesHook = useProfiles(online);
  // No accounts without a credential, so the sync poll below stays off too.
  const cloudAccounts = useCloudAccounts(online && OFFICIAL_BUILD && !assistMode, multiplex);
  // Sync conflicts only exist while a cloud account is signed in; without this
  // gate the 25s poll in useSyncStatus would run forever on every install,
  // signed in or not. useCloudAccounts itself only fetches once per online
  // flip (no poll), so activeAccountId is a safe, non-polling presence signal.
  const syncStatus = useSyncStatus(online && !assistMode && cloudAccounts.activeAccountId != null);
  // A list computed for another account than the signed-in one is hidden until the refetch lands.
  const pendingAccountId = profilesHook.libraryDecisionAccountId ?? syncStatus.libraryDecisionAccountId;
  const libraryPending = pendingAccountId !== null;
  const profilesStale = isProfileListStale(OFFICIAL_BUILD, cloudAccounts.fetched, profilesHook.forAccountId, cloudAccounts.activeAccountId);
  const [libraryDialogOpen, setLibraryDialogOpen] = useState(false);
  const visibleProfiles = useMemo(
    () => (libraryPending || profilesStale ? { ...profilesHook, profiles: [], activeId: '', libraryDecisionAccountId: pendingAccountId } : profilesHook),
    [libraryPending, profilesStale, profilesHook, pendingAccountId],
  );
  const refreshSyncStatus = syncStatus.refresh;
  const refreshProfiles = profilesHook.refresh;
  const subscribeMux = multiplex?.subscribe;
  const unsubscribeMux = multiplex?.unsubscribe;
  useEffect(() => {
    if (!online || !subscribeMux || !unsubscribeMux) return;
    const onAccountsChanged = () => { void refreshSyncStatus(); void refreshProfiles(); };
    subscribeMux('cloud/accounts', onAccountsChanged);
    return () => unsubscribeMux('cloud/accounts', onAccountsChanged);
  }, [online, subscribeMux, unsubscribeMux, refreshSyncStatus, refreshProfiles]);
  // Resolves the active device's top-bar title on /system/device/<key>, and
  // lists the panels a fresh Marketplace widget can be placed on.
  const unifiedDevices = useUnifiedDevices(online);
  // DevicePage's own list can hold a device this one missed (a lost panel/device push).
  const [devicePageTitle, setDevicePageTitle] = useState<{ key: string; title: string | undefined }>();
  const onDeviceTitle = useCallback((key: string, title: string | undefined) => setDevicePageTitle({ key, title }), []);
  const { t, setLanguage } = useTranslation();

  // Always-on monitoring: subscribe to composite frame + screentime at app
  // level so the store keeps accumulating (sparklines / history) across tab
  // switches. Backend drops cadence to 2 s by default.
  useMonitoringStoreBridge(multiplex);

  // The UiSettingsProvider below owns the server-preferences hydrate + cache +
  // theme/accent apply - the single source of truth for all three.

  const handlePreferencesChanged = useCallback((prefs: Preferences) => {
    applyThemeMode(prefs.theme.themeMode as ThemeMode);
    applyAccentColor(prefs.theme.accentColor);
    if (prefs.theme.language) setLanguage(prefs.theme.language as Language);
    cachePreferencesLocally({
      language: prefs.theme.language,
      themeMode: prefs.theme.themeMode,
      accentColor: prefs.theme.accentColor,
      customAccentColor: prefs.theme.customAccentColor,
      showConflictAlerts: prefs.ui?.showConflictAlerts,
      monitoringDetailedCollapsed: prefs.monitoring?.detailedCollapsed,
      showMacStatusBarIcon: prefs.monitoring?.showMacStatusBarIcon,
      showWindowsTrayIcon: prefs.monitoring?.showWindowsTrayIcon,
      pinnedSidebarApps: prefs.ui?.pinnedSidebarApps,
      sidebarAppOrder: prefs.ui?.sidebarAppOrder,
    });
  }, [setLanguage]);

  const handleNavigateSettings = useCallback(() => {
    navigate('system', 'settings');
  }, [navigate]);

  const handleManageConflictApps = useCallback(() => {
    navigate('system', 'settings', 'general');
    // Fired after navigating: the signal is held until General mounts and
    // subscribes, which is what opens the modal.
    requestSearchScroll('set-conflict-apps');
    fireSearchSignal('conflict-apps');
  }, [navigate]);

  // Bridges a monitoring deck tile's `press: 'monitoringPage'` (deckExecutor
  // has no router access) to this surface's in-app Monitoring page.
  useEffect(() => onDeckOpenMonitoring(() => navigate('system', 'monitoring')), [navigate]);
  useEffect(() => onOpenFramesGame(gameKey => navigate('system', 'frames', gameKey)), [navigate]);
  useEffect(() => onOpenMonitoringRange(() => navigate('system', 'monitoring', 'cpu')), [navigate]);
  useEffect(() => onOpenBuild(path => navigate('system', 'build', path)), [navigate]);

  // Navigate to the held deck's editor and hand the target to the (possibly
  // about-to-mount) device page, which selects the held key.
  const handleOpenDeckEditor = useCallback((edit: PendingDeckEdit) => {
    navigate('system', 'device', `streamdeck:${edit.serial}`);
    requestOpenDeckEditor({ serial: edit.serial, page: edit.page, folderPath: edit.folderPath, keyIndex: edit.keyIndex, dialIndex: edit.dialIndex });
  }, [navigate]);

  // The profile dropdown's "Manage profiles" lands on the standalone Profiles
  // page, not Settings.
  const handleManageProfiles = useCallback(() => {
    navigate('system', 'profiles');
  }, [navigate]);

  // The profile dropdown's account entry lands on the standalone Account page, not Settings.
  const [accountSignInOpen, setAccountSignInOpen] = useState(false);
  const handleNavigateAccount = useCallback(() => {
    if (cloudAccounts.activeAccount == null) {
      setAccountSignInOpen(true);
      return;
    }
    navigate('system', 'account');
  }, [cloudAccounts.activeAccount, navigate]);
  // Refresh before navigating, or the Account page mounts signed-out for one round trip.
  const handleAccountSignedIn = useCallback(async () => {
    setAccountSignInOpen(false);
    await cloudAccounts.refresh();
    navigate('system', 'account');
  }, [cloudAccounts, navigate]);

  // The "..." overflow menu's "Dev tools" entry opens the standalone developer
  // diagnostics page.
  const handleNavigateTools = useCallback(() => {
    navigate('system', 'tools');
  }, [navigate]);

  const handleServiceNavChange = useCallback((key: string) => {
    if (section === 'system') {
      setView(key);
    } else {
      navigate('system', key);
    }
  }, [section, setView, navigate]);

  const handlePortalNavChange = useCallback((key: string) => {
    navigate(key as Section);
  }, [navigate]);

  // Portal entries (Benchmark).
  // Service build: external <a> to hellonexus.com (new tab).
  // Full build: in-app navigate (entries are real SPA routes on hellonexus.com).
  const portalNav = PORTAL_NAV_KEYS.map(key => ({
    key,
    label: t(`nav.section.${key}`),
    icon: NAV_ICONS[key],
    ...(__SERVICE_BUILD__ ? { href: `${PORTAL_URL}/${key}` } : {}),
  }));

  // Active view within the system section
  const activeView = view || 'dashboard';

  // A Start benchmark request belongs to the navigation that made it: a route
  // that settles anywhere but Benchmark drops it, so a later visit never starts a run.
  useEffect(() => {
    if (activeView !== 'benchmark') takeBenchmarkStartRequest();
  }, [activeView, subtab]);

  // In service build the sidebar is only meaningful on /system (the
  // PORTAL entries open hellonexus.com in a new tab and never change `section`
  // locally). In the full build sidebar must render on every section so users
  // landing on a portal entry still have nav.
  const hasSidebar = !__SERVICE_BUILD__ || section === 'system';
  const serviceNavActive = section === 'system' ? activeView : '';
  const portalNavActive = section !== 'system' ? section : '';

  // Focus mode: full-width, chrome-stripped view of a single focus-capable
  // page (see FULLSCREEN_CAPABLE_VIEWS). fullscreenCapable re-derives every render from
  // the active route; fullscreenActive (not the raw fullscreen state) is what every
  // layout consumer below reads, so a route change that leaves a capable page
  // drops the full-width layout in the SAME commit instead of one render
  // later - a navigate() that bypasses the (now-hidden) TopBar entirely, e.g.
  // the command palette shortcut, would otherwise paint one frame of the new
  // page under the old page's full-width chrome. The effect then clears the
  // underlying fullscreen state so Focus doesn't silently resume if the user
  // later returns to a capable page.
  const fullscreenCapable = section === 'system' && FULLSCREEN_CAPABLE_VIEWS.has(activeView);
  const [fullscreen, setFullscreen] = useState(false);
  const fullscreenActive = fullscreen && fullscreenCapable;
  useEffect(() => {
    if (!fullscreenCapable && fullscreen) setFullscreen(false);
  }, [fullscreenCapable, fullscreen]);
  const toggleFocusMode = useCallback(() => setFullscreen(f => !f), []);
  const restoreFullscreen = useCallback(() => setFullscreen(true), []);
  // Reopening the window lands where it was left, fullscreen included; a
  // service start clears it.
  const restoreSettled = useLastRoute(
    view ? `/${section}/${view}${subtab ? `/${subtab}` : ''}` : '',
    navigate,
    online,
    fullscreenActive,
    restoreFullscreen,
  );
  // Reported only once the service is reachable and the last-page restore has
  // settled, so the first report is the page the user actually lands on.
  usePageViewed(online && !assistMode && restoreSettled ? activeView : '');

  // Page name shown in the top-bar search pill. Portal sections use their
  // nav.section label; inside /system the active view resolves through the
  // sidebar app meta (Dashboard, Lighting, Cooling, ...), with the device and
  // settings views special-cased since they aren't pinnable apps.
  const titleFor = (section: string, activeView: string, subtab: string | null | undefined): string => {
    if (section !== 'system') return t(`nav.section.${section}`);
    if (activeView === 'settings') return t('settings.title');
    if (activeView === 'profiles') return t('settings.tab.profiles');
    if (activeView === 'account') return t('account.title');
    if (activeView === 'tools') return t('settings.tab.tools');
    // Gated views keep their own title on the Placeholder a release build
    // renders, rather than falling through to the generic "Apps" label.
    if (activeView === 'store') return t('apps.tabs.store');
    if (activeView === 'build') return t('panel.widget.build');
    // A specific device page shows the device's own name; the all-devices
    // landing keeps the generic "Devices" label.
    if (activeView === 'device') {
      const shown = devicePageTitle?.key === subtab ? devicePageTitle?.title : undefined;
      return shown ?? deviceTitle(unifiedDevices.unified, subtab) ?? t('sidebar.section.devices');
    }
    if (activeView === 'devices') return t('sidebar.section.devices');
    // A marketplace (SDK) widget's page: the top bar shows the widget's name.
    if (activeView && isMarketplaceType(activeView)) {
      const id = marketplaceIdFromType(activeView);
      const name = id ? getMarketplaceListing(id)?.name : undefined;
      if (name) return name;
    }
    const meta = getSidebarAppMeta(activeView);
    return meta ? t(meta.i18nKey) : t('sidebar.section.apps');
  };
  const pageTitle = titleFor(section, activeView, subtab);
  const currentPath = view ? `/${section}/${view}${subtab ? `/${subtab}` : ''}` : `/${section}`;

  // Remote Assist: both dashboards show one shared page. Whoever navigates
  // reports it; the other side follows. syncedPathRef holds the last page
  // either side agreed on, so a followed navigation is not reported back.
  const assistHost = useAssistHostStatus();
  const hostActive = assistHost?.state === 'active_connected';
  const syncedPathRef = useRef<string | null>(null);
  const syncSeqRef = useRef(-1);
  const currentPathRef = useRef(currentPath);
  currentPathRef.current = currentPath;
  const openSyncedPath = useCallback((path: string) => {
    const [, sec, v, sub] = path.split('/');
    if (sec !== 'system') return;
    syncedPathRef.current = path;
    navigate('system', v || null, sub || null);
  }, [navigate]);
  // Rep: poll the shared page and the customer's UI state.
  useEffect(() => {
    if (!assistMode) return;
    const transport = getAssistTransport();
    if (!transport) return;
    let stopped = false;
    let uiSeq = -1;
    let timer = 0;
    const tick = async () => {
      try {
        const res = await transport.requestView({ method: 'GET', path: `/assist/support/sync?uiSeq=${uiSeq}` });
        if (!stopped && res.status === 200) {
          const sync = JSON.parse(res.body) as { path?: string | null; seq: number; origin: string; ui?: string | null; uiSeq: number };
          if (sync.ui) applyMirroredUiState(sync.ui);
          uiSeq = sync.uiSeq;
          if (sync.seq !== syncSeqRef.current) {
            syncSeqRef.current = sync.seq;
            if (sync.path && sync.origin === 'customer' && sync.path !== currentPathRef.current) openSyncedPath(sync.path);
          }
        }
      } catch { /* next tick retries */ }
      if (!stopped) timer = window.setTimeout(() => void tick(), 700);
    };
    void tick();
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [assistMode, openSyncedPath]);
  // Customer: follow the rep's navigation from the status poll.
  useEffect(() => {
    if (assistMode || !hostActive || !assistHost) return;
    const seq = assistHost.viewingSeq ?? 0;
    if (seq === syncSeqRef.current) return;
    syncSeqRef.current = seq;
    const path = assistHost.viewingPath;
    if (path && assistHost.viewingOrigin === 'rep' && path !== currentPathRef.current) openSyncedPath(path);
  }, [assistMode, hostActive, assistHost, openSyncedPath]);
  // Either side: report a navigation the user made here.
  const reportActive = assistMode || hostActive;
  useEffect(() => {
    if (!reportActive) { syncedPathRef.current = null; return; }
    if (syncedPathRef.current === currentPath) return;
    syncedPathRef.current = currentPath;
    if (assistMode) {
      void getAssistTransport()?.requestView({ method: 'GET', path: `/assist/support/viewing?path=${encodeURIComponent(currentPath)}` }).catch(() => {});
    } else {
      void reportCustomerViewing(currentPath);
    }
  }, [reportActive, assistMode, currentPath]);
  // Customer: publish browser-local UI state so the rep's dashboard matches.
  useEffect(() => {
    if (assistMode || !hostActive) return;
    const push = () => void publishCustomerUiState();
    push();
    const id = window.setInterval(push, 2000);
    return () => window.clearInterval(id);
  }, [assistMode, hostActive]);
  // Rep: Alt+click, or Alt+P over the pointer, pings an element on the customer's screen.
  useEffect(() => {
    if (!assistMode) return;
    let last = { x: 0, y: 0 };
    const send = (el: Element, cx: number, cy: number) => {
      const r = el.getBoundingClientRect();
      const x = r.width > 0 ? Math.min(1, Math.max(0, (cx - r.left) / r.width)) : 0.5;
      const y = r.height > 0 ? Math.min(1, Math.max(0, (cy - r.top) / r.height)) : 0.5;
      playPingAt(cx, cy);
      const target = encodeURIComponent(describePingTarget(el));
      void getAssistTransport()?.requestView({ method: 'GET', path: `/assist/support/ping?target=${target}&x=${x.toFixed(3)}&y=${y.toFixed(3)}` }).catch(() => {});
    };
    const onMove = (e: PointerEvent) => { last = { x: e.clientX, y: e.clientY }; };
    const onDown = (e: MouseEvent) => { if (e.altKey) { e.preventDefault(); e.stopPropagation(); } };
    const onClick = (e: MouseEvent) => {
      if (!e.altKey || !(e.target instanceof Element)) return;
      e.preventDefault();
      e.stopPropagation();
      send(e.target, e.clientX, e.clientY);
    };
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.code !== 'KeyP') return;
      const el = document.elementFromPoint(last.x, last.y);
      if (!el) return;
      e.preventDefault();
      e.stopPropagation();
      send(el, last.x, last.y);
    };
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('click', onClick, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('click', onClick, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [assistMode]);
  // Customer: pulse the element the rep pinged. A follow navigation may still
  // be rendering, so retry briefly until the full path resolves.
  const repPing = assistHost?.state === 'active_connected' ? assistHost.ping ?? null : null;
  const pingSeqRef = useRef(0);
  useEffect(() => {
    if (!repPing || repPing.seq === pingSeqRef.current) return;
    pingSeqRef.current = repPing.seq;
    let tries = 0;
    const attempt = () => {
      const hit = resolvePingTarget(repPing.target);
      if ((!hit || !hit.exact) && ++tries < 10) { window.setTimeout(attempt, 100); return; }
      if (hit) playPingOn(hit.el, hit.exact ? repPing.x : 0.5, hit.exact ? repPing.y : 0.5);
    };
    attempt();
  }, [repPing]);
  // null = auto (follow viewport), true = user-collapsed; false acts as null.
  // Seeded from the local settings cache so a reload doesn't flash expanded
  // before SidebarCollapsedSync restores the server value.
  const [manualOverride, setManualOverride] = useState<boolean | null>(
    () => (loadSettings().general.sidebarCollapsed ? true : null),
  );
  // A stored false only clears a user-collapse.
  const restoreSidebarCollapsed = useCallback((collapsed: boolean) => {
    setManualOverride(prev => (collapsed ? true : prev === true ? null : prev));
  }, []);
  const [pairPhoneOpen, setPairPhoneOpen] = useState(false);
  useEffect(() => onPairPhoneRequest(() => setPairPhoneOpen(true)), []);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);
  const [startedInstall, setStartedInstall] = useState(false);
  const [channelSwitchTarget, setChannelSwitchTarget] = useState<UpdateChannel | null>(null);
  useChannelSwitchRequests(useCallback((channel: UpdateChannel) => setChannelSwitchTarget(prev => prev ?? channel), []));
  // Pair Remote killswitch state. Optimistic default of true matches the
  // service default so the dot color does not flicker before the first fetch.
  const [remoteControlEnabled, setRemoteControlEnabled] = useState(true);

  // Mark <body> when running inside the Windows-app shell so portaled
  // chrome (modals, popovers) can reserve the top-right 138px caption-
  // button gutter without each consumer re-detecting the shell.
  useEffect(() => {
    document.body.classList.toggle('nexus-shell-windows-app', isWindowsAppShell());
    // Mark <html> for the macOS shell so its top chrome can inset below the
    // native traffic lights.
    document.documentElement.classList.toggle('nexus-shell-mac-app', isMacAppShell());
    // Mark <html> for any shell with a native behind-window frosted material
    // (macOS + Windows) so glass mode drops the opaque backdrop and lets it
    // show through.
    document.documentElement.classList.toggle('nexus-shell-native-glass', isMacAppShell() || isWindowsAppShell());
  }, []);
  // Idle-time prefetch of the four most-used Page chunks (cooling, lighting,
  // monitoring, devices) plus the shared registry chunk they pull in. Fires
  // once after first render so navigation finds them warmed. Lives here, not
  // PanelEntrypoint.tsx, so the panel/iPhone (where Pages aren't reachable)
  // never downloads them.
  useEffect(() => {
    const preload = () => {
      void import('../panel/widgets/cooling/CoolingPage');
      void import('../panel/widgets/lighting/LightingPage');
      void import('../panel/widgets/monitoring/MonitoringPage');
      void import('../panel/widgets/devices/DevicesPage');
    };
    if (typeof window.requestIdleCallback === 'function') {
      // timeout: run within 2 s even if the main thread stays busy, since
      // idle-callback can otherwise be deferred indefinitely on a slow box.
      const id = window.requestIdleCallback(preload, { timeout: 2000 });
      return () => window.cancelIdleCallback?.(id);
    }
    // Safari + older WebView2 lack requestIdleCallback; fall back to a
    // post-interactive timeout that's still well past first paint.
    const t = window.setTimeout(preload, 1500);
    return () => window.clearTimeout(t);
  }, []);
  useEffect(() => {
    if (!online || assistMode) return;
    let cancelled = false;
    const load = () => {
      void fetchPanelRemoteControlState().then(result => {
        if (cancelled || !result) return;
        setRemoteControlEnabled(result.enabled);
      });
    };
    load();
    // Re-poll so the sidebar dot tracks the killswitch when another desktop
    // window flips it. 10 s; the modal is the high-frequency surface.
    const timer = window.setInterval(load, 10_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [online, assistMode]);
  // One-time boot greeting for the top search bar: fetches the service's
  // boot id once online and queues a greeting if this OS boot hasn't been
  // greeted yet (checkHelloGreetingOnce no-ops after its first call).
  useEffect(() => {
    if (online && !assistMode) void checkHelloGreetingOnce();
  }, [online, assistMode]);
  // Auto-collapse threshold. Stays above the OS-enforced min window
  // width (1000px - see MinClientWidth in nexus-overlay's DashboardWindow.cs)
  // so the sidebar still collapses before the user hits the hard floor;
  // otherwise the user would never see auto-collapse fire on the
  // Windows --app shell. Keep the matchMedia query and the useState
  // seed value in lockstep.
  const [viewportNarrow, setViewportNarrow] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(max-width: 1199px)').matches,
  );
  useEffect(() => {
    const mql = window.matchMedia('(max-width: 1199px)');
    const handler = (e: MediaQueryListEvent) => setViewportNarrow(e.matches);
    mql.addEventListener('change', handler);
    return () => mql.removeEventListener('change', handler);
  }, []);
  const sidebarCompact = resolveSidebarCompact(manualOverride, viewportNarrow);
  const compact = hasSidebar && sidebarCompact;

  // Nothing opens the normal update modal over a running channel switch.
  const channelSwitchActiveRef = useRef(false);
  channelSwitchActiveRef.current = channelSwitchTarget !== null;

  const handleUpdateOpen = useCallback(async (preloaded?: UpdateStatus) => {
    if (channelSwitchActiveRef.current) return;
    setStartedInstall(false);
    if (preloaded) {
      setUpdateStatus(preloaded);
      setUpdateModalOpen(true);
    } else {
      const s = await getUpdateStatus();
      if (s) setUpdateStatus(s);
      setUpdateModalOpen(true);
    }
  }, []);

  const handleInstall = useCallback(async () => {
    if (channelSwitchActiveRef.current) return;
    const s = await getUpdateStatus();
    if (s) setUpdateStatus(s);
    setStartedInstall(true);
    setUpdateModalOpen(true);
  }, []);

  // Search's "Check for updates" entry opens the modal this component owns
  // (the modal auto-checks on open).
  useSearchSignal('update-modal', useCallback(() => { void handleUpdateOpen(); }, [handleUpdateOpen]));

  // The tray sends an update balloon click here as /?openUpdate=1, which is the
  // only way a click reaches an already-open window. Read during render, not in
  // an effect: useRoute's initial redirect rewrites the address without the
  // query, and its effect is registered first, so by then the param is gone.
  const [openUpdateRequested] = useState(() => {
    if (!OFFICIAL_BUILD) return false;
    try { return new URLSearchParams(window.location.search).has(OPEN_UPDATE_PARAM); }
    catch { return false; }
  });
  const openUpdateParamRef = useRef(false);
  useEffect(() => {
    if (!openUpdateRequested || openUpdateParamRef.current) return;
    openUpdateParamRef.current = true;
    // Survives that redirect when the landing path is already canonical, so a
    // reload would otherwise reopen the modal. history.state carries useRoute's
    // navigation index and must be preserved.
    const url = new URL(window.location.href);
    if (url.searchParams.has(OPEN_UPDATE_PARAM)) {
      url.searchParams.delete(OPEN_UPDATE_PARAM);
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    }
    void handleUpdateOpen();
  }, [openUpdateRequested, handleUpdateOpen]);

  // Same read-during-render reason as openUpdate above: useRoute's initial
  // redirect strips the query before any effect runs.
  const [manageConflictsRequested] = useState(() => {
    try { return new URLSearchParams(window.location.search).has(MANAGE_CONFLICTS_PARAM); }
    catch { return false; }
  });
  const manageConflictsParamRef = useRef(false);
  useEffect(() => {
    if (!manageConflictsRequested || manageConflictsParamRef.current) return;
    manageConflictsParamRef.current = true;
    const url = new URL(window.location.href);
    if (url.searchParams.has(MANAGE_CONFLICTS_PARAM)) {
      url.searchParams.delete(MANAGE_CONFLICTS_PARAM);
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    }
    handleManageConflictApps();
  }, [manageConflictsRequested, handleManageConflictApps]);

  // Bump on every offline -> online transition so the profile dropdown
  // remounts and replays its fade-in once.
  const wasOnlineRef = useRef(online);
  const [connectEpoch, setConnectEpoch] = useState(0);
  useEffect(() => {
    if (online && !wasOnlineRef.current) {
      setConnectEpoch(n => n + 1);
    }
    wasOnlineRef.current = online;
  }, [online]);

  // Prime the marketplace widget cache once the service is reachable so the
  // panel registry can resolve `app:<id>` widgets on first reconcile.
  useEffect(() => {
    if (!online) return;
    void loadMarketplaceApps();
  }, [online]);

  // ── Render main content based on section + view ────────────────────────
  const renderContent = () => {
    switch (section) {
      case 'system':
        return renderSystemView();
      default:
        return <Placeholder title={section} />;
    }
  };

  const renderSystemView = () => {
    if (assistMode) {
      if (activeView && isMarketplaceType(activeView)) {
        const id = marketplaceIdFromType(activeView) ?? activeView;
        const name = getMarketplaceListing(id)?.name ?? id;
        return (
          <div data-testid="assist-sdk-placeholder">
            <Notice tone="info" role="status">
              {t('assist.dashboard.sdkAppDisabled', { name })}
            </Notice>
          </div>
        );
      }
      if (!isAssistViewAllowed(activeView)) {
        return (
          <div data-testid="assist-route-blocked">
            <Notice tone="info" role="status">
              {t('assist.dashboard.routeUnavailable')}
            </Notice>
          </div>
        );
      }
    }
    switch (activeView) {
      case 'dashboard':  return (
        <AppsView
          serviceOnline={online}
          connectionState={status.state}
          onSectionNavigate={(target, payload) => {
            // The devices widget passes payload.deviceKey when a tile is tapped;
            // route directly into that device's page instead of the all-devices
            // landing.
            if (target === 'devices' && payload?.deviceKey) {
              navigate('system', 'device', payload.deviceKey);
              return;
            }
            if (payload?.tab) {
              navigate('system', target, payload.tab);
              return;
            }
            setView(target);
          }}
        />
      );
      case 'monitoring': return <FeatureGate feature="monitoring"><MonitoringPage serviceOnline={online} connectionState={status.state} tab={subtab} onTabChange={setSubtab} /></FeatureGate>;
      case 'screentime': return <ScreentimePage serviceOnline={online} connectionState={status.state} tab={subtab} onTabChange={setSubtab} />;
      case 'benchmark':  return <BenchmarkPage serviceOnline={online} connectionState={status.state} tab={subtab} onTabChange={setSubtab} />;
      case 'lighting':   return <FeatureGate feature="lighting"><LightingPage serviceOnline={online} serviceState={serviceState} accountUsername={cloudAccounts.activeAccount?.username ?? null} connectionState={status.state} activeProfileId={profilesHook.activeId} onRefreshProfiles={profilesHook.refresh} platform={status.ping?.platform ?? ''} onSectionNavigate={(target, payload) => {
        // The LED-map hub composition panel deep-links to a device page.
        if (target === 'device' && payload?.deviceKey) {
          navigate('system', 'device', payload.deviceKey);
          if (payload.scrollAnchors) requestSearchScroll(payload.scrollAnchors);
          return;
        }
        // The canvas GPU notice deep-links to the render-GPU picker.
        if (target === 'settings' && payload?.settingsTab) {
          navigate('system', 'settings', payload.settingsTab);
          if (payload.settingsAnchor) requestSearchScroll(payload.settingsAnchor);
          return;
        }
        // Unsized OpenRGB headers deep-link to the Devices page's Available tab.
        if (target === 'devices' && payload?.tab) { navigate('system', 'devices', payload.tab); return; }
        // The Studio links a just-published effect's Marketplace page.
        if (target === 'store' && payload?.tab) { navigate('system', 'store', payload.tab); return; }
        setView(target);
      }} /></FeatureGate>;
      case 'smart-lights': return <SmartLightsPage onSectionNavigate={(target) => setView(target)} />;
      case 'home-assistant': return <HomeAssistantPage tab={subtab} onTabChange={setSubtab} />;
      case 'cooling':    return <FeatureGate feature="cooling"><CoolingPage serviceOnline={online} serviceState={serviceState} connectionState={status.state} activeProfileId={profilesHook.activeId} platform={status.ping?.platform ?? ''} /></FeatureGate>;
      case 'devices':    return (
        <DevicesPage
          serviceOnline={online}
          connectionState={status.state}
          onDeviceSelect={k => navigate('system', 'device', k)}
          tab={subtab}
          onTabChange={setSubtab}
          onOpenLighting={() => navigate('system', 'lighting')}
        />
      );
      case 'device':     return (
        <DevicePage
          deviceKey={subtab ?? ''}
          serviceOnline={online}
          connectionState={status.state}
          platform={status.ping?.platform}
          onTitleChange={onDeviceTitle}
          onOpenFirmware={() => navigate('system', 'devices', 'firmware')}
          onSectionNavigate={(target, payload) => {
            if (target === 'device' && payload?.deviceKey) { navigate('system', 'device', payload.deviceKey); return; }
            setView(target);
            if (payload?.coolingFanId) requestCoolingFan(payload.coolingFanId);
            if (payload?.scrollAnchors) requestSearchScroll(payload.scrollAnchors);
          }}
        />
      );
      case 'diagnostics': return <FeatureGate feature="diagnostics"><DiagnosticsPage serviceOnline={online} connectionState={status.state} platform={status.ping?.platform ?? ''} tab={subtab} navKey={route} onTabChange={setSubtab} onOpenCooling={() => navigate('system', 'cooling')} onOpenCoolingFan={id => { requestCoolingFan(id); navigate('system', 'cooling'); }} /></FeatureGate>;
      case 'frames':      return <FramesPage tab={subtab} onTabChange={setSubtab} />;
      case 'store':      return <StorePage tab={subtab} onTabChange={setSubtab} accounts={cloudAccounts} devices={unifiedDevices.unified} onOpenInLighting={key => { requestLightingEffect(key); navigate('system', 'lighting'); }} />;
      case 'build':      return <BuildPage path={subtab} onOpenBenchmark={() => { requestBenchmarkStart(); navigate('system', 'benchmark', 'run'); }} onOpenLighting={() => navigate('system', 'lighting')} onOpenCooling={() => navigate('system', 'cooling')} platform={status.ping?.platform ?? ''} />;
      case 'calendar':   return <CalendarPage tab={subtab} onTabChange={setSubtab} />;
      case 'reminders':  return <RemindersPage tab={subtab} onTabChange={setSubtab} />;
      case 'clock':      return <ClockPage />;
      case 'weather':    return <WeatherPage tab={subtab ?? undefined} />;
      case 'steam':      return <SteamPage />;
      case 'gallery':    return <GalleryPage />;
      case 'settings':   return <SettingsView serviceOnline={online} connectionState={status.state} platform={status.ping?.platform ?? ''} tab={subtab} onTabChange={setSubtab} onOpenDeckEditor={target => handleOpenDeckEditor({ ...target, token: 0 })} onOpenDevices={() => navigate('system', 'devices')} />;
      case 'profiles':   return <ProfilesView serviceOnline={online} connectionState={status.state} profiles={visibleProfiles} tab={subtab} onTabChange={setSubtab} />;
      case 'account':    return OFFICIAL_BUILD ? <AccountView serviceOnline={online} connectionState={status.state} accounts={cloudAccounts} tab={subtab} onTabChange={setSubtab} onOpenStoreApp={appId => navigate('system', 'store', appId)} onOpenStoreEffect={id => navigate('system', 'store', `effects/${id}`)} /> : <Placeholder title={activeView} />;
      case 'tools':      return DEV_TOOLS ? <ToolsView serviceOnline={online} connectionState={status.state} /> : <Placeholder title={activeView} />;
      default: {
        // Page-capable marketplace (SDK) widget: render its bundle's page surface
        // as a section view (e.g. the clock's world map). The synthetic manifest
        // supplies SdkMarketplacePage as its Page.
        if (activeView && isMarketplaceType(activeView)) {
          const MarketplacePage = lookupApp(activeView)?.Page;
          if (MarketplacePage) return <MarketplacePage type={activeView} />;
        }
        return <Placeholder title={activeView} />;
      }
    }
  };

  // Public website (my.hellonexus.com) render gate. To avoid flashing the
  // dashboard's pre-connection chrome, never render the layout here until the
  // connection state is known:
  //   checking → blank themed frame (we don't yet know gate vs app)
  //   offline / offline-installed → launch / download gate (no local Nexus reachable)
  //   online → fall through to the real dashboard below
  // On the bundled local app (localhost / --app shell, isServedFromService) this
  // whole block is skipped: it shows its normal connecting / "service required"
  // UI.
  if (pawnIoPreview) {
    return (
      <PawnIoGate
        status={pawnIoPreview.status}
        initialPhase={pawnIoPreview.phase}
        initialRestarting={pawnIoPreview.restarting}
        preview
        onStatus={() => undefined}
        onFixed={() => undefined}
        onContinue={() => {
          const params = new URLSearchParams(window.location.search);
          params.delete(PAWNIO_PREVIEW_PARAM);
          const query = params.toString();
          window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
          setPawnIoPreviewDismissed(true);
        }}
      />
    );
  }

  // The driver gate replaces the whole app, with no sidebar or dashboard behind it.
  if (online && pawnIo.show && pawnIo.status) {
    return (
      <PawnIoGate
        status={pawnIo.status}
        onStatus={pawnIo.setStatus}
        onFixed={pawnIo.onFixed}
        onContinue={pawnIo.onContinue}
      />
    );
  }

  if (!assistMode && isRemoteOrigin && status.state !== 'online') {
    return status.state === 'checking'
      ? <div style={{ minHeight: '100dvh', background: 'var(--backdrop-base)' }} />
      : <ServiceGatePage state={status.state} page={heroForView(activeView)} />;
  }

  return (
    <MultiplexContext.Provider value={multiplex}>
      <UiSettingsProvider
        serviceOnline={online}
        activeProfileId={profilesHook.activeId}
      >
      <CrossZoneDragProvider>
      <CommandPaletteProvider navigate={navigate} onPairPhone={assistMode ? () => {} : () => setPairPhoneOpen(true)}>
      <ToastProvider>
      <PageChromeProvider fullscreen={fullscreenActive}>
      <div className={classNames(styles.layout, {
        [styles.layoutCompact]: compact,
        [styles.layoutWindowsApp]: isWindowsAppShell(),
        [styles.layoutFullscreen]: fullscreenActive,
      })}>
        <AppBackdrop />
        <BackgroundEffects />
        <SystemAccentSync />
        <SidebarCollapsedSync onChange={restoreSidebarCollapsed} />
        <ResolvedThemeSync />
        {assistMode ? <AssistBanner /> : <OpenInAppBanner />}
        {isWindowsAppShell() && <WindowResizeStrips />}
        {/* Dashboard chrome renders only once onboarding status is resolved
            (never on 'unknown') and only when neither onboarding gate is open -
            hidden entirely, not just covered, so nothing behind the gates
            can ever show through their backgrounds in any theme/glass mode. */}
        {showDashboard && (
          <>
            <TopBar
              assistChip={assistMode ? undefined : (
                <AssistSessionChip />
              )}
              hasSidebar={hasSidebar}
              compact={compact}
              compactLocked={viewportNarrow}
              onToggleCompact={() => setManualOverride(!sidebarCompact)}
              pageTitle={pageTitle}
              canGoBack={canGoBack}
              canGoForward={canGoForward}
              goBack={goBack}
              goForward={goForward}
              online={online}
              platform={status.ping?.platform ?? ''}
              connectionState={status.state}
              connectEpoch={connectEpoch}
              profiles={visibleProfiles}
              libraryDecisionPending={libraryPending}
              onDecideLibrary={() => setLibraryDialogOpen(true)}
              cloudAccounts={cloudAccounts}
              onPreferencesChanged={handlePreferencesChanged}
              onNavigateSettings={handleNavigateSettings}
              onNavigateTools={handleNavigateTools}
              onOpenUpdate={() => handleUpdateOpen()}
              onInstall={handleInstall}
              onManageProfiles={handleManageProfiles}
              onNavigateAccount={handleNavigateAccount}
              isWindowsApp={isWindowsAppShell()}
              isMacApp={isMacAppShell()}
              fullscreenCapable={fullscreenCapable}
              fullscreen={fullscreenActive}
              onToggleFullscreen={toggleFocusMode}
            />
            <PageVersionLabel />
            {/* Body row: sidebar (/system only, and never in Focus mode) + content */}
            <div className={styles.bodyRow}>
              {hasSidebar && !fullscreenActive && (
                <SidebarColumn
                  compact={compact}
                  online={online}
                  serviceState={serviceState}
                  serviceNavActive={serviceNavActive}
                  onServiceNavChange={handleServiceNavChange}
                  portalNav={portalNav}
                  portalNavActive={portalNavActive}
                  onPortalNavChange={handlePortalNavChange}
                  remoteControlEnabled={remoteControlEnabled}
                  phoneSubscribers={serviceState.panel?.phoneSubscribers ?? 0}
                  onPairPhoneOpen={() => setPairPhoneOpen(true)}
                  activeDeviceKey={section === 'system' && activeView === 'device' ? (subtab ?? '') : ''}
                  onDeviceSelect={k => navigate('system', 'device', k)}
                  onDevicesHeaderClick={() => navigate('system', 'devices')}
                  devicesHeaderActive={section === 'system' && activeView === 'devices'}
                  onOpenFirmware={() => navigate('system', 'devices', 'firmware')}
                />
              )}

              <div className={styles.mainColumn}>
                <div className={styles.content} data-testid="dashboard-view-content">
                  {/*
                    resetKey (not key) so the boundary instance is stable across
                    navigations - a key change would hard-unmount the Suspense
                    below it and defeat startTransition's "keep prior UI visible
                    while the next chunk loads" behavior, producing a one-frame
                    blank flash on every nav. resetKey clears caught errors when
                    the route changes without remounting the tree.
                  */}
                  <ErrorBoundary resetKey={`${section}/${view}`}>
                    <Suspense fallback={null}>{renderContent()}</Suspense>
                  </ErrorBoundary>
                </div>
              </div>
            </div>
          </>
        )}
        {/* First-run gate: server-authoritative (GET /onboarding), so a
            factory reset correctly reopens it. Sits above everything else
            below, same root-modal tier. Never shown in assist mode. */}
        {!assistMode && (
        <>
        <WelcomeScreen
          open={welcomeOpen}
          platform={status.ping?.platform ?? ''}
          onComplete={() => { latchedAt.current = Date.now(); setOnboardingDismissed(true); }}
        />
        {/* Feature-pillars gate: lets the user turn off whole functional
            areas up front. Back only steps into first-run onboarding while
            that sequence is still running. */}
        <PillarsReporter onPillars={reportPillars} />
        <LightingFeatureSeed active={featuresStatus === 'completed'} lightingPending={lightingStatus === 'pending'} onLightingOff={markLightingFeatureOff} />
        <HyteOnboardingScreen
          open={hyteOpen}
          onContinue={() => setHyteStepDismissed(true)}
          onSkipOnboarding={skipOnboarding}
          onBack={hyteBackTarget({ welcomePending: onboardingStatus === 'pending' }) === 'welcome'
            ? () => { setWelcomeRevisit(true); setOnboardingDismissed(false); }
            : undefined}
        />
        <FeaturesOnboardingScreen
          open={featuresOpen}
          fromCurrent={featuresReplay}
          onComplete={(flags) => {
            latchedAt.current = Date.now();
            setFeaturesOnboardingDismissed(true);
            if (!flags.lighting) setLightingFeatureOff(true);
          }}
          onSkipOnboarding={skipOnboarding}
          onBack={(() => {
            const target = featuresBackTarget({ hyteStepAvailable, welcomePending: onboardingStatus === 'pending' });
            if (target === 'hyte') return () => setHyteStepDismissed(false);
            if (target === 'welcome') return () => { setWelcomeRevisit(true); setOnboardingDismissed(false); };
            return undefined;
          })()}
        />
        {/* Import gate: offers every app a previous setup can come from.
            Ending one is the conflict gate's job, on an explicit click. */}
        <ImportOnboardingScreen
          open={importOpen}
          nexus2={nexus2.payload}
          fanControl={fanControl.payload}
          // Which apps this gate is being shown FOR. Only these start ticked;
          // an app already dealt with is still listed if it holds data, but off
          // by default so it cannot re-apply itself.
          offeredFor={{
            nexus2: nexus2Offered,
            fancontrol: fanControlOffered,
          }}
          coolingOn={coolingOn}
          onComplete={() => setImportDismissed(true)}
          onSkipOnboarding={skipOnboarding}
          // Back steps to whichever earlier gate ran this session: features,
          // else welcome; this gate also reopens on its own later.
          onBack={featuresStatus === 'pending'
            ? () => setFeaturesOnboardingDismissed(false)
            : onboardingStatus === 'pending'
              ? () => { setWelcomeRevisit(true); setOnboardingDismissed(false); }
              : undefined}
        />
        {/* Conflicting-apps gate. A full screen like the gates before it, not
            the top-bar modal - that one belongs to the badge and carries its
            "don't show again" row. Its hook call lives in the child, not in
            Dashboard's body: useTopic reads MultiplexContext from above its
            component, and Dashboard is what renders it. */}
        <ConflictOnboardingGate
          enabled={conflictStepPending}
          armed={conflictStepArmed}
          done={conflictStepDone}
          nexus2Installed={nexus2.payload?.detected === true}
          onArm={armConflictStep}
          onSpend={spendConflictStep}
          onComplete={spendConflictStep}
          onSkipOnboarding={skipOnboarding}
          // Disarm as well as reopening the previous gate: `open` here is the
          // only gate condition that does not exclude an earlier one, so
          // leaving it armed stacks two full-screen overlays. Back targets
          // whichever earlier gate ran this session: import, else features,
          // else welcome.
          onBack={() => {
            setConflictStepArmed(false);
            if (importOffered) { setImportDismissed(false); return; }
            if (featuresStatus === 'pending') { setFeaturesOnboardingDismissed(false); return; }
            setWelcomeRevisit(true); setOnboardingDismissed(false);
          }}
        />
        {/* Lighting device-selection gate, gated by its own server-side flag so
            a factory reset reopens everything. Back reopens the conflict step
            when it showed this session, else whichever earlier gate ran:
            import, else features, else welcome. */}
        <LightingOnboardingScreen
          open={lightingOnboardingOpen}
          onComplete={() => { latchedAt.current = Date.now(); setLightingOnboardingDismissed(true); }}
          onSkipOnboarding={skipOnboarding}
          onBack={() => {
            if (conflictStepArmed) { setConflictStepDone(false); return; }
            if (importOffered) { setImportDismissed(false); return; }
            if (featuresStatus === 'pending') { setFeaturesOnboardingDismissed(false); return; }
            setWelcomeRevisit(true); setOnboardingDismissed(false);
          }}
        />
        {/* Global incoming-pair prompt, at the layout root so it lands on top
            of any section. Pair Remote stays in its own modal below. */}
        <IncomingPairModal />
        {!assistMode && <IncomingAssistModal />}
        {/* Incoming phone→PC transfer toasts, active regardless of view. */}
        <TransferToasts />
        {/* Community-layout auto-apply announcements with Undo, active regardless of view. */}
        <MappingAppliedToasts />
        {/* Announces an app the service installed for attached hardware, active regardless of view. */}
        <AppAutoInstalledToasts />
        {/* Announces a settings or profile file the service could not read in full, once, regardless of view. */}
        <LoadProblemToasts />
        {/* Steam-cloud-style profile sync conflict prompt, active regardless of view. */}
        <SyncConflictGate sync={syncStatus} />
        <LibraryRestoreNotice />
        <LibraryDecisionGate
          pendingAccountId={pendingAccountId}
          accountLabel={pendingAccountLabel(cloudAccounts.activeAccount, pendingAccountId)}
          open={libraryDialogOpen}
          onOpenChange={setLibraryDialogOpen}
          onResolved={() => { void syncStatus.refresh(); void profilesHook.refresh(); }}
        />
        <PairPhoneModal
          open={pairPhoneOpen}
          connectedCount={serviceState.panel?.phoneSubscribers ?? 0}
          remoteEnabled={remoteControlEnabled}
          onRemoteEnabledChange={setRemoteControlEnabled}
          onClose={() => { setPairPhoneOpen(false); announcePairPhoneClosed(); }}
        />
        {OFFICIAL_BUILD && (
          <AccountSignInModal
            open={accountSignInOpen}
            onClose={() => setAccountSignInOpen(false)}
            onSignedIn={() => { void handleAccountSignedIn(); }}
            title={t('account.signIn.title')}
          />
        )}
        {OFFICIAL_BUILD && !channelSwitchTarget && <UpdateAutoOpener online={online} onOpen={handleUpdateOpen} />}
        <DeckEditAutoOpener online={online} onOpen={handleOpenDeckEditor} />
        <UpdateModalWithDismiss
          open={updateModalOpen}
          onClose={() => { setUpdateModalOpen(false); setStartedInstall(false); }}
          status={updateStatus}
          onStatusRefreshed={setUpdateStatus}
          startedInstall={startedInstall}
        />
        {channelSwitchTarget && (
          <ChannelSwitchModal open channel={channelSwitchTarget} onClose={() => setChannelSwitchTarget(null)} />
        )}
        </>
        )}
      </div>
      </PageChromeProvider>
      </ToastProvider>
      </CommandPaletteProvider>
      </CrossZoneDragProvider>
      </UiSettingsProvider>
    </MultiplexContext.Provider>
  );
}
