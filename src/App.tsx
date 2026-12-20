import { lazy, Suspense } from 'react';
import { I18nProvider } from './lib/i18n';
import { SIMULATOR_QUERY_FLAG } from './panel/embed/simulatorProtocol';
import {
  PanelEntrypoint,
  PanelSimulatorWrapper,
} from './app/PanelEntrypoint';
import { RESERVED_PANEL_PATH_SEGMENTS, shouldForcePhonePanelRoute } from './app/panelRouting';
import { panelSurfaceHint } from './panel/device/inferSurface';
import { Dashboard } from './app/Dashboard';
import { UnsupportedBrowserGate } from './app/UnsupportedBrowserGate';
import { isRemoteOrigin, setForceLanMode } from './api/service';
import { isWindowsAppShell, isMacAppShell } from './app/windowActions';

// The emailed account landings (/auth/verify, /auth/recover,
// /auth/confirm-password) are browser-only - `npm run build:service` must
// dead-code-eliminate their route chunks from the desktop/app bundle. The
// import() is guarded by the raw build define (NOT a wrapped const): esbuild
// folds `!false` to `true` / `!true` to `false` during transform, and Rollup
// then tree-shakes the dead branch's dynamic import so the chunk is never
// emitted - same technique as the DEV_TOOLS-gated StorybookModal in
// ToolsView.tsx.
// /r/pair is the Universal Link target on hellonexus.com; the service bundle
// never serves it, so service builds dead-code-eliminate PairRedirect.
const PairRedirect = !__SERVICE_BUILD__
  ? lazy(() => import('./PairRedirect').then(m => ({ default: m.PairRedirect })))
  : null;
// Hosted on hellonexus.com; service builds keep it only with dev tools.
const TelemetryReference = (!__SERVICE_BUILD__ || __DEV_TOOLS__)
  ? lazy(() => import('./telemetry/reference/TelemetryReference').then(m => ({ default: m.TelemetryReference })))
  : null;

const VerifyEmailPage = !__SERVICE_BUILD__
  ? lazy(() => import('./app/public/VerifyEmailPage').then(m => ({ default: m.VerifyEmailPage })))
  : null;
const RecoverPage = !__SERVICE_BUILD__
  ? lazy(() => import('./app/public/RecoverPage').then(m => ({ default: m.RecoverPage })))
  : null;
const ConfirmPasswordPage = !__SERVICE_BUILD__
  ? lazy(() => import('./app/public/ConfirmPasswordPage').then(m => ({ default: m.ConfirmPasswordPage })))
  : null;

// The public web at hellonexus.com: an ordinary browser origin that is NOT the
// bundled local service (:9400/:9443 ⇒ isServedFromService ⇒ the real app), NOT
// a desktop `--app` shell, and NOT the Vite dev server (import.meta.env.DEV). On
// this origin we let the Dashboard drive the local service over localhost
// (forceLanMode); the Dashboard itself gates its render - blank while
// connecting, the splash if no local Nexus is reachable, the real UI once
// online - so the page never flashes pre-connection chrome.
function isPublicWebsite(): boolean {
  return isRemoteOrigin
    && import.meta.env.PROD
    && !isWindowsAppShell()
    && !isMacAppShell();
}

// Pulls a service token out of `?token=...` into localStorage, then strips
// it from the visible URL. Used by both the panel and overlay entrypoints
// so a Universal Link / kiosk URL can carry auth without parking a secret
// in the address bar.
function consumeUrlToken(params: URLSearchParams) {
  const urlToken = params.get('token');
  if (!urlToken) return;
  localStorage.setItem('nexus_token', urlToken);
  params.delete('token');
  const query = params.toString();
  window.history.replaceState(
    null,
    '',
    `${window.location.origin}${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`,
  );
}

// Reads a single-use magic-link token from `?token=...` and strips it from
// the URL, so an unconsumed token cannot linger in (possibly synced) browser
// history if the consuming POST never reaches the API.
function readAndStripUrlToken(): string {
  const params = new URLSearchParams(window.location.search);
  const token = params.get('token');
  if (!token) return '';
  params.delete('token');
  const query = params.toString();
  window.history.replaceState(
    null,
    '',
    `${window.location.origin}${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`,
  );
  return token;
}

