// Held in memory only: the intent has to survive the trip to Account > Billing (sign-in, checkout) inside one
// session, and must never outlive it or reach disk.
const INTENT_TTL_MS = 30 * 60 * 1000;
// The hop from the reveal to the mounted setup is short; a longer arrival could hijack a later visit.
const ARRIVAL_TTL_MS = 2 * 60 * 1000;

let intentAt: number | null = null;
let arrivalAt: number | null = null;
const listeners = new Set<() => void>();

function setArrival(next: number | null): void {
  if (arrivalAt === next) return;
  arrivalAt = next;
  listeners.forEach((listener) => listener());
}

/** useSyncExternalStore pair for the arrival: the time it was set, or null. */
export function subscribeWingmanProArrival(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function getWingmanProArrivalAt(): number | null { return arrivalAt; }

/** True while an arrival set at `at` is still fresh. */
export function wingmanProArrivalFresh(at: number | null, now = Date.now()): boolean { return live(at, ARRIVAL_TTL_MS, now); }

const live = (at: number | null, ttl: number, now: number) => at !== null && now - at < ttl;

/** The user chose Wingman Pro in the Wingman setup and left to sign in or subscribe. */
export function markWingmanProIntent(now = Date.now()): void { intentAt = now; }

export function hasWingmanProIntent(now = Date.now()): boolean { return live(intentAt, INTENT_TTL_MS, now); }

/** Drops the choice and any pending arrival. */
export function clearWingmanProIntent(): void { intentAt = null; setArrival(null); }

export function clearWingmanProArrival(): void { setArrival(null); }

/** Turns a live intent into an arrival at the Wingman setup; true when there was one to turn. */
export function convertWingmanProIntentToArrival(now = Date.now()): boolean {
  if (!hasWingmanProIntent(now)) return false;
  intentAt = null;
  setArrival(now);
  return true;
}

/** True while an arrival from a sign-in or subscribe that began in the setup is fresh. */
export function hasWingmanProArrival(now = Date.now()): boolean { return live(arrivalAt, ARRIVAL_TTL_MS, now); }

/** What a change of the signed-in account does to a held intent. */
export function stepIntentAccount(prev: string | null, next: string | null, intent: boolean): 'route' | 'clear' | 'none' {
  if (prev === next || !intent) return 'none';
  return prev === null ? 'route' : 'clear';
}

/** Where a completed sign-in goes: back to Wingman only for a sign-in from signed out with a Wingman Pro choice held. */
export function signedInDestination(wasSignedOut: boolean, choiceHeld: boolean): 'wingman' | 'account' {
  return wasSignedOut && choiceHeld ? 'wingman' : 'account';
}

export interface IntentBilling { status: string; embed?: unknown; waiting?: unknown; pro?: boolean; timedOut?: boolean }

/** True when a checkout that was open or awaited has closed without the account turning Pro; a wait that gave up on its own stays valid. */
export function checkoutAbandoned(prev: IntentBilling, next: IntentBilling): boolean {
  if (prev.status !== 'on' || next.status !== 'on' || next.pro || next.embed || next.waiting || next.timedOut) return false;
  return Boolean(prev.embed || prev.waiting);
}
