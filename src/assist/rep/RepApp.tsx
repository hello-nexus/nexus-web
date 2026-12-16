import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { directApiBackend } from '../../api/directApiBackend';
import type { AuthAccount, AuthBackend } from '../../api/authBackend';
import { Button } from '../../components/common/Button/Button';
import { Notice, NoticeHeadline, NoticeSecondary } from '../../components/common/Notice/Notice';
import { Tabs, type TabDef } from '../../components/common/Tabs/Tabs';
import { TextInput } from '../../components/common/TextInput/TextInput';
import { SignInForm } from '../../components/views/SettingsView/Account/SignInForm';
import { useTranslation } from '../../lib/i18n';
import { sanitizeDisplayText } from '../shared/encoding';
import { isTrustedMessage, resolveConsoleOrigin } from '../shared/embedProtocol';
import { runWebAuthnRegistration } from '../shared/webauthn';
import { AuditTab, DevicesAdminTab, PasskeysTab, RepsAdminTab } from './AdminTabs';
import { ClaimTab } from './ClaimTab';
import { installPrefillGuard, type PrefillRejectionSource } from './prefillGuard';
import {
  createRepApiClient,
  type AssistBrand,
  type PublicPasskeySummary,
  type RepApiClient,
} from './repApi';
import styles from './RepApp.module.scss';

type RepViewTab = 'claim' | 'reps' | 'devices' | 'audit' | 'passkeys';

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
  const [passkeys, setPasskeys] = useState<PublicPasskeySummary[]>([]);
  const [brand, setBrand] = useState<AssistBrand | null>(null);
  const [steppedUp, setSteppedUp] = useState(false);
  const [activeTab, setActiveTab] = useState<RepViewTab>('claim');
  const [prefillRejectedSources, setPrefillRejectedSources] = useState<PrefillRejectionSource[]>([]);

  // First-passkey enrollment state
  const [enrollmentToken, setEnrollmentToken] = useState('');
  const [passkeyLabel, setPasskeyLabel] = useState('');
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
      const pks = await api.listPasskeys();
      setPasskeys(pks);
      if (pks.length > 0) {
        try {
          await api.startAssistSession();
          const b = await api.getBrand();
          setBrand(b);
          setSteppedUp(true);
        } catch {
          setBrand(null);
          setSteppedUp(false);
        }
      } else {
        setBrand(null);
        setSteppedUp(false);
      }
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

  const handleFirstPasskeyEnroll = async (e: FormEvent) => {
    e.preventDefault();
    if (!enrollmentToken.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const begin = await api.beginPasskeyRegistration(enrollmentToken.trim());
      const regResp = await runWebAuthnRegistration(begin.options);
      await api.finishPasskeyRegistration({
        challengeId: begin.challengeId,
        response: regResp,
        label: passkeyLabel.trim() || undefined,
        enrollmentToken: enrollmentToken.trim(),
      });
      setEnrollmentToken('');
      setPasskeyLabel('');
      await refreshAssistState();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('assist.rep.errorGeneric'));
    } finally {
      setBusy(false);
    }
  };

  const handleStepUp = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.startAssistSession();
      const b = await api.getBrand();
      setBrand(b);
      setSteppedUp(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('assist.rep.errorGeneric'));
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    setBusy(true);
    try {
      await api.logoutAssistSession().catch(() => {});
      await authBackend.logout();
      setAccount(null);
      setPasskeys([]);
      setBrand(null);
      setSteppedUp(false);
    } finally {
      setBusy(false);
    }
  };

  const tabs: TabDef[] = [
    { key: 'claim', label: t('assist.rep.tabs.claim') },
    { key: 'reps', label: t('assist.rep.tabs.reps') },
    { key: 'devices', label: t('assist.rep.tabs.devices') },
    { key: 'audit', label: t('assist.rep.tabs.audit') },
    { key: 'passkeys', label: t('assist.rep.tabs.passkeys') },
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

        {passkeys.length === 0 ? (
          <section className={styles.card}>
            <h2 className={styles.sectionTitle}>{t('assist.rep.passkey.enrollHeading')}</h2>
            <p className={styles.subtitle}>{t('assist.rep.passkey.enrollSubtitle')}</p>
            <form className={styles.form} onSubmit={(e) => void handleFirstPasskeyEnroll(e)}>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>{t('assist.rep.passkey.enrollmentTokenLabel')}</span>
                <TextInput
                  id="assist-enrollment-token"
                  value={enrollmentToken}
                  mono
                  autoComplete="off"
                  ariaLabel={t('assist.rep.passkey.enrollmentTokenLabel')}
                  placeholder={t('assist.rep.passkey.enrollmentTokenPlaceholder')}
                  onInput={setEnrollmentToken}
                />
              </label>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>{t('assist.rep.passkey.labelPlaceholder')}</span>
                <TextInput
                  id="assist-passkey-label"
                  value={passkeyLabel}
                  autoComplete="off"
                  ariaLabel={t('assist.rep.passkey.labelPlaceholder')}
                  placeholder={t('assist.rep.passkey.labelPlaceholder')}
                  onInput={setPasskeyLabel}
                />
              </label>
              <div className={styles.row}>
                <Button type="submit" tone="accent" loading={busy}>
                  {t('assist.rep.passkey.enrollButton')}
                </Button>
              </div>
            </form>
          </section>
        ) : !steppedUp ? (
          <section className={styles.card}>
            <h2 className={styles.sectionTitle}>{t('assist.rep.passkey.stepUpHeading')}</h2>
            <p className={styles.subtitle}>{t('assist.rep.passkey.stepUpSubtitle')}</p>
            <div className={styles.row}>
              <Button type="button" tone="accent" loading={busy} onClick={() => void handleStepUp()}>
                {t('assist.rep.passkey.stepUpButton')}
              </Button>
            </div>
          </section>
        ) : (
          <>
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
            {activeTab === 'passkeys' && (
              <PasskeysTab
                api={api}
                accountId={account.accountId}
                passkeys={passkeys}
                onPasskeysChanged={refreshAssistState}
              />
            )}
          </>
        )}
      </div>
    </main>
  );
}
