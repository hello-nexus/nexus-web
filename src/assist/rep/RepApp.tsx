import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { directApiBackend } from '../../api/directApiBackend';
import type { AuthAccount, AuthBackend } from '../../api/authBackend';
import { Button } from '../../components/common/Button/Button';
import { Notice, NoticeHeadline, NoticeSecondary } from '../../components/common/Notice/Notice';
import { Tabs, type TabDef } from '../../components/common/Tabs/Tabs';
import { SignInForm } from '../../components/views/SettingsView/Account/SignInForm';
import { useTranslation } from '../../lib/i18n';
import { sanitizeDisplayText } from '../shared/encoding';
import { isTrustedMessage, resolveConsoleOrigin } from '../shared/embedProtocol';
import { AuditTab, DevicesAdminTab, RepsAdminTab } from './AdminTabs';
import { ClaimTab } from './ClaimTab';
import { installPrefillGuard, type PrefillRejectionSource } from './prefillGuard';
import { createRepApiClient, type AssistBrand, type RepApiClient } from './repApi';
import styles from './RepApp.module.scss';

type RepViewTab = 'claim' | 'reps' | 'devices' | 'audit';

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
  const consoleFrameRef = useRef<HTMLIFrameElement | null>(null);

  const [account, setAccount] = useState<AuthAccount | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [brand, setBrand] = useState<AssistBrand | null>(null);
  const [activeTab, setActiveTab] = useState<RepViewTab>('claim');
  const [prefillRejectedSources, setPrefillRejectedSources] = useState<PrefillRejectionSource[]>([]);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return installPrefillGuard(
      (source) => {
        setPrefillRejectedSources((prev) => (prev.includes(source) ? prev : [...prev, source]));
      },
      window,
      (event) => isTrustedMessage(event, frameOrigin, consoleFrameRef.current?.contentWindow),
    );
  }, [frameOrigin]);

  const refreshAssistState = useCallback(async () => {
    setError(null);
    try {
      await api.startAssistSession();
      setBrand(await api.getBrand());
    } catch (err) {
      setError(err instanceof Error ? err.message : t('assist.rep.errorGeneric'));
    }
  }, [api, t]);

  const checkSession = useCallback(async () => {
    setCheckingAuth(true);
    try {
      const acc = await authBackend.getAccount();
      setAccount(acc);
      if (acc) {
        await refreshAssistState();
      }
    } finally {
      setCheckingAuth(false);
    }
  }, [authBackend, refreshAssistState]);

  useEffect(() => {
    void checkSession();
  }, [checkSession]);

  const handleSignOut = async () => {
    setBusy(true);
    try {
      await api.logoutAssistSession().catch(() => {});
      await authBackend.logout();
      setAccount(null);
      setBrand(null);
    } finally {
      setBusy(false);
    }
  };

  const tabs: TabDef[] = [
    { key: 'claim', label: t('assist.rep.tabs.claim') },
    { key: 'reps', label: t('assist.rep.tabs.reps') },
    { key: 'devices', label: t('assist.rep.tabs.devices') },
    { key: 'audit', label: t('assist.rep.tabs.audit') },
  ];

  const prefillBanner =
    prefillRejectedSources.length > 0 ? (
      <Notice tone="critical" role="alert">
        <NoticeHeadline>{t('assist.rep.claim.prefillRejectedTitle')}</NoticeHeadline>
        <NoticeSecondary>{t('assist.rep.connect.blockedBody')}</NoticeSecondary>
      </Notice>
    ) : null;

  if (checkingAuth) {
    return (
      <main className={styles.shell}>
        <div className={styles.container}>
          {prefillBanner}
          <p className={styles.subtitle}>{t('assist.rep.loading')}</p>
        </div>
      </main>
    );
  }

  if (!account) {
    return (
      <main className={styles.shell}>
        <div className={styles.authWrap}>
          {prefillBanner}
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
              {brand
                ? t('assist.rep.signedInBrand', {
                    email: account.email,
                    brand: sanitizeDisplayText(brand.displayName, 80),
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

        {prefillBanner}

        {error && (
          <Notice tone="critical" role="alert">
            {error}
          </Notice>
        )}

        <Tabs
          tabs={tabs}
          activeKey={activeTab}
          ariaLabel={t('assist.rep.tabs.ariaLabel')}
          onChange={(key) => setActiveTab(key as RepViewTab)}
        />
        {activeTab === 'claim' && (
          <ClaimTab api={api} consoleOrigin={frameOrigin} frameRef={consoleFrameRef} />
        )}
        {activeTab === 'reps' && <RepsAdminTab api={api} />}
        {activeTab === 'devices' && <DevicesAdminTab api={api} />}
        {activeTab === 'audit' && <AuditTab api={api} />}
      </div>
    </main>
  );
}
