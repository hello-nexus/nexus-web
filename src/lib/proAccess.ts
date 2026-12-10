import { useSyncExternalStore } from 'react';
import type { BillingMe } from '../api/billingBackend';

// The signed-in account's billing state as the app last read it, shared so the sidebar's PRO badge follows a
// subscribe or cancel made on the Billing tab without a read of its own.
let latest: BillingMe | null = null;
// Counts sign-outs and account switches; a billing call records the epoch it started in.
let epoch = 0;
const listeners = new Set<() => void>();

function publish(me: BillingMe | null): void {
  if (latest === me) return;
  latest = me;
  for (const listener of listeners) listener();
}

/** The account epoch now, taken by a billing call before it asks. */
export function billingEpoch(): number {
  return epoch;
}

/** Records an account state a billing call answered with. One that started before the last sign-out or switch is dropped: it belongs to the account that left. */
export function noteBillingMe(me: BillingMe, startedIn: number): void {
  if (startedIn === epoch) publish(me);
}

/** Forgets the account on sign-out or switch, and closes the epoch so no call still in flight can bring it back. */
export function resetProAccess(): void {
  epoch += 1;
  publish(null);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** True for an account billing is on for that holds a paid or a complimentary plan. */
export function hasProAccess(me: BillingMe | null): boolean {
  return me !== null && me.enabled && (me.access === 'subscription' || me.access === 'complimentary');
}

/** Whether the signed-in account has Pro access, from the last billing state the app read. */
export function useHasProAccess(): boolean {
  return useSyncExternalStore(subscribe, () => hasProAccess(latest), () => false);
}
