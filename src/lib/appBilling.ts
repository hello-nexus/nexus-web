import { useEffect } from 'react';
import { localBillingBackend } from '../api/localBillingBackend';
import { createBillingSession } from '../components/views/SettingsView/Account/billingSession';
import { useBillingSession } from '../components/views/SettingsView/Account/useBillingAccess';
import { DEV_TOOLS } from './devTools';
import { INTERNAL_ALPHA } from './internalAlpha';
import { OFFICIAL_BUILD } from './officialBuild';
import { hasProAccess } from './proAccess';

/**
 * The signed-in account's billing state for the whole app: one read feeds the Billing tab, the Wingman Cloud
 * surfaces and the sidebar's PRO badge, and a checkout started anywhere is waited on everywhere.
 */
export const appBilling = createBillingSession(localBillingBackend);

/**
 * Points the app's billing state at the signed-in account; mounted once, by the dashboard. Only a build that
 * carries Billing (dev tools or internal alpha, with the build credential) ever asks: in any other build, and
 * while offline or signed out, no request is made and billing is off.
 */
export function useAppBillingLoader(accountId: string | null, online: boolean): void {
  const key = OFFICIAL_BUILD && (DEV_TOOLS || INTERNAL_ALPHA) && online ? accountId : null;
  useEffect(() => {
    appBilling.setAccount(key);
  }, [key]);
  useEffect(() => () => appBilling.setAccount(null), []);
}

/** The app's billing state and the controller for the account it belongs to. */
export function useAppBilling() {
  return useBillingSession(appBilling, appBilling.getAccountKey());
}

/** Whether the signed-in account has Pro access, from the app's billing state. */
export function useHasProAccess(): boolean {
  const { access } = useAppBilling();
  return access.status === 'on' && hasProAccess(access.me);
}
