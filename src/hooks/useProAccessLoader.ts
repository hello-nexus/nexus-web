import { useEffect } from 'react';
import { localBillingBackend } from '../api/localBillingBackend';
import { noteBillingMe } from '../lib/proAccess';

/**
 * Reads the billing state of the account named by `accountId` once it is signed in, for the sidebar's PRO
 * badge, and forgets it on sign-out or an account switch. Null makes no request.
 */
export function useProAccessLoader(accountId: string | null): void {
  useEffect(() => {
    if (accountId === null) return undefined;
    // localBillingBackend records every state it reads.
    void localBillingBackend.getMe();
    return () => noteBillingMe(null);
  }, [accountId]);
}
