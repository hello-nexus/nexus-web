import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchCloudAccounts, type CloudAccountSummary } from '../api/cloud';
import type { MultiplexContextValue } from './useMultiplexSocket';

export interface UseCloudAccountsResult {
  activeAccountId: string | null;
  activeAccount: CloudAccountSummary | null;
  /** True once the first fetch has finished, whether or not it succeeded. */
  loaded: boolean;
  /** True once a fetch has succeeded; a failed or pending one leaves it false, so the active account is not yet known. */
  fetched: boolean;
  refresh: () => Promise<void>;
}

/** Service topic fired on login, logout, switch, or a recovery its own poll loop approved. */
const CLOUD_ACCOUNTS_TOPIC = 'cloud/accounts';

// Login/register/logout/password/username/privacy/delete/avatar all run
// through AuthBackend (api/authBackend.ts + api/localServiceBackend.ts) -
// this hook only tracks which account (if any) is active, for the account
// page gate and the top-bar identity chip.
export function useCloudAccounts(enabled: boolean, multiplex: MultiplexContextValue | null = null): UseCloudAccountsResult {
  const [accounts, setAccounts] = useState<CloudAccountSummary[]>([]);
  const [activeAccountId, setActiveAccountId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [fetched, setFetched] = useState(false);

  const refresh = useCallback(async () => {
    const data = await fetchCloudAccounts();
    if (data) {
      setAccounts(data.accounts ?? []);
      setActiveAccountId(data.activeAccountId ?? null);
      setFetched(true);
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
  }, [enabled, refresh]);

  // The service signs in on its own when a recovery link is opened after the
  // dialog that started it closed, so the active account is refetched on push.
  // The two callbacks are stable; the context object re-keys on every
  // connection-state change and would resubscribe each time.
  const subscribe = multiplex?.subscribe;
  const unsubscribe = multiplex?.unsubscribe;
  useEffect(() => {
    if (!enabled || !subscribe || !unsubscribe) return;
    const onChanged = () => { void refresh(); };
    subscribe(CLOUD_ACCOUNTS_TOPIC, onChanged);
    return () => unsubscribe(CLOUD_ACCOUNTS_TOPIC, onChanged);
  }, [enabled, subscribe, unsubscribe, refresh]);

  const activeAccount = useMemo(
    () => accounts.find(a => a.accountId === activeAccountId) ?? null,
    [accounts, activeAccountId],
  );

  // refresh is already useCallback-stable, so this object only gets a new
  // reference when activeAccountId/activeAccount actually change - not on
  // every render of a caller like Dashboard.tsx. Consumers that depend on
  // the whole returned object (e.g. an effect's dependency array) need that
  // stability to avoid re-firing on unrelated re-renders.
  return useMemo(() => ({
    activeAccountId, activeAccount, loaded, fetched, refresh,
  }), [activeAccountId, activeAccount, loaded, fetched, refresh]);
}
