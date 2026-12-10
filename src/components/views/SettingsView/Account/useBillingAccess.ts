import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { BillingBackend } from '../../../../api/billingBackend';
import {
  createBillingSession, type BillingAccess, type BillingCheckoutReturn, type BillingController, type BillingSession,
} from './billingSession';

export type { BillingAccess, BillingCheckoutReturn, BillingController, BillingOn, BillingWaiting } from './billingSession';

const LOADING: BillingAccess = { status: 'loading' };
const OFF: BillingAccess = { status: 'off' };

/** A session's state for the account the caller means: until the session has turned to that account, it is unknown (or off for nobody). */
export function useBillingSession(session: BillingSession, accountKey: string | null): { access: BillingAccess; controller: BillingController } {
  const access = useSyncExternalStore(session.subscribe, session.getAccess, session.getAccess);
  const shown = session.getAccountKey() === accountKey ? access : accountKey === null ? OFF : LOADING;
  return { access: shown, controller: session.controllerFor(accountKey) };
}

/**
 * Billing for the account named by `accountKey` (null = signed out), held for as long as the caller stays
 * mounted: the website's page uses this. `checkoutReturn` is how Stripe sent the browser back to the page.
 */
export function useBillingAccess(backend: BillingBackend, accountKey: string | null, checkoutReturn: BillingCheckoutReturn | null = null) {
  const session = useMemo(() => createBillingSession(backend), [backend]);
  useEffect(() => {
    session.setAccount(accountKey, checkoutReturn);
  }, [session, accountKey, checkoutReturn]);
  // Leaving stops the session's wait; a remount starts from a fresh read.
  useEffect(() => () => session.setAccount(null), [session]);
  return useBillingSession(session, accountKey);
}
