import { postService } from '../api/service';
import { downloadSupportBundle } from '../api/diagnostics';
import { getRenderCapture } from './renderCapture';
import { beginSwitchDispatch, PROFILE_SWITCH_ACTION } from './appDispatchIdle';
import { OPEN_PLACE_ACTION, OPEN_GESTURE_WINDOW_MS, parseOpenPlaceAnswer, requestOpenPlace } from './appOpenPlace';
import { askUser, dropConfirmsFor, needsConfirmation, type ConfirmOutcome } from './appConfirm';

/** Host actions the web host performs itself because the result is a browser download. */
export const SUPPORT_BUNDLE_ACTION = 'diagnostics.supportBundle';

/** What the host knows about the call: how long ago the user last acted on the calling app (any press, pick or change in its UI, menus and popovers included). */
export interface DispatchContext { sinceGestureMs: number }

interface AppDispatchOptions {
  appId: string;
  /** The name the user knows the app by, shown in the confirmation dialog. */
  appName?: string;
  /** The manifest's capabilities.dispatch allowlist; a host-handled action runs only when listed. */
  allowed: readonly string[];
  /** An editor or catalog preview: it is attached to nothing, so it may not move the window. */
  unattached?: boolean;
  /** Called when the support bundle download fails. */
  onSupportBundleFailed?: () => void;
}

// The service rate-limits a bundle per app; the web host runs it itself, so it gates the same way.
const BUNDLE_COOLDOWN_MS = 30_000;
// A failed download cools down briefly, so a failing app cannot loop the route.
const BUNDLE_RETRY_MS = 5_000;
interface BundleGate { inflight: Promise<unknown> | null; until: number }
const bundleGates = new Map<string, BundleGate>();

interface ConfirmMint { ok?: boolean; token?: string }
interface ConfirmCheck { ok?: boolean; standing?: boolean; canRemember?: boolean }

const NOT_CONFIRMED: Record<Exclude<ConfirmOutcome, 'yes' | 'yesAlways'>, string> = {
  expired: 'the confirmation was not answered in time',
  dropped: 'the app closed before the confirmation was answered',
  no: 'declined by the user',
  busy: 'a confirmation for this app is already open',
  cooling: 'the user declined a moment ago',
  noHost: 'there is no Nexus window to confirm in',
};

/** Test seam: forget every app's in-flight bundle and cooldown. */
export function _resetSupportBundleGatesForTests(): void {
  bundleGates.clear();
}

/** Actions whose calls for one `id` are sent in issue order, because a slider drag issues many of them. */
const ORDERED_ACTIONS: ReadonlySet<string> = new Set(['displays.setBrightness']);

const TIMED_OUT = { ok: false, error: 'the service did not answer in time' };

/** The answer a drag step gets when a newer step or the committing call replaced it before it was sent. */
const SUPERSEDED = { ok: true, result: { status: 'superseded' } };

/**
 * Minimum gap between two drag steps sent for one target. The service limits an app's calls per second across
 * everything it dispatches, polls included; this gap keeps a drag to half of that limit, which leaves the rest for
 * the committing call, the widget's reads and a second target. The service also counts drag steps in their own
 * bucket, so a drag cannot starve the commit even if this host pacing were bypassed.
 */
export const LIVE_STEP_INTERVAL_MS = 100;

/** A send that has not answered by now is abandoned so the lane moves on; a request to the local service normally answers almost at once. */
export const LANE_SEND_TIMEOUT_MS = 10_000;

interface QueuedCall { live: boolean; seq: number; send: (signal: AbortSignal, seq: number) => Promise<unknown>; settle: (v: unknown) => void }
interface Lane { busy: boolean; queue: QueuedCall[]; nextLiveAt: number; timer: ReturnType<typeof setTimeout> | null; seq: number }

// Names this page load to the service, which compares call numbers only within one page load and target.
const EPOCH = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

// Module level, so a dispatcher rebuilt while a drag is under way (the Marketplace views rebuild it when a dependency
// changes identity) keeps the same queue and the order holds. Keyed by app and target; the map is bounded by those.
const lanes = new Map<string, Lane>();

/** Test seam: forget every lane and its pending timer. */
export function _resetDispatchLanesForTests(): void {
  for (const lane of lanes.values()) if (lane.timer) clearTimeout(lane.timer);
  lanes.clear();
}

/**
 * Orders the calls that drive one target (an app, an action and its `id`). A call with `live: true` is a drag step:
 * it waits for the call in flight, is paced to one per LIVE_STEP_INTERVAL_MS, and a newer step or any committing call
 * queued behind it replaces it. The committing call is sent only after every earlier call has answered and is never
 * paced, so a step issued before it can never reach the service after it. Every POST is its own request with no
 * delivery order, so the order has to come from sending one at a time.
 */
function enqueueOrdered(key: string, call: Omit<QueuedCall, 'live' | 'seq'>, live: boolean): void {
  const lane = lanes.get(key) ?? { busy: false, queue: [], nextLiveAt: 0, timer: null, seq: 0 };
  lanes.set(key, lane);
  // Numbered in the order the widget issued the calls. The service drops a call numbered before one it already committed,
  // which covers a step whose request was abandoned here but is still being processed there.
  const entry: QueuedCall = { ...call, live, seq: ++lane.seq };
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
  pumpLane(lane);
}

