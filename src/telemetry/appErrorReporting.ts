import { getMarketplaceListing } from '../widgets/marketplaceRegistry';
import { isWingmanWidgetId, postWingmanWidgetError, type WingmanWidgetErrorKind } from '../api/wingmanWidgets';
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
  | 'log-error';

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
  return err;
}

/** A worker 'error' event; a module worker whose script or import failed to load carries no message, file or line. */
export function workerFaultError(e: { message?: string; filename?: string; lineno?: number }): Error {
  const err = new Error(e.message || 'worker failed to load (the browser gave no detail)');
  err.name = 'WorkerError';
  err.stack = e.filename ? `${err.name}: ${err.message}\n    at ${e.filename}:${e.lineno ?? 0}` : `${err.name}: ${err.message}`;
  return err;
}

function surfaceOf(): string {
  try {
    const path = window.location.pathname;
    return path === '/panel' || path === '/touch' || path.startsWith('/panel/') ? 'panel' : 'desktop';
  } catch {
    return 'desktop';
  }
}

// Repeats of one fingerprint are dropped for the cooldown, and an app past MAX_PER_APP distinct reports per window is muted,
// so an app throwing on every tick costs one report.
function admit(appId: string, fingerprint: string, now: number): boolean {
  const key = `${appId}|${fingerprint}`;
  const prev = lastSeen.get(key);
  if (prev !== undefined && now >= prev && now - prev < COOLDOWN_MS) return false;
  let win = appWindows.get(appId);
  if (!win || now < win.start || now - win.start >= COOLDOWN_MS) {
    win = { start: now, count: 0 };
    appWindows.set(appId, win);
  }
  if (win.count >= MAX_PER_APP) return false;
  win.count += 1;
  if (lastSeen.size >= MAX_TRACKED) lastSeen.clear();
  lastSeen.set(key, now);
  return true;
}

// The service intake takes five kinds; the host-side paths fold into the nearest one.
// Four-byte characters at this length stay well under the intake's 4 KiB body limit.
const WINGMAN_MESSAGE_CAP = 800;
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
};

// Only a worker fault carries the widget's own position; any other stack here is the host's.
function stackPosition(err: Error): { line?: number; column?: number } {
  const m = err.name === 'WorkerError' && err.stack ? /at [^\n]*?:(\d+)(?::(\d+))?\s*$/m.exec(err.stack) : null;
  return m ? { line: Number(m[1]), ...(m[2] ? { column: Number(m[2]) } : {}) } : {};
}

/** A Wingman widget's content is local to this PC: it goes to the service intake the model reads, never to the cloud report. */
function reportWingmanWidgetError(appId: string, path: AppErrorPath, err: Error, version: string): void {
  // The intake is desktop-auth only and refuses panel, phone and relay sessions, so those contexts stay silent.
  if (surfaceOf() !== 'desktop') return;
  void Promise.resolve(postWingmanWidgetError(appId, {
    kind: WINGMAN_KINDS[path],
    message: (err.message || err.name).slice(0, WINGMAN_MESSAGE_CAP),
    ...stackPosition(err),
    ...(version !== 'unknown' ? { version } : {}),
  })).catch(() => undefined);
}

/** Reports an error raised by an SDK app (worker, renderer or host-side render) as kind 'app'; an author's own nexus.log('error') text is kind 'app-log', which the service logs locally and never uploads. Both carry the app id, listing version and surface. */
export function reportAppError(appId: string, path: AppErrorPath, error: unknown): void {
  try {
    const err = toError(error);
    if (!admit(appId, fingerprintOf(err.name, err.message), Date.now())) return;
    const version = getMarketplaceListing(appId)?.version ?? 'unknown';
    if (isWingmanWidgetId(appId)) {
      reportWingmanWidgetError(appId, path, err, version);
      return;
    }
    const surface = surfaceOf();
    const tag = `${appId}@${version} ${surface} ${path}`;
    reportError(err, path === 'log-error' ? 'app-log' : 'app', `app=${appId}@${version} surface=${surface} path=${path}`, true, { id: appId, tag });
  } catch {
    return;
  }
}

export function resetAppErrorReportingForTests(): void {
  lastSeen.clear();
  appWindows.clear();
}
