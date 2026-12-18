import { useCallback, useEffect, useMemo, useState } from 'react';
import { errorKey } from '../shared/userMessages';
import { directApiBackend } from '../../api/directApiBackend';
import type { AuthAccount, AuthBackend } from '../../api/authBackend';
import { Button } from '../../components/common/Button/Button';
import { Notice } from '../../components/common/Notice/Notice';
import { Tabs, type TabDef } from '../../components/common/Tabs/Tabs';
import { SignInForm } from '../../components/views/SettingsView/Account/SignInForm';
import { useTranslation } from '../../lib/i18n';
import { sanitizeDisplayText } from '../shared/encoding';
import { resolveConsoleOrigin } from '../shared/embedProtocol';
import { AuditTab } from './AuditTab';
import { ClaimTab } from './ClaimTab';
import { HistoryTab } from './HistoryTab';
import { createRepApiClient, RepApiError, type AssistMe, type RepApiClient } from './repApi';
import styles from './RepApp.module.scss';

type RepViewTab = 'claim' | 'history' | 'audit';

export interface RepAppProps {
  authBackend?: AuthBackend;
  apiClient?: RepApiClient;
  /** Exact console origin override (tests, hosts whose ports differ). */
  consoleOrigin?: string;
}

export function RepApp({ authBackend = directApiBackend, apiClient, consoleOrigin }: RepAppProps) {
  const { t } = useTranslation();
  const api = useMemo(() => apiClient ?? createRepApiClient(), [apiClient]);
  const frameOrigin = useMemo(
    () =>
      resolveConsoleOrigin(
        window.location,
        consoleOrigin ?? (import.meta.env.VITE_ASSIST_CONSOLE_ORIGIN as string | undefined),
      ),
    [consoleOrigin],
  );

  const [account, setAccount] = useState<AuthAccount | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [me, setMe] = useState<AssistMe | null>(null);
  const [noAccess, setNoAccess] = useState(false);
  const [activeTab, setActiveTab] = useState<RepViewTab>('claim');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAccess = useCallback(async () => {
    setError(null);
    setNoAccess(false);
    try {
      setMe(await api.getMe());
    } catch (err) {
      setMe(null);
      if (err instanceof RepApiError && err.status === 403) setNoAccess(true);
      else setError(t(errorKey(err, 'rep')));
    }
  }, [api, t]);

  const checkSession = useCallback(async () => {
    setCheckingAuth(true);
    try {
      const acc = await authBackend.getAccount();
      setAccount(acc);
      if (acc) {
        await loadAccess();
      }
    } finally {
      setCheckingAuth(false);
    }
  }, [authBackend, loadAccess]);

  useEffect(() => {
    void checkSession();
  }, [checkSession]);

  const handleSignOut = async () => {
    setBusy(true);
    try {
      await authBackend.logout();
      setAccount(null);
      setMe(null);
      setNoAccess(false);
    } finally {
      setBusy(false);
    }
  };

  const tabKeys: RepViewTab[] = me?.seeAllSessions ? ['claim', 'history', 'audit'] : ['claim', 'history'];
  const tabs: TabDef[] = tabKeys.map((key) => ({ key, label: t(`assist.rep.tabs.${key}`) }));
  const shownTab = tabKeys.includes(activeTab) ? activeTab : 'claim';

  if (checkingAuth) {
    return (
      <main className={styles.shell}>
        <div className={styles.container}>
          <p className={styles.subtitle}>{t('assist.rep.loading')}</p>
        </div>
      </main>
    );
  }

  if (!account) {
    return (
      <main className={styles.shell}>
        <div className={styles.authWrap}>
          <section className={styles.card}>
            <h1 className={styles.title}>{t('assist.rep.title')}</h1>
            <p className={styles.subtitle}>{t('assist.rep.signInSubtitle')}</p>
            <SignInForm
              backend={authBackend}
              showHeading={false}
              onSuccess={() => void checkSession()}
            />
          </section>
        </div>
      </main>
    );
  }

  return (
    <main className={styles.shell}>
      <div className={styles.container}>
        <header className={styles.header}>
          <div className={styles.headerTitle}>
            <h1 className={styles.title}>{t('assist.rep.title')}</h1>
            <p className={styles.subtitle}>
              {me
                ? t('assist.rep.signedInBrand', {
                    email: account.email,
                    brand: sanitizeDisplayText(me.brandName, 80),
                  })
                : account.email}
            </p>
          </div>
          <div className={styles.headerActions}>
            <Button type="button" tone="neutral" size="sm" loading={busy} onClick={() => void handleSignOut()}>
              {t('assist.rep.signOut')}
            </Button>
          </div>
        </header>

        {error && (
          <Notice tone="critical" role="alert">
            {error}
          </Notice>
        )}

        {noAccess && (
          <Notice tone="info" role="status">
            {t('assist.rep.noAccess')}
          </Notice>
        )}

        {me && (
          <>
            <Tabs
              tabs={tabs}
              activeKey={shownTab}
              ariaLabel={t('assist.rep.tabs.ariaLabel')}
              onChange={(key) => setActiveTab(key as RepViewTab)}
            />
            {shownTab === 'claim' && <ClaimTab api={api} consoleOrigin={frameOrigin} />}
            {shownTab === 'history' && <HistoryTab api={api} />}
            {shownTab === 'audit' && <AuditTab api={api} />}
          </>
        )}
      </div>
    </main>
  );
}