function pumpLane(lane: Lane): void {
  if (lane.busy) return;
  const next = lane.queue[0];
  if (!next) return;
  if (next.live) {
    const wait = lane.nextLiveAt - Date.now();
    if (wait > 0) {
      lane.timer ??= setTimeout(() => { lane.timer = null; pumpLane(lane); }, wait);
      return;
    }
    lane.nextLiveAt = Date.now() + LIVE_STEP_INTERVAL_MS;
  }
  lane.queue.shift();
  lane.busy = true;
  const abort = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; abort.abort(); }, LANE_SEND_TIMEOUT_MS);
  // The widget gets a result, never a rejection: a call that failed or went unanswered settles as { ok: false, error }.
  next.send(abort.signal, next.seq)
    .then(
      (v) => next.settle(timedOut ? TIMED_OUT : v),
      (e: unknown) => next.settle({ ok: false, error: e instanceof Error ? e.message : 'dispatch failed' }),
    )
    .finally(() => { clearTimeout(timer); lane.busy = false; pumpLane(lane); });
}

/**
 * Builds the host dispatch for one app. diagnostics.supportBundle is handled
 * here (same download as the Diagnostics page button); every other action goes
 * to the service. Both resolve the { ok, result } envelope.
 */
export function createAppDispatch({ appId, appName, allowed, unattached, onSupportBundleFailed }: AppDispatchOptions) {
  // Ties this widget's open questions to it, so they are withdrawn when it unmounts.
  const owner = {};
  let disposed = false;
  const dispatch = async (action: string, args?: Record<string, unknown>, context?: DispatchContext): Promise<unknown> => {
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
    if (action === OPEN_PLACE_ACTION && !renderCapture) {
      if (disposed || unattached) return { ok: false, error: 'a preview cannot open pages' };
      if (!((context?.sinceGestureMs ?? Number.POSITIVE_INFINITY) <= OPEN_GESTURE_WINDOW_MS)) return { ok: false, error: 'opening a page needs a click or key press on the app just before' };
    }
    // An action that acts on the user's machine needs the user's yes to this exact call. A render capture never asks:
    // the service answers it with a preview, so nothing is shown and nothing runs.
    let confirmToken: string | undefined;
    if (needsConfirmation(action) && !renderCapture) {
      if (!allowed.includes(action)) return { ok: false, error: `action '${action}' not in manifest allowlist` };
      const callArgs = args ?? {};
      // The service decides first: a call it would refuse is never put to the user, and an app the user allowed for good runs without a dialog.
      const check = await postService<ConfirmCheck>('/apps-api/confirm/check', { appId, action, args: callArgs });
      // A refusal answers null, like any refused dispatch.
      if (!check?.ok) return null;
      if (disposed) return { ok: false, error: NOT_CONFIRMED.dropped };
      if (!check.standing) {
        const outcome = await askUser({ appId, appName: appName || appId, action, args: callArgs, rememberable: check.canRemember === true }, owner);
        if (outcome !== 'yes' && outcome !== 'yesAlways') return { ok: false, error: NOT_CONFIRMED[outcome] };
        const minted = await postService<ConfirmMint>('/apps-api/confirm', { appId, action, args: callArgs, ...(outcome === 'yesAlways' ? { remember: true } : {}) });
        if (!minted?.ok || !minted.token) return null;
        confirmToken = minted.token;
      }
    }
    const request = { appId, action, args: args ?? {}, ...(renderCapture ? { renderCapture } : {}), ...(confirmToken ? { confirmToken } : {}) };
    const send = (signal?: AbortSignal, seq?: number) => {
      const body = seq === undefined ? request : { ...request, epoch: EPOCH, seq };
      return signal ? postService<unknown>('/apps-api/dispatch', body, signal) : postService<unknown>('/apps-api/dispatch', body);
    };
    // Only a profile switch ends in an app-data reset, so only it holds one back.
    const done = action === PROFILE_SWITCH_ACTION ? beginSwitchDispatch() : () => {};
    try {
      // A write to a target with drag steps is ordered per target; every other call goes straight out.
      if (ORDERED_ACTIONS.has(action) && args && typeof args.id === 'string') {
        return await new Promise<unknown>((resolve) => {
          enqueueOrdered(`${appId}|${action}|${args.id as string}`, { send, settle: resolve }, args.live === true);
        });
      }
      const answer = await send();
      if (action === OPEN_PLACE_ACTION && !renderCapture && !disposed) {
        const req = parseOpenPlaceAnswer(answer);
        if (req && !requestOpenPlace(req)) return { ok: true, result: { ok: false, message: 'there is no Nexus window to open it in' } };
      }
      return answer;
    } finally {
      done();
    }
  };
  return Object.assign(dispatch, { dispose: () => { disposed = true; dropConfirmsFor(owner); } });
}
