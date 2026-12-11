/** The SDK action that asks the Nexus window to open a page; the service validates, the host navigates. */
export const OPEN_PLACE_ACTION = 'nexus.open';

const OPEN_PLACE_EVENT = 'nexus-open-place';

export interface OpenPlaceRequest { place: string; params?: Record<string, string> }

/** Reads the service's answer to nexus.open: the place and params it kept, or null when it refused. */
export function parseOpenPlaceAnswer(answer: unknown): OpenPlaceRequest | null {
  if (typeof answer !== 'object' || answer === null) return null;
  const outer = answer as { ok?: unknown; result?: unknown };
  if (outer.ok !== true || typeof outer.result !== 'object' || outer.result === null) return null;
  const r = outer.result as { ok?: unknown; place?: unknown; with?: unknown };
  if (r.ok !== true || typeof r.place !== 'string') return null;
  const params: Record<string, string> = {};
  if (typeof r.with === 'object' && r.with !== null) {
    for (const [k, v] of Object.entries(r.with)) if (typeof v === 'string') params[k] = v;
  }
  return { place: r.place, params };
}

let listeners = 0;

/** False when no navigation host is mounted (a panel or kiosk surface), so nothing could open. */
export function requestOpenPlace(req: OpenPlaceRequest): boolean {
  if (typeof window === 'undefined' || listeners === 0) return false;
  window.dispatchEvent(new CustomEvent<OpenPlaceRequest>(OPEN_PLACE_EVENT, { detail: req }));
  return true;
}

export function onOpenPlace(handler: (req: OpenPlaceRequest) => void): () => void {
  const listener = (e: Event) => handler((e as CustomEvent<OpenPlaceRequest>).detail);
  window.addEventListener(OPEN_PLACE_EVENT, listener);
  listeners++;
  return () => { listeners--; window.removeEventListener(OPEN_PLACE_EVENT, listener); };
}

const GESTURE_WINDOW_MS = 5_000;
let lastGestureAt = Number.NEGATIVE_INFINITY;

// The worker's UI is rendered in this document, so the user's click or key press on it lands here.
if (typeof window !== 'undefined') {
  const note = (e: Event) => { if (e.isTrusted) lastGestureAt = Date.now(); };
  for (const type of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(type, note, { capture: true, passive: true });
}

/** True when the user clicked, tapped or pressed a key a moment ago, so an app cannot navigate on its own. */
export function hasRecentUserGesture(now = Date.now()): boolean {
  return now - lastGestureAt <= GESTURE_WINDOW_MS;
}

/** Test seam: pretend the last gesture happened at `at`. */
export function _setLastGestureForTests(at: number): void {
  lastGestureAt = at;
}
