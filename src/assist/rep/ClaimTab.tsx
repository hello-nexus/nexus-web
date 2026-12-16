import { useState, type FormEvent } from 'react';
import { Button } from '../../components/common/Button/Button';
import { Notice, NoticeHeadline, NoticeSecondary } from '../../components/common/Notice/Notice';
import { TextInput } from '../../components/common/TextInput/TextInput';
import { useTranslation } from '../../lib/i18n';
import { isLocator4, sanitizeDisplayText } from '../shared/encoding';
import { runWebAuthnAuthentication } from '../shared/webauthn';
import type {
  BeginClaimChallengeResponse,
  RepApiClient,
  VerifyClaimAssertionResponse,
} from './repApi';
import type { PrefillRejectionSource } from './prefillGuard';
import styles from './RepApp.module.scss';

export interface ClaimTabProps {
  api: RepApiClient;
  prefillRejectedSources?: PrefillRejectionSource[];
}

export function ClaimTab({ api, prefillRejectedSources = [] }: ClaimTabProps) {
  const { t } = useTranslation();
  const [locator4, setLocator4] = useState('');
  const [bindId, setBindId] = useState('');
  const [pendingChallenge, setPendingChallenge] = useState<
    (BeginClaimChallengeResponse & { local_tab_code: string }) | null
  >(null);
  const [claimedSession, setClaimedSession] = useState<VerifyClaimAssertionResponse | null>(null);
  const [manualCancelId, setManualCancelId] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const handlePrepareClaim = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMessage(null);
    const cleanLocator = locator4.trim();
    const cleanBind = bindId.trim();
    if (!isLocator4(cleanLocator)) {
      setError(t('assist.rep.claim.errorLocator'));
      return;
    }
    if (!cleanBind) {
      setError(t('assist.rep.claim.errorBindId'));
      return;
    }
    setLoading(true);
    try {
      const challenge = await api.beginClaimChallenge(cleanLocator, cleanBind);
      setPendingChallenge(challenge);
      setClaimedSession(null);
    } catch (err) {
      setPendingChallenge(null);
      setError(err instanceof Error ? err.message : t('assist.rep.errorGeneric'));
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmPasskey = async () => {
    if (!pendingChallenge) return;
    setError(null);
    setStatusMessage(null);
    setLoading(true);
    try {
      const assertion = await runWebAuthnAuthentication(pendingChallenge.webauthn_options);
      const verified = await api.verifyClaimAssertion(pendingChallenge.challenge_id, assertion);
      setClaimedSession(verified);
      setPendingChallenge(null);
      setLocator4('');
      setBindId('');
      setStatusMessage(t('assist.rep.claim.claimedSuccess', { sessionId: verified.session_id }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('assist.rep.errorGeneric'));
    } finally {
      setLoading(false);
    }
  };

  const handleCancelSession = async (sessionId: string) => {
    const cleanId = sessionId.trim();
    if (!cleanId) return;
    setError(null);
    setStatusMessage(null);
    setLoading(true);
    try {
      await api.cancelClaimedSession(cleanId);
      if (claimedSession?.session_id === cleanId) {
        setClaimedSession(null);
      }
      setManualCancelId('');
      setStatusMessage(t('assist.rep.claim.cancelledSuccess', { sessionId: cleanId }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('assist.rep.errorGeneric'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={styles.list}>
      <Notice tone="warning" role="status">
        <NoticeHeadline>{t('assist.rep.claim.localConsoleWarningTitle')}</NoticeHeadline>
        <NoticeSecondary>{t('assist.rep.claim.localConsoleWarningBody')}</NoticeSecondary>
      </Notice>

      {prefillRejectedSources.length > 0 && (
        <Notice tone="critical" role="alert">
          <NoticeHeadline>{t('assist.rep.claim.prefillRejectedTitle')}</NoticeHeadline>
          <NoticeSecondary>{t('assist.rep.claim.prefillRejectedBody')}</NoticeSecondary>
        </Notice>
      )}

      {error && (
        <Notice tone="critical" role="alert">
          {error}
        </Notice>
      )}

      {statusMessage && (
        <Notice tone="info" role="status">
          {statusMessage}
        </Notice>
      )}

      <section className={styles.card}>
        <h2 className={styles.sectionTitle}>{t('assist.rep.claim.heading')}</h2>
        <form className={styles.form} onSubmit={(e) => void handlePrepareClaim(e)}>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>{t('assist.rep.claim.locatorLabel')}</span>
            <TextInput
              id="assist-locator4"
              name="locator_4"
              value={locator4}
              maxLength={4}
              mono
              autoComplete="off"
              ariaLabel={t('assist.rep.claim.locatorLabel')}
              placeholder={t('assist.rep.claim.locatorPlaceholder')}
              sanitize={(v) => v.replace(/[^0-9]/g, '').slice(0, 4)}
              onInput={setLocator4}
            />
          </label>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>{t('assist.rep.claim.bindIdLabel')}</span>
            <TextInput
              id="assist-bind-id"
              name="bind_id"
              value={bindId}
              maxLength={32}
              mono
              autoComplete="off"
              ariaLabel={t('assist.rep.claim.bindIdLabel')}
              placeholder={t('assist.rep.claim.bindIdPlaceholder')}
              onInput={setBindId}
            />
          </label>
          <div className={styles.row}>
            <Button type="submit" tone="accent" loading={loading}>
              {t('assist.rep.claim.prepareButton')}
            </Button>
          </div>
        </form>

        {pendingChallenge && (
          <div className={styles.confirmBox} data-testid="claim-confirmation">
            <h3 className={styles.sectionTitle}>{t('assist.rep.claim.confirmHeading')}</h3>
            <div className={styles.metaGrid}>
              <div className={styles.metaItem}>
                <span className={styles.metaLabel}>{t('assist.rep.claim.tabCodeLabel')}</span>
                <span className={styles.tabCode} data-testid="claim-tab-code">
                  {pendingChallenge.local_tab_code}
                </span>
              </div>
              <div className={styles.metaItem}>
                <span className={styles.metaLabel}>{t('assist.rep.claim.locatorLabel')}</span>
                <span className={styles.metaValue} data-testid="claim-locator4">
                  {pendingChallenge.locator_4}
                </span>
              </div>
              <div className={styles.metaItem}>
                <span className={styles.metaLabel}>{t('assist.rep.claim.brandLabel')}</span>
                <span className={styles.metaValue} data-testid="claim-brand-name">
                  {sanitizeDisplayText(pendingChallenge.brand_name)}
                </span>
              </div>
            </div>
            <p className={styles.subtitle}>{t('assist.rep.claim.compareInstruction')}</p>
            <div className={styles.row}>
              <Button
                type="button"
                tone="accent"
                loading={loading}
                onClick={() => void handleConfirmPasskey()}
              >
                {t('assist.rep.claim.confirmPasskeyButton')}
              </Button>
              <Button
                type="button"
                tone="neutral"
                disabled={loading}
                onClick={() => setPendingChallenge(null)}
              >
                {t('assist.rep.claim.abortButton')}
              </Button>
            </div>
          </div>
        )}
      </section>

      <section className={styles.card}>
        <h2 className={styles.sectionTitle}>{t('assist.rep.claim.cancelHeading')}</h2>
        {claimedSession ? (
          <div className={styles.listItem}>
            <div className={styles.metaGrid}>
              <div className={styles.metaItem}>
                <span className={styles.metaLabel}>{t('assist.rep.claim.sessionIdLabel')}</span>
                <span className={styles.mono}>{claimedSession.session_id}</span>
              </div>
              <div className={styles.metaItem}>
                <span className={styles.metaLabel}>{t('assist.rep.claim.locatorLabel')}</span>
                <span className={styles.metaValue}>{claimedSession.locator_4}</span>
              </div>
            </div>
            <div className={styles.row}>
              <Button
                type="button"
                tone="danger"
                loading={loading}
                onClick={() => void handleCancelSession(claimedSession.session_id)}
              >
                {t('assist.rep.claim.cancelSessionButton')}
              </Button>
            </div>
          </div>
        ) : (
          <div className={styles.form}>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>{t('assist.rep.claim.manualSessionIdLabel')}</span>
              <TextInput
                id="assist-cancel-session-id"
                value={manualCancelId}
                mono
                autoComplete="off"
                ariaLabel={t('assist.rep.claim.manualSessionIdLabel')}
                placeholder={t('assist.rep.claim.manualSessionIdPlaceholder')}
                onInput={setManualCancelId}
              />
            </label>
            <div className={styles.row}>
              <Button
                type="button"
                tone="danger"
                disabled={!manualCancelId.trim() || loading}
                onClick={() => void handleCancelSession(manualCancelId)}
              >
                {t('assist.rep.claim.cancelSessionButton')}
              </Button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
