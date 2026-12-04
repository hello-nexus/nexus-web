import { postService } from '../api/service';
import { downloadSupportBundle } from '../api/diagnostics';
import { getRenderCapture } from './renderCapture';

/** Host actions the web host performs itself because the result is a browser download. */
export const SUPPORT_BUNDLE_ACTION = 'diagnostics.supportBundle';

interface AppDispatchOptions {
  appId: string;
  /** The manifest's capabilities.dispatch allowlist; a host-handled action runs only when listed. */
  allowed: readonly string[];
  /** Called when the support bundle download fails. */
  onSupportBundleFailed?: () => void;
}

// The service rate-limits a bundle per app; the web host runs it itself, so it gates the same way.
const BUNDLE_COOLDOWN_MS = 30_000;
// A failed download cools down briefly, so a failing app cannot loop the route.
const BUNDLE_RETRY_MS = 5_000;
interface BundleGate { inflight: Promise<unknown> | null; until: number }
const bundleGates = new Map<string, BundleGate>();

/** Test seam: forget every app's in-flight bundle and cooldown. */
export function _resetSupportBundleGatesForTests(): void {
  bundleGates.clear();
}

/** Actions whose calls for one `id` are sent in issue order, because a slider drag issues many of them. */
const ORDERED_ACTIONS: ReadonlySet<string> = new Set(['displays.setBrightness']);

/** The answer a drag step gets when a newer step or the committing call replaced it before it was sent. */
const SUPERSEDED = { ok: true, result: { status: 'superseded' } };

interface QueuedCall { args: Record<string, unknown>; live: boolean; send: () => Promise<unknown>; settle: (v: unknown) => void; fail: (e: unknown) => void }
interface Lane { busy: boolean; queue: QueuedCall[] }

/**
 * Orders the calls that drive one target (an action plus its `id`). A call with `live: true` is a drag step: it
 * waits for the call in flight, and a newer step or any committing call queued behind it replaces it. The committing
 * call is sent only after every earlier call has answered, so a step issued before it can never reach the service
 * after it. Every POST is its own request with no delivery order, so the order has to come from sending one at a time.
 */
function enqueueOrdered(lanes: Map<string, Lane>, key: string, call: Omit<QueuedCall, 'live'>, live: boolean): void {
  const lane = lanes.get(key) ?? { busy: false, queue: [] };
  lanes.set(key, lane);
  const entry: QueuedCall = { ...call, live };
  if (live) {
    // Only the newest step matters, but a step never jumps ahead of a commit already queued.
    const last = lane.queue[lane.queue.length - 1];
    if (last?.live) {
      lane.queue[lane.queue.length - 1] = entry;
      last.settle(SUPERSEDED);
    } else {
      lane.queue.push(entry);
    }
  } else {
    // A commit is newer than every queued step.
    lane.queue = lane.queue.filter((q) => {
      if (q.live) q.settle(SUPERSEDED);
      return !q.live;
    });
    lane.queue.push(entry);
  }
  const pump = () => {
    if (lane.busy) return;
    const next = lane.queue.shift();
    if (!next) { lanes.delete(key); return; }
    lane.busy = true;
    next.send().then(next.settle, next.fail).finally(() => { lane.busy = false; pump(); });
  };
  pump();
}

/**
 * Builds the host dispatch for one app. diagnostics.supportBundle is handled
 * here (same download as the Diagnostics page button); every other action goes
 * to the service. Both resolve the { ok, result } envelope.
 */
export function createAppDispatch({ appId, allowed, onSupportBundleFailed }: AppDispatchOptions) {
  const lanes = new Map<string, Lane>();
  return async (action: string, args?: Record<string, unknown>): Promise<unknown> => {
    if (action === SUPPORT_BUNDLE_ACTION) {
      if (!allowed.includes(action)) return { ok: false, error: `action '${action}' not in manifest allowlist` };
      const gate = bundleGates.get(appId) ?? { inflight: null, until: 0 };
      bundleGates.set(appId, gate);
      // A call while one runs shares its result; after a download, saved or failed, a cooldown refuses quietly.
      if (gate.inflight) return gate.inflight;
      if (Date.now() < gate.until) return { ok: false, error: 'cooldown' };
      gate.inflight = (async () => {
        const saved = await downloadSupportBundle();
        if (!saved) {
          onSupportBundleFailed?.();
          gate.until = Date.now() + BUNDLE_RETRY_MS;
          return { ok: false, error: 'support bundle download failed' };
        }
        gate.until = Date.now() + BUNDLE_COOLDOWN_MS;
        return { ok: true, result: { saved: true } };
      })().finally(() => { gate.inflight = null; });
      return gate.inflight;
    }
    const renderCapture = getRenderCapture();
    const send = () => postService<unknown>('/apps-api/dispatch', { appId, action, args: args ?? {}, ...(renderCapture ? { renderCapture } : {}) });
    // A write to a target with drag steps is ordered per target; every other call goes straight out.
    if (ORDERED_ACTIONS.has(action) && args && typeof args.id === 'string') {
      return new Promise<unknown>((resolve, reject) => {
        enqueueOrdered(lanes, `${action}|${args.id as string}`, { args, send, settle: resolve, fail: reject }, args.live === true);
      });
    }
    return send();
  };
}
