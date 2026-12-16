import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { Button } from '../../components/common/Button/Button';
import { Notice, NoticeHeadline, NoticeSecondary } from '../../components/common/Notice/Notice';
import { TextInput } from '../../components/common/TextInput/TextInput';
import { useTranslation } from '../../lib/i18n';
import {
  isTrustedMessage,
  parseClaimRequest,
  parseFrameState,
  type ClaimRequestMessage,
} from '../shared/embedProtocol';
import { runWebAuthnAuthentication } from '../shared/webauthn';
import type {
  BeginClaimChallengeResponse,
  RepApiClient,
  VerifyClaimAssertionResponse,
} from './repApi';
import styles from './RepApp.module.scss';

export interface ClaimTabProps {
  api: RepApiClient;
  /** Exact origin of the console frame; messages from any other origin are ignored. */
  consoleOrigin: string;
  /** Shared with the prefill guard so it can exempt the console frame's own messages. */
  frameRef?: RefObject<HTMLIFrameElement | null>;
}

type ClaimPhase = 'idle' | 'checking' | 'passkey' | 'claimed';

export function ClaimTab({ api, consoleOrigin, frameRef }: ClaimTabProps) {
  const { t } = useTranslation();
  const ownFrameRef = useRef<HTMLIFrameElement | null>(null);
  const iframeRef = frameRef ?? ownFrameRef;
  const [frameKey, setFrameKey] = useState(0);
  const [frameActive, setFrameActive] = useState(false);
  const [phase, setPhase] = useState<ClaimPhase>('idle');
  const [claimedSession, setClaimedSession] = useState<VerifyClaimAssertionResponse | null>(null);
  const [manualCancelId, setManualCancelId] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const challengeRef = useRef<BeginClaimChallengeResponse | null>(null);
  const claimInFlightRef = useRef(false);
  const wasActiveRef = useRef(false);
  const claimGenRef = useRef(0);

  const reset = useCallback(() => {
    claimGenRef.current += 1;
    challengeRef.current = null;
    claimInFlightRef.current = false;
    wasActiveRef.current = false;
    setPhase('idle');
    setClaimedSession(null);
    setFrameActive(false);
    setLoading(false);
    setFrameKey((k) => k + 1);
  }, []);

  const runPasskey = useCallback(async () => {
    const challenge = challengeRef.current;
    if (!challenge) return;
    const gen = claimGenRef.current;
    setError(null);
    setLoading(true);
    try {
      const assertion = await runWebAuthnAuthentication(challenge.webauthn_options);
      const verified = await api.verifyClaimAssertion(challenge.challenge_id, assertion);
      if (gen !== claimGenRef.current) return;
      challengeRef.current = null;
      setClaimedSession(verified);
      setPhase('claimed');
    } catch (err) {
      if (gen !== claimGenRef.current) return;
      setPhase('passkey');
      setError(err instanceof Error ? err.message : t('assist.rep.errorGeneric'));
    } finally {
      setLoading(false);
    }
  }, [api, t]);

  const startClaim = useCallback(
    async (req: ClaimRequestMessage) => {
      if (claimInFlightRef.current) return;
      claimInFlightRef.current = true;
      const gen = claimGenRef.current;
      setError(null);
      setPhase('checking');
      try {
        const challenge = await api.beginClaimChallenge(req.locator4, req.bindId);
        if (gen !== claimGenRef.current) return;
        // The console computed this code from its own key. A server that
        // answers with another key for this bind id cannot match it.
        if (challenge.tab_code !== req.tabCode) {
          throw new Error(t('assist.rep.connect.errorVerify'));
        }
        challengeRef.current = challenge;
        setPhase('passkey');
        await runPasskey();
      } catch (err) {
        if (gen !== claimGenRef.current) return;
        challengeRef.current = null;
        claimInFlightRef.current = false;
        setPhase('idle');
        setError(err instanceof Error ? err.message : t('assist.rep.errorGeneric'));
        setFrameKey((k) => k + 1);
      }
    },
    [api, runPasskey, t],
  );

  const startClaimRef = useRef(startClaim);
  useEffect(() => {
    startClaimRef.current = startClaim;
  }, [startClaim]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!isTrustedMessage(event, consoleOrigin, iframeRef.current?.contentWindow)) return;
      const claim = parseClaimRequest(event.data);
      if (claim) {
        void startClaimRef.current(claim);
        return;
      }
      const state = parseFrameState(event.data);
      if (state === 'active') {
        wasActiveRef.current = true;
        setFrameActive(true);
      } else if (state === 'idle' && claimInFlightRef.current) {
        // The frame is back to idle after a claim (ended, failed, or restarted); it keeps its
        // own screen, so only the rep side is released for the next claim.
        claimGenRef.current += 1;
        claimInFlightRef.current = false;
        wasActiveRef.current = false;
        challengeRef.current = null;
        setLoading(false);
        setPhase('idle');
        setClaimedSession(null);
        setFrameActive(false);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [consoleOrigin, iframeRef]);

  const handleCancelSession = async (sessionId: string) => {
    const cleanId = sessionId.trim();
    if (!cleanId) return;
    setError(null);
    setLoading(true);
    try {
      await api.cancelClaimedSession(cleanId);
      setManualCancelId('');
      reset();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('assist.rep.errorGeneric'));
    } finally {
      setLoading(false);
    }
  };

  const frameClass = frameActive ? styles.consoleFrameActive : styles.consoleFrame;

  return (
    <div className={styles.list}>
      {error && (
        <Notice tone="critical" role="alert">
          {error}
        </Notice>
      )}

      <section className={styles.card}>
        <h2 className={styles.sectionTitle}>{t('assist.rep.connect.title')}</h2>
        <p className={styles.subtitle}>{t('assist.rep.connect.hint')}</p>
        {consoleOrigin ? (
          <iframe
            key={frameKey}
            ref={iframeRef}
            className={frameClass}
            src={`${consoleOrigin}/`}
            title={t('assist.rep.connect.frameTitle')}
            referrerPolicy="no-referrer"
          />
        ) : (
          <Notice tone="critical" role="alert">
            {t('assist.rep.errorGeneric')}
          </Notice>
        )}

        {phase === 'checking' && (
          <p className={styles.subtitle} role="status">
            {t('assist.rep.connect.checking')}
          </p>
        )}

        {phase === 'passkey' && (
          <Notice tone="info" role="status">
            <NoticeHeadline>{t('assist.rep.connect.passkeyPrompt')}</NoticeHeadline>
            <NoticeSecondary>
              <span className={styles.row}>
                <Button
                  type="button"
                  tone="accent"
                  loading={loading}
                  onClick={() => void runPasskey()}
                >
                  {t('assist.rep.connect.passkeyButton')}
                </Button>
                <Button type="button" tone="neutral" disabled={loading} onClick={reset}>
                  {t('assist.rep.connect.startOverButton')}
                </Button>
              </span>
            </NoticeSecondary>
          </Notice>
        )}
      </section>

      {phase === 'claimed' && claimedSession && !frameActive && (
        <section className={styles.card}>
          <h2 className={styles.sectionTitle}>{t('assist.rep.claim.cancelHeading')}</h2>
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
        </section>
      )}

      {phase === 'idle' && (
        <section className={styles.card}>
          <h2 className={styles.sectionTitle}>{t('assist.rep.claim.cancelHeading')}</h2>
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
        </section>
      )}
    </div>
  );
}
