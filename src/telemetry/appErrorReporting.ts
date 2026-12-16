import { getMarketplaceListing } from '../widgets/marketplaceRegistry';
import { isWingmanWidgetId, postWingmanWidgetError, type WingmanWidgetErrorKind } from '../api/wingmanWidgets';
import { WINGMAN_BUILD } from '../lib/wingmanBuild';
import { isSideLoadedListing } from '../widgets/origin';
import { recordDevError } from '../sandbox/devErrors';
import { getRenderCapture, noteContractDropped } from '../sandbox/renderCapture';
import { fingerprintOf, reportError } from './errorReporting';

export type AppErrorPath =
  | 'worker-error'
  | 'boot-error'
  | 'unhandled-rejection'
  | 'render-failed'
  | 'canvas-error'
  | 'boundary'
  | 'callback-error'
  | 'boot-timeout'
  | 'worker-unresponsive'
  | 'log-error'
  | 'prop-contract';

const COOLDOWN_MS = 10 * 60 * 1000;
const MAX_PER_APP = 20;
const MAX_TRACKED = 500;
const MESSAGE_CAP = 500;

const lastSeen = new Map<string, number>();
const appWindows = new Map<string, { start: number; count: number }>();

function toError(error: unknown): Error {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : String((error as { message?: unknown } | null)?.message ?? error);
  if (error instanceof Error && raw.length <= MESSAGE_CAP) return error;
  const err = new Error(raw.length > MESSAGE_CAP ? raw.slice(0, MESSAGE_CAP) : raw);
  err.name = error instanceof Error ? error.name : 'AppError';
  if (error instanceof Error) err.stack = error.stack;
  (err as WorkerFault).position = (error as WorkerFault | null)?.position;
  return err;
}

interface WorkerFault extends Error { position?: { line: number; column?: number } }

/** A worker 'error' event; a module worker whose script or import failed to load carries no message, file or line. `widgetUrl` is the widget entry: only a fault raised in it carries a position the author can act on. */
export function workerFaultError(e: { message?: string; filename?: string; lineno?: number; colno?: number }, widgetUrl?: string): Error {
  const err: WorkerFault = new Error(e.message || 'worker failed to load (the browser gave no detail)');
  err.name = 'WorkerError';
  if (widgetUrl && e.filename === widgetUrl && e.lineno) {
    err.position = { line: e.lineno, ...(e.colno ? { column: e.colno } : {}) };
  }
  err.stack = e.filename ? `${err.name}: ${err.message}\n    at ${e.filename}:${e.lineno ?? 0}` : `${err.name}: ${err.message}`;
  return err;
}

/** Wingman reports reach the service only from the desktop surface. */
export function isDesktopSurface(): boolean {
  return surfaceOf() === 'desktop';
}

function surfaceOf(): string {
  // The render page is served under /panel/ but reports as the desktop; the path alone would silence every finding a render returns.
  if (getRenderCapture()) return 'desktop';
  try {
    const path = window.location.pathname;
    return path === '/panel' || path === '/touch' || path.startsWith('/panel/') ? 'panel' : 'desktop';
  } catch {
    return 'desktop';
  }
}

/** A repeat is the same finding again; muted is a new one the budget refused. */
type AdmitVerdict = 'admitted' | 'repeat' | 'muted';

// Repeats of one fingerprint are dropped for the cooldown, and an app past MAX_PER_APP distinct reports per window is muted,
// so an app throwing on every tick costs one report.
function admit(appId: string, fingerprint: string, now: number): AdmitVerdict {
  const key = `${appId}|${fingerprint}`;
  const prev = lastSeen.get(key);
  if (prev !== undefined && now >= prev && now - prev < COOLDOWN_MS) return 'repeat';
  let win = appWindows.get(appId);
  if (!win || now < win.start || now - win.start >= COOLDOWN_MS) {
    win = { start: now, count: 0 };
    appWindows.set(appId, win);
  }
  if (win.count >= MAX_PER_APP) return 'muted';
  win.count += 1;
  if (lastSeen.size >= MAX_TRACKED) lastSeen.clear();
  lastSeen.set(key, now);
  return 'admitted';
}

