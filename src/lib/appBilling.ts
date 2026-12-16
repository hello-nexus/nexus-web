import type { BillingAccess, BillingController } from '../components/views/SettingsView/Account/billingSession';
import { WINGMAN_BUILD } from './wingmanBuild';
import { useAppBilling as useAppBillingLive, useAppBillingLoader as useAppBillingLoaderLive, useHasProAccess as useHasProAccessLive } from './appBillingLive';

// The app's billing state, in the builds that carry Billing (see lib/wingmanBuild). The public flavor gets the
// inert answers below, so the billing session and its clients are never bundled: billing is off, nobody has Pro.

const OFF: BillingAccess = { status: 'off' };
const NO_CONTROLLER: BillingController = {
  setMe: () => {},
  reload: () => Promise.resolve(),
  reloadConfig: () => Promise.resolve(),
  checkout: () => Promise.resolve(null),
  changeCard: () => Promise.resolve(null),
  embedCompleted: () => {},
  closeEmbed: () => {},
  openEmbedInBrowser: () => Promise.resolve(null),
  reopenCheckout: () => {},
  stopWaiting: () => {},
  clearTimedOut: () => {},
};
const NO_BILLING = { access: OFF, controller: NO_CONTROLLER };

/** Points the app's billing state at the signed-in account; mounted once, by the dashboard. */
export const useAppBillingLoader: (accountId: string | null, online: boolean) => void = WINGMAN_BUILD ? useAppBillingLoaderLive : () => {};

/** The app's billing state and the controller for the account it belongs to. */
export const useAppBilling: () => { access: BillingAccess; controller: BillingController } = WINGMAN_BUILD ? useAppBillingLive : () => NO_BILLING;

/** Whether the signed-in account has Pro access, from the app's billing state. */
export const useHasProAccess: () => boolean = WINGMAN_BUILD ? useHasProAccessLive : () => false;
