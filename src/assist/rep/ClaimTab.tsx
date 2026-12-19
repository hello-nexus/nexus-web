import { useCallback, useEffect, useRef, useState } from 'react';
import { errorKey } from '../shared/userMessages';
import { Button } from '../../components/common/Button/Button';
import { Notice } from '../../components/common/Notice/Notice';
import { useTranslation } from '../../lib/i18n';
import {
  CLAIM_GRANTED_TYPE,
  isTrustedMessage,
  parseClaimRequest,
  parseFrameHeight,
  parseFrameState,
  type ClaimGrantedMessage,
  type ClaimRequestMessage,
} from '../shared/embedProtocol';
import { RepApiError, type RepApiClient } from './repApi';
import styles from './RepApp.module.scss';

export interface ClaimTabProps {
  api: RepApiClient;
  /** Exact origin of the console frame; messages from any other origin are ignored. */
  consoleOrigin: string;
}

type ClaimPhase = 'idle' | 'checking' | 'claimed';

export function ClaimTab({ api, consoleOrigin }: ClaimTabProps) {
  const { t } = useTranslation();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [frameKey, setFrameKey] = useState(0);
  const [frameActive, setFrameActive] = useState(false);
  const [frameHeight, setFrameHeight] = useState<number | null>(null);
  const [phase, setPhase] = useState<ClaimPhase>('idle');
  const [claimedSessionId, setClaimedSessionId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const claimInFlightRef = useRef(false);
  const wasActiveRef = useRef(false);
  const claimGenRef = useRef(0);

  const reset = useCallback(() => {
    claimGenRef.current += 1;
    claimInFlightRef.current = false;
    wasActiveRef.current = false;
    setPhase('idle');
    setClaimedSessionId(null);
    setFrameActive(false);
    setLoading(false);
    setFrameKey((k) => k + 1);
  }, []);

  const startClaim = useCallback(
    async (req: ClaimRequestMessage) => {
      if (claimInFlightRef.current) return;
      claimInFlightRef.current = true;
      const gen = claimGenRef.current;
      setError(null);
      setPhase('checking');
      try {
        const grant = await api.claim(req.locator4, req.consoleKeySpkiDer);
        if (gen !== claimGenRef.current) return;
        // Addressed to the exact console origin, so a frame that navigated away receives nothing.
        const message: ClaimGrantedMessage = { type: CLAIM_GRANTED_TYPE, grant };
        iframeRef.current?.contentWindow?.postMessage(message, consoleOrigin);
        setClaimedSessionId(grant.session_id);
        setPhase('claimed');
      } catch (err) {
        if (gen !== claimGenRef.current) return;
        claimInFlightRef.current = false;
        setPhase('idle');
        const notFound = err instanceof RepApiError && err.status === 404;
        setError(t(notFound ? 'assist.rep.connect.codeNotFound' : errorKey(err, 'rep')));
        setFrameKey((k) => k + 1);
      }
    },
    [api, consoleOrigin, t],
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
      const height = parseFrameHeight(event.data);
      if (height !== null) {
        setFrameHeight(height);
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
        setLoading(false);
        setPhase('idle');
        setClaimedSessionId(null);
        setFrameActive(false);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [consoleOrigin]);

  const handleCancelSession = async (sessionId: string) => {
    setError(null);
    setLoading(true);
    try {
      await api.cancelClaimedSession(sessionId);
      reset();
    } catch (err) {
      setError(t(errorKey(err, 'rep')));
    } finally {
      setLoading(false);
    }
  };

  const keepAwake = frameActive || phase === 'claimed';
  // Edge does not put a tab to sleep while its page holds a Web Lock, and a frozen rep page loses the session.
  useEffect(() => {
    if (!keepAwake || typeof navigator === 'undefined' || !navigator.locks) return undefined;
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    navigator.locks.request(`nexus-assist-rep-${crypto.randomUUID()}`, () => held).catch(() => undefined);
    return () => release();
  }, [keepAwake]);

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
            style={frameActive || frameHeight === null ? undefined : { height: frameHeight }}
            src={`${consoleOrigin}/`}
            title={t('assist.rep.connect.frameTitle')}
            referrerPolicy="no-referrer"
            allow="clipboard-write"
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
      </section>

      {phase === 'claimed' && claimedSessionId && !frameActive && (
        <section className={styles.card}>
          <h2 className={styles.sectionTitle}>{t('assist.rep.claim.cancelHeading')}</h2>
          <div className={styles.row}>
            <Button
              type="button"
              tone="danger"
              loading={loading}
              onClick={() => void handleCancelSession(claimedSessionId)}
            >
              {t('assist.rep.claim.cancelSessionButton')}
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
