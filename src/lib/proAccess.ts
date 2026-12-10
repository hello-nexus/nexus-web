import type { BillingMe } from '../api/billingBackend';

/** True for an account billing is on for that holds a paid or a complimentary plan. */
export function hasProAccess(me: BillingMe | null): boolean {
  return me !== null && me.enabled && (me.access === 'subscription' || me.access === 'complimentary');
}