export default function App() {
  if (shouldForcePhonePanelRoute()) {
    // Standalone PWA was launched outside /panel - redirect into the panel
    // shell. The cached deviceId (if any) will move the user straight to
    // /panel/<id>; otherwise the alloc flow runs and lands them on a fresh
    // device record.
    window.history.replaceState(null, '', `${window.location.origin}/panel`);
  }

  const path = window.location.pathname;

  // /r/pair is the Universal Link target on hellonexus.com. iOS opens the
  // Nexus app directly when installed; otherwise this landing page
  // offers App Store + LAN-redirect fallbacks.
  if (PairRedirect && path === '/r/pair') {
    return (
      <I18nProvider>
        <Suspense fallback={null}>
          <PairRedirect />
        </Suspense>
      </I18nProvider>
    );
  }

  // Product-telemetry event catalog (what we send), opened from the
  // Dev tools page.
  if (TelemetryReference && path === '/telemetry-reference') {
    return (
      <I18nProvider>
        <Suspense fallback={null}>
          <TelemetryReference />
        </Suspense>
      </I18nProvider>
    );
  }

  // Panel routes:
  //   /panel/<deviceId>  - canonical, opens the panel for that device record.
  //   /panel             - allocate (or recover from cache), then redirect.
  //   /panel/phone[?pair=]   - phone pair flow; allocates a record on success.
  //   /panel/q60         - legacy: maps to a fresh allocation tagged surface=q60.
  //   /touch             - legacy alias for /panel.
  const isPanelPath = path === '/panel'
    || path === '/touch'
    || path.startsWith('/panel/');
  if (isPanelPath) {
    const params = new URLSearchParams(window.location.search);
    consumeUrlToken(params);
    // Simulator iframe entrypoint: PanelDeviceModal loads /panel?simulator=1
    // and feeds layout + theme over postMessage. Skip the device-allocation
    // pairing flow entirely - the simulator has no deviceId. forceLanMode is
    // per-document, so the iframe must repeat the public-website decision made
    // below for the embedding dashboard, or the parent's loopback token in the
    // shared localStorage sends the simulator's widget data over the relay.
    if (params.get(SIMULATOR_QUERY_FLAG) === '1') {
      if (isPublicWebsite()) setForceLanMode(true);
      return (
        <I18nProvider>
          <PanelSimulatorWrapper />
        </I18nProvider>
      );
    }
    const segments = path.split('/').filter(Boolean);
    const second = segments[1];
    const isPhonePair = second === 'phone';
    const explicitDeviceId = second && !RESERVED_PANEL_PATH_SEGMENTS.has(second) ? second : null;
    // The phone path is its own hint; the legacy /panel/q60 path declares q60.
    const surfaceHint = isPhonePair ? null : second === 'q60' ? 'q60' : panelSurfaceHint(params.get('surface'));
    return (
      <I18nProvider>
        <PanelEntrypoint
          initialDeviceId={explicitDeviceId}
          isPhonePair={isPhonePair}
          pairToken={params.get('pair')}
          pairDeviceId={params.get('deviceId')}
          pairSpki={params.get('fp')}
          surfaceHint={surfaceHint}
        />
      </I18nProvider>
    );
  }

  // /auth/verify?token=... - email verification landing (magic link from the
  // registration email). Absent in the service/app bundle.
  if (VerifyEmailPage && path === '/auth/verify') {
    const token = readAndStripUrlToken();
    return (
      <I18nProvider>
        <Suspense fallback={null}>
          <VerifyEmailPage token={token} />
        </Suspense>
      </I18nProvider>
    );
  }

  // /auth/recover?token=... - lost-password magic-link landing (device-grant
  // model: the app polls and picks up the recovery session; no password form
  // here). Absent in the service/app bundle.
  if (RecoverPage && path === '/auth/recover') {
    const token = readAndStripUrlToken();
    return (
      <I18nProvider>
        <Suspense fallback={null}>
          <RecoverPage token={token} />
        </Suspense>
      </I18nProvider>
    );
  }

  // /auth/confirm-password?token=... - applies a password change made without
  // the current password. Absent in the service/app bundle.
  if (ConfirmPasswordPage && path === '/auth/confirm-password') {
    const token = readAndStripUrlToken();
    return (
      <I18nProvider>
        <Suspense fallback={null}>
          <ConfirmPasswordPage token={token} />
        </Suspense>
      </I18nProvider>
    );
  }

  // Public web entry. Sits AFTER every pairing / panel / overlay / reference
  // route above, so those (and the installed app on localhost) are untouched.
  // On hellonexus.com a local Nexus drives the dashboard over localhost
  // (forceLanMode), so the desktop case behaves like the bundled app.
  //
  // INVARIANT: the /panel|/touch|/r/pair returns above MUST stay ordered before
  // this branch. forceLanMode is a process-global; a phone that reached here
  // would flip to localhost and never use the relay, breaking phone pairing.
  // The phone panel returns earlier, so it never sets it; only the simulator
  // iframe branch above repeats this same decision.
  if (isPublicWebsite()) {
    setForceLanMode(true);
    return (
      <I18nProvider>
        <Dashboard />
      </I18nProvider>
    );
  }

  return (
    <I18nProvider>
      <UnsupportedBrowserGate>
        <Dashboard />
      </UnsupportedBrowserGate>
    </I18nProvider>
  );
}
