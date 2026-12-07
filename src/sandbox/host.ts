// Host-side spawn for a sandboxed SDK widget. Boots the worker (reusing the
// hardened worker boot), hands it a dedicated UI MessagePort, and drives its
// React tree over @quilted/threads into a RemoteReceiver the host renders.

import { RemoteReceiver } from '@remote-dom/core/receivers';
import type { RemoteConnection } from '@remote-dom/core';
import { ThreadMessagePort, retain, release } from '@quilted/threads';
import { composeSdkWorkerSource } from './sandboxBoot';
import { proxyFetch } from './proxyClient';
import { flattenFrameForWorker, type FlatReading } from './sensorFlatten';
import { trackReceiver, noteSandboxMessage, diagMsgStart, diagMsgEnd, instrumentReceiver } from '../diag/frameProbe';
import * as monitoringStore from '../lib/monitoringStore';
import { reportAppError, workerFaultError } from '../telemetry/appErrorReporting';
import type { AppDataDoc, AppDataPutResult, AudioPlay, WidgetDisplay } from '../../sdk/runtime/context';

/** Longest sensor glob honoured; a worker-supplied pattern runs against every reading on every frame. */
const SENSOR_GLOB_MAX = 128;

/**
 * Sensor grant / subscription glob, case-insensitive: `*` matches any run of
 * characters, everything else is literal. A two-pointer walk, not a RegExp:
 * a regex built from a worker's pattern can backtrack for minutes per test.
 */
export function sensorGlobMatch(pattern: string, id: string): boolean {
  if (pattern.length > SENSOR_GLOB_MAX) return false;
  const p = pattern.toLowerCase();
  const t = id.toLowerCase();
  let pi = 0;
  let ti = 0;
  let star = -1;
  let mark = 0;
  while (ti < t.length) {
    if (pi < p.length && p[pi] !== '*' && p[pi] === t[ti]) { pi++; ti++; }
    else if (pi < p.length && p[pi] === '*') { star = pi++; mark = ti; }
    else if (star !== -1) { pi = star + 1; ti = ++mark; }
    else return false;
  }
  while (pi < p.length && p[pi] === '*') pi++;
  return pi === p.length;
}

export const PING_INTERVAL_MS = 5000;
/** Consecutive unanswered pings after which the watchdog fires. */
export const MAX_MISSED_PINGS = 3;
/** A slow first load may take this long to answer its first ping before misses count. */
export const FIRST_PONG_GRACE_MS = 30_000;

export interface SandboxContext {
  instanceId: string;
  widgetId: string;
  /** Which surface this worker drives: 'cell' (panel tile) or 'page' (expanded
   *  full view). Passed straight through to the worker's mount; default 'cell'.
   *  This is the published SDK contract (useSurface) - host-only render
   *  surfaces like 'immersive' must be collapsed to 'cell' before this. */
  surface?: 'cell' | 'page';
  /** Catalog preview: net.fetch is refused; sensors stay live (local store,
   *  zero I/O). The app branches via the SDK's usePreview(). */
  preview?: boolean;
  /** Host is a DEV_TOOLS build. Static for the render; the app branches via
   *  the SDK's useDevTools(). Lets an app relax a ship-time gate on an
   *  internal build without a second bundle. */
  devTools?: boolean;
  /** This worker renders the panel's fullscreen immersive view. */
  immersive?: boolean;
  /** This tile's shape + the panel surface's input method. Static for the
   *  render; the worker reads it via the SDK's useDisplay(). */
  display: WidgetDisplay;
  /** Nexus's UI language; the worker reads it via the SDK's useLocale(). */
  locale: string;
  size: { width: number; height: number };
  settings: Record<string, unknown>;
  local: Record<string, unknown>;
  /** Cert/manifest net.fetch host allowlist; the host services the worker's
   *  brokered `nexus.net.fetch` through the SSRF-guarded proxy. */
  netFetch?: string[];
  /** Cert/manifest sensors.read pattern allowlist (e.g. ["cpu.*"]). The host
   *  delivers only readings matching a granted pattern. Empty = no sensors. */
  sensorsRead?: string[];
  /** Called each time the worker misses MAX_MISSED_PINGS pings in a row; the watchdog keeps running until dispose, so a declined restart is retried. */
  onUnresponsive?(): void;
  /** False while no mount shows this worker; the watchdog idles then. */
  isActive?(): boolean;
  api: {
    persistLocal(next: Record<string, unknown>): void;
    /** Host-brokered action: POSTs /apps-api/dispatch (relay-aware), returns
     *  the `{ ok, result }` envelope. Powers control writes AND host-action data
     *  sources (e.g. screentime.today). The action must be in the manifest's
     *  capabilities.dispatch allowlist. */
    dispatch(action: string, args?: Record<string, unknown>): Promise<unknown>;
    /** The overlay's animated exit; only wired for the immersive worker. */
    exitImmersive?(): void;
    /** Opens this widget's own fullscreen immersive view; only wired for the
     *  tile's cell-surface worker, never the immersive worker or a preview. */
    enterImmersive?(): void;
    /** The worker's useOpaque(); only wired for a live tile's cell-surface worker. */
    setOpaque?(opaque: boolean): void;
    /** Bound to this widget's own appId; absent when the manifest lacks
     *  `capabilities.appData` or this is a preview render. */
    appDataGet?(key: string): Promise<AppDataDoc>;
    appDataPut?(key: string, baseRevision: number, data: unknown): Promise<AppDataPutResult>;
    /** Bound to this widget instance's own AudioInstanceEngine; absent when
     *  the manifest lacks `capabilities.audio`, this is a preview, this
     *  render is captured by the streamed-panels engine, or the host
     *  document has no WebAudio support. */
    audioLoad?(id: string, channels: Float32Array[], sampleRate: number, loop?: { start: number; end: number }): void;
    audioPlay?(id: string, opts?: AudioPlay): void;
    audioClock?(name: string, lead?: number): void;
    audioSolo?(name: string): void;
    audioStop?(opts?: { tag?: string; clock?: string; fade?: number }): void;
    audioReverb?(id: string | null, wet?: number): void;
    audioVolume?(level: number, fade?: number): void;
    /** Records the worker's track() call via the service; wired in DEV_TOOLS builds only, never a preview. */
    track?(event: string, properties?: Record<string, string | number | boolean>): Promise<void>;
  };
}

