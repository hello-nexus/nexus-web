import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchCloudAccounts } from '../api/cloud';
import type { WingmanStatus } from '../api/wingman';
import { useAppBilling } from '../lib/appBilling';
import { cloudListed, wingmanCloudState, type WingmanCloudState } from '../components/views/WingmanPage/wingmanCloud';

export interface WingmanCloud extends WingmanCloudState {
  /** Whether a notice may link to Account > Billing: the sign-in form for a signed-out user, else the tab, which exists only while billing is on. */
  canOpenBilling: boolean;
  /** When the account's billing state last changed (epoch ms); zero while billing is off. A change means the provider's availability may have, too. */
  billingReadAt: number;
  /** Reads the account and its billing state again (after an ask, which spends allowance). */
  refresh: () => Promise<void>;
}

/**
 * Wingman Cloud's usage and unavailable reason for the Wingman surfaces, from the service's Wingman status and
 * the app's billing state. Asks who is signed in once the service lists a cloud provider.
 */
export function useWingmanCloud(enabled: boolean, status: WingmanStatus | null): WingmanCloud {
  const { access, controller } = useAppBilling();
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const active = enabled && cloudListed(status);

  const readAccount = useCallback(async () => {
    if (!active) return;
    const accounts = await fetchCloudAccounts().catch(() => null);
    setSignedIn(accounts ? accounts.activeAccountId != null : null);
  }, [active]);

  useEffect(() => { void readAccount(); }, [readAccount]);

  const refresh = useCallback(async () => {
    if (!active) return;
    await Promise.all([readAccount(), controller.reload()]);
  }, [active, readAccount, controller]);

  const on = active && access.status === 'on' ? access : null;
  const state = wingmanCloudState({
    status,
    signedIn: active ? signedIn : null,
    me: on ? on.me : null,
    billingEnabled: !active || access.status === 'loading' ? null : access.status === 'on',
  });
  const canOpenBilling = state.unavailable?.reason === 'signed_out' || on !== null;
  return { ...state, canOpenBilling, billingReadAt: on ? on.readAt : 0, refresh };
}

/**
 * Reads the Wingman status again whenever the account's billing state changes after the first render: a
 * subscription that just landed makes the cloud provider available, and the page should show it at once.
 */
export function useRefreshOnBillingChange(billingReadAt: number, refresh: () => Promise<unknown>): void {
  const seen = useRef(billingReadAt);
  useEffect(() => {
    if (seen.current === billingReadAt) return;
    seen.current = billingReadAt;
    void refresh();
  }, [billingReadAt, refresh]);
}
