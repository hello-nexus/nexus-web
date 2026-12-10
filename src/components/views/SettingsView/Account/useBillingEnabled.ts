import { useEffect, useState } from 'react';
import type { BillingBackend } from '../../../../api/billingBackend';

/**
 * True once the account's own billing state says billing is on; one read, no config. For a link that only
 * needs the switch: its own module, so a page header can use it without the billing section's code.
 */
export function useBillingEnabled(backend: BillingBackend, accountKey: string | null): boolean {
  const [enabledFor, setEnabledFor] = useState<string | null>(null);
  useEffect(() => {
    if (accountKey === null) return undefined;
    let cancelled = false;
    void backend.getMe().then((me) => {
      if (!cancelled) setEnabledFor(me.ok && me.data.enabled ? accountKey : null);
    });
    return () => { cancelled = true; };
  }, [backend, accountKey]);
  return accountKey !== null && enabledFor === accountKey;
}