export interface SandboxPatch {
  settings?: Record<string, unknown>;
  size?: { width: number; height: number };
  appData?: { key: string } & AppDataDoc;
  display?: WidgetDisplay;
  locale?: string;
}

export interface SandboxHandle {
  receiver: RemoteReceiver;
  update(patch: SandboxPatch): void;
  dispose(): void;
}

interface RemoteWidgetImports {
  render(connection: RemoteConnection, context: SandboxContext): Promise<void>;
  update(patch: SandboxPatch): Promise<void>;
}

export function spawnSandboxedWidget(runtimeUrl: string, entryUrl: string, context: SandboxContext): SandboxHandle {
  const source = composeSdkWorkerSource(runtimeUrl, entryUrl);
  const blob = new Blob([source], { type: 'application/javascript' });
  const blobUrl = URL.createObjectURL(blob);
  const worker = new Worker(blobUrl, { type: 'module', name: `sdk:${context.widgetId}` });
  setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);

  // Surface worker faults/logs to the host console (worker console output does
  // not otherwise reach the page). The UI rides the threads port, but nexus.*
  // diagnostics still come over the worker's main channel.
  worker.addEventListener('error', (e) => {
    console.error(`[sdk:${context.widgetId}] worker error`, e.message, e.filename, e.lineno);
    reportAppError(context.widgetId, 'worker-error', workerFaultError(e));
  });

  // Sensor broker - capped to the manifest's
  // sensors.read grant (enforced here in the SDK host).
  const allowedSensors = context.sensorsRead ?? [];
  const isGranted = (id: string) => allowedSensors.some((glob) => sensorGlobMatch(glob, id));
  const sensorSubs = new Map<number, string>();
  const findReading = (id: string): FlatReading | null => {
    const frame = monitoringStore.getMonitoringFrame();
    return frame ? (flattenFrameForWorker(frame).find((s) => s.id === id) ?? null) : null;
  };
  const fanoutSensors = () => {
    if (sensorSubs.size === 0) return;
    const frame = monitoringStore.getMonitoringFrame();
    if (!frame) return;
    for (const reading of flattenFrameForWorker(frame)) {
      if (!isGranted(reading.id)) continue;
      for (const [subId, glob] of sensorSubs) {
        if (sensorGlobMatch(glob, reading.id)) worker.postMessage({ type: 'nexus.sensors.reading', payload: { subscriptionId: subId, reading } });
      }
    }
  };
  const onFrame = () => fanoutSensors();
  monitoringStore.subscribe(onFrame);

  // Misses count from spawn, but only once the first pong has arrived or the grace for a slow first load has passed.
  const graceEnd = Date.now() + FIRST_PONG_GRACE_MS;
  let heardPong = false;
  let pingPending = false;
  let missed = 0;
  const watchdog = setInterval(() => {
    // Chromium throttles main-thread timers in a hidden page, which would stall the ping cadence; unmounted widgets are idle by design.
    if (document.visibilityState === 'hidden' || context.isActive?.() === false) { pingPending = false; missed = 0; return; }
    if (pingPending && (heardPong || Date.now() >= graceEnd) && ++missed >= MAX_MISSED_PINGS) {
      missed = 0;
      pingPending = false;
      context.onUnresponsive?.();
      return;
    }
    pingPending = true;
    worker.postMessage({ type: 'nexus.ping' });
  }, PING_INTERVAL_MS);

  worker.addEventListener('message', (e: MessageEvent) => {
    const d = e.data as { type?: string; id?: number; message?: string; payload?: unknown } | null;
    if (d?.type === 'nexus.pong') { heardPong = true; pingPending = false; missed = 0; return; }
    if (d?.type === 'nexus.error') { console.error(`[sdk:${context.widgetId}]`, d.message); reportAppError(context.widgetId, 'boot-error', d.message ?? 'worker boot failed'); return; }
    if (d?.type === 'nexus.log') {
      console.warn(`[sdk:${context.widgetId}]`, d.payload);
      const log = d.payload as { level?: unknown; message?: unknown; rejection?: unknown; thrown?: unknown } | null;
      if (log?.level === 'error') {
        // Only a thrown error or rejection is uploaded; an author's own log text stays in the local service log.
        const path = log.rejection === true ? 'unhandled-rejection' : log.thrown === true ? 'callback-error' : 'log-error';
        reportAppError(context.widgetId, path, String(log.message ?? 'error'));
      }
      return;
    }
    if (d?.type === 'nexus.sensors.read' && typeof d.id === 'number') {
      const p = d.payload as { id?: string } | undefined;
      worker.postMessage({ type: 'nexus.reply', id: d.id, result: p?.id && isGranted(p.id) ? findReading(p.id) : null });
      return;
    }
    if (d?.type === 'nexus.sensors.subscribe') {
      const p = d.payload as { pattern?: string; subscriptionId?: number } | undefined;
      if (p?.subscriptionId && typeof p.pattern === 'string' && p.pattern) { sensorSubs.set(p.subscriptionId, p.pattern); fanoutSensors(); }
      return;
    }
    if (d?.type === 'nexus.sensors.unsubscribe') {
      const p = d.payload as { subscriptionId?: number } | undefined;
      if (p?.subscriptionId) sensorSubs.delete(p.subscriptionId);
      return;
    }
    if (d?.type === 'nexus.net.fetch' && typeof d.id === 'number') {
      const req = (d.payload ?? {}) as { url?: string; method?: string; headers?: Record<string, string>; body?: string };
      const id = d.id;
      if (!req.url) return;
      if (context.preview) {
        worker.postMessage({ type: 'nexus.reply', id, error: { code: -32002, message: 'unavailable in preview' } });
        return;
      }
      void proxyFetch(context.widgetId, { url: req.url, method: req.method, headers: req.headers, body: req.body }, context.netFetch ?? [])
        .then((result) => worker.postMessage({ type: 'nexus.reply', id, result }))
        .catch((err: unknown) => worker.postMessage({ type: 'nexus.reply', id, error: { code: -32001, message: String(err) } }));
    }
  });

  const channel = new MessageChannel();
  worker.postMessage({ type: 'nexus.ui.port' }, [channel.port2]);

  // Resolve the worker's nexus.ready (the boot blocks on this) so any nexus.*
  // usage works. The SDK's primary surface rides the threads context, but this
  // matches the native sensor surface.
  worker.postMessage({
    type: 'nexus.welcome',
    payload: { widgetId: context.widgetId, netFetch: context.netFetch ?? [], settings: context.settings ?? {}, preview: !!context.preview },
  });

  const receiver = new RemoteReceiver({ retain, release });
  // Registered before the thread import so this pair brackets its listener.
  channel.port1.addEventListener?.('message', diagMsgStart);
  const remote = ThreadMessagePort.import<RemoteWidgetImports>(channel.port1);
  channel.port1.addEventListener?.('message', (e: MessageEvent) => { diagMsgEnd(); noteSandboxMessage(e.data); });
  instrumentReceiver(receiver);
  const untrack = trackReceiver(receiver);

  let disposed = false;
  void Promise.resolve(remote.render(receiver.connection, context)).catch((err: unknown) => {
    console.error(`[sdk:${context.widgetId}] render failed`, err);
    reportAppError(context.widgetId, 'render-failed', err);
  });

  return {
    receiver,
    update: (patch) => { if (!disposed) void remote.update(patch); },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      clearInterval(watchdog);
      untrack();
      monitoringStore.unsubscribe(onFrame);
      sensorSubs.clear();
      try { worker.terminate(); } catch { /* ignore */ }
      try { channel.port1.close(); } catch { /* ignore */ }
    },
  };
}
