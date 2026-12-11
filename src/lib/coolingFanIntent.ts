const STAGED_EVENT = 'nexus-cooling-fan-staged';
export const COOLING_FAN_INTENT_MS = 10_000;

// A fan another page asked the Cooling page to select; expires so a request the page never took cannot reselect on a later visit.
let pending: { id: string; at: number } | null = null;

export function requestCoolingFan(id: string, now = Date.now()): void {
  pending = { id, at: now };
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(STAGED_EVENT));
}

export function takeCoolingFan(now = Date.now()): string | null {
  const req = pending;
  pending = null;
  return req && now - req.at <= COOLING_FAN_INTENT_MS ? req.id : null;
}

/** Fires when a fan is requested, for a Cooling page that is already open. */
export function onCoolingFanRequested(handler: () => void): () => void {
  const listener = () => handler();
  window.addEventListener(STAGED_EVENT, listener);
  return () => window.removeEventListener(STAGED_EVENT, listener);
}