// The service intake takes five kinds; the host-side paths fold into the nearest one.
const WINGMAN_KINDS: Record<AppErrorPath, WingmanWidgetErrorKind> = {
  'worker-error': 'worker-error',
  'boot-error': 'boot-error',
  'unhandled-rejection': 'unhandled-rejection',
  'callback-error': 'callback-error',
  'log-error': 'log-error',
  'render-failed': 'callback-error',
  'boundary': 'callback-error',
  'canvas-error': 'worker-error',
  'boot-timeout': 'worker-error',
  'worker-unresponsive': 'worker-error',
  'prop-contract': 'contract-issue',
};

/** A Wingman widget's content is local to this PC: it goes to the service intake the model reads, never to the cloud report. */
function reportWingmanWidgetError(appId: string, path: AppErrorPath, err: Error, version: string): Promise<void> {
  // The intake is desktop-auth only and refuses panel, phone and relay sessions, so those contexts stay silent.
  if (surfaceOf() !== 'desktop') return Promise.resolve();
  return Promise.resolve(postWingmanWidgetError(appId, {
    kind: WINGMAN_KINDS[path],
    message: err.message || err.name,
    ...((err as WorkerFault).position ?? {}),
    ...(version !== 'unknown' ? { version } : {}),
  })).then(() => undefined, () => undefined);
}

/** Reports an error raised by an SDK app (worker, renderer or host-side render) as kind 'app'; an author's own nexus.log('error') text is kind 'app-log', which the service logs locally and never uploads. Both carry the app id, listing version and surface. */
export function reportAppError(appId: string, path: AppErrorPath, error: unknown): void {
  void reportAppErrorSettled(appId, path, error);
}

/** Like reportAppError, and resolves once a Wingman widget's report has reached the service, so a caller can order what follows after it. */
export function reportAppErrorSettled(appId: string, path: AppErrorPath, error: unknown): Promise<void> {
  try {
    const err = toError(error);
    // A side-loaded app is the developer's own code: its errors stay on this machine and show on its tile.
    if (isSideLoadedListing(getMarketplaceListing(appId))) {
      if (path !== 'log-error') recordDevError(appId, err);
      return Promise.resolve();
    }
    const version = getMarketplaceListing(appId)?.version ?? 'unknown';
    const fingerprint = fingerprintOf(err.name, err.message);
    // Wingman widgets are throttled per version, so the same failure after a fix is reported again; the service throttles the rest.
    if (WINGMAN_BUILD && isWingmanWidgetId(appId)) {
      // Prop-contract issues have their own budget, so a noisy widget cannot mute a real crash.
      const budget = path === 'prop-contract' ? `${appId}@${version}#contract` : `${appId}@${version}`;
      const verdict = admit(budget, fingerprint, Date.now());
      // A render capture is told how many findings the budget refused, so its count of what was dropped is not short by them.
      if (verdict === 'muted' && path === 'prop-contract' && getRenderCapture()) noteContractDropped();
      return verdict === 'admitted' ? reportWingmanWidgetError(appId, path, err, version) : Promise.resolve();
    }
    if (path === 'prop-contract') return Promise.resolve();
    if (admit(appId, fingerprint, Date.now()) !== 'admitted') return Promise.resolve();
    const surface = surfaceOf();
    const tag = `${appId}@${version} ${surface} ${path}`;
    reportError(err, path === 'log-error' ? 'app-log' : 'app', `app=${appId}@${version} surface=${surface} path=${path}`, true, { id: appId, tag });
    return Promise.resolve();
  } catch {
    return Promise.resolve();
  }
}

export function resetAppErrorReportingForTests(): void {
  lastSeen.clear();
  appWindows.clear();
}
