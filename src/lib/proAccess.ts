import { useSyncExternalStore } from 'react';
import type { BillingMe } from '../api/billingBackend';

// The signed-in account's billing state as the app last read it, shared so the sidebar's PRO badge follows a
// subscribe or cancel made on the Billing tab without a read of its own.
let latest: BillingMe | null = null;
const listeners = new Set<() => void>();

/** Records the account's billing state after any billing read or change; null on sign-out. */
export function noteBillingMe(me: BillingMe | null): void {
  if (latest === me) return;
  latest = me;
  for (const listener of listeners) listener();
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
