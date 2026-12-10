import { useCallback, useEffect, useState } from 'react';
import { fetchCloudAccounts } from '../api/cloud';
import { localBillingBackend } from '../api/localBillingBackend';
import type { BillingMe } from '../api/billingBackend';
import type { WingmanStatus } from '../api/wingman';
import { cloudListed, wingmanCloudState, type WingmanCloudState } from '../components/views/WingmanPage/wingmanCloud';

interface AccountRead {
  signedIn: boolean | null;
  me: BillingMe | null;
  billingEnabled: boolean | null;
}

const UNREAD: AccountRead = { signedIn: null, me: null, billingEnabled: null };

/**
 * Wingman Cloud's usage and unavailable reason for the Wingman surfaces. Reads the account and its billing state
 * once the service lists a cloud provider; `refresh` reads them again (after an ask, which spends allowance).
 * `canOpenBilling` says whether a notice may link to Account > Billing.
 */
export function useWingmanCloud(enabled: boolean, status: WingmanStatus | null): WingmanCloudState & { canOpenBilling: boolean; refresh: () => Promise<void> } {
  const [account, setAccount] = useState<AccountRead>(UNREAD);
  const active = enabled && cloudListed(status);

  const refresh = useCallback(async () => {
    if (!active) return;
    const [accounts, me] = await Promise.all([fetchCloudAccounts().catch(() => null), localBillingBackend.getMe()]);
    setAccount({
      signedIn: accounts ? accounts.activeAccountId != null : null,
      me: me.ok && me.data.enabled ? me.data : null,
      billingEnabled: me.ok ? me.data.enabled : null,
    });
  }, [active]);

  useEffect(() => { void refresh(); }, [refresh]);

  const read = active ? account : UNREAD;
  const state = wingmanCloudState({ status, ...read });
  // The way out is the sign-in form for a signed-out user, else the Billing tab, which exists only while billing is on.
  const canOpenBilling = state.unavailable?.reason === 'signed_out' || read.me !== null;
  return { ...state, canOpenBilling, refresh };
}
