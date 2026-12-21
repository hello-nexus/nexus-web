import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { endReasonKey, errorKey } from '../shared/userMessages';
import { Button } from '../../components/common/Button/Button';
import { CollapsibleSection } from '../../components/common/CollapsibleSection/CollapsibleSection';
import { Notice, NoticeHeadline, NoticeSecondary } from '../../components/common/Notice/Notice';
import { TextInput } from '../../components/common/TextInput/TextInput';
import { useTranslation } from '../../lib/i18n';
import { probeX25519Support } from '../crypto';
import { isSecret6 } from '../shared/encoding';
import {
  CLAIM_REQUEST_TYPE,
  FRAME_HEIGHT_TYPE,
  FRAME_STATE_TYPE,
  formatCustomerCode,
  isTrustedMessage,
  parseClaimGranted,
  resolveRepOrigin,
  splitCustomerCode,
  type ClaimRequestMessage,
  type FrameHeightMessage,
  type FrameState,
  type FrameStateMessage,
} from '../shared/embedProtocol';
import {
  createConsoleApiClient,
  nowMonoSec,
  verifyClaimGrant,
  type ClaimGrant,
  type ConsoleApiClient,
} from './consoleApi';
import { generateConsoleKey, type ConsoleKeyHandle } from './consoleCrypto';
import {
  buildConsoleHandoffContext,
  type AssistConsoleHandoffContext,
  type AssistTunnelStarter,
} from './sessionHandoff';
import type { RelayWebSocketFactory } from './supportRelayClient';
import type { CobrowseTransport } from '../shared/cobrowseTransport';
import { CobrowseViewer } from '../viewer/CobrowseViewer';
import { SupportSession, type SupportSessionSnapshot } from './supportSession';
import styles from '../rep/RepApp.module.scss';

/** The rep page that frames this console; null when the page is not framed. */
export type ConsoleParentWindow = Pick<Window, 'postMessage'>;

export interface ConsoleAppProps {
  /** Exact origin of the rep page that embeds this console. Derived from this host when unset. */
  repOrigin?: string;
  apiClient?: ConsoleApiClient;
  fetchImpl?: typeof fetch;
  webSocketFactory?: RelayWebSocketFactory;
  onReadyForTunnel?: AssistTunnelStarter;
  onSessionActive?: (transport: CobrowseTransport) => void;
  parentWindow?: ConsoleParentWindow | null;
}

type ConsolePhase =
  | 'bootstrapping'
  | 'unsupported'
  | 'not_embedded'
  | 'code_field'
  | 'claiming'
  | 'code_entry'
  | 'handoff_ready'
  | 'ended'
  | 'error';

export function ConsoleApp({
  repOrigin: repOriginOverride,
  apiClient,
  fetchImpl = fetch,
  webSocketFactory,
  onReadyForTunnel,
  onSessionActive,
  parentWindow = typeof window !== 'undefined' && window.parent !== window ? window.parent : null,
}: ConsoleAppProps) {
  const { t } = useTranslation();
  const api = useMemo(() => apiClient ?? createConsoleApiClient({ fetchImpl }), [apiClient, fetchImpl]);

  const [phase, setPhase] = useState<ConsolePhase>('bootstrapping');
  const [error, setError] = useState<string | null>(null);
  const [codeInput, setCodeInput] = useState('');
  const [handoff, setHandoff] = useState<AssistConsoleHandoffContext | null>(null);
  const [secretDigits, setSecretDigits] = useState('');
  const [submittingCode, setSubmittingCode] = useState(false);
  const [sessionSnap, setSessionSnap] = useState<SupportSessionSnapshot | null>(null);
  const [activeTransport, setActiveTransport] = useState<CobrowseTransport | null>(null);
  const [endedDetails, setEndedDetails] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detailsCopied, setDetailsCopied] = useState(false);

  const kConRef = useRef<ConsoleKeyHandle | null>(null);
  const sessionRef = useRef<SupportSession | null>(null);
  const serviceVersionRef = useRef('');
  const endingSessionRef = useRef(false);
  const mainRef = useRef<HTMLElement | null>(null);
  const cancelledRef = useRef(false);
  // The secret digits live only here, in console-origin memory, until the handshake consumes them.
  const pendingSecretRef = useRef('');
  const claimSentAtSecRef = useRef(0);
  const repOrigin = useMemo(
    () => resolveRepOrigin(window.location, repOriginOverride),
    [repOriginOverride],
  );

  const disposeConsoleKey = useCallback(() => {
    kConRef.current?.dispose();
    kConRef.current = null;
  }, []);

  const startBootstrap = useCallback(async () => {
    cancelledRef.current = false;
    endingSessionRef.current = false;
    setPhase('bootstrapping');
    setError(null);
    setCodeInput('');
    pendingSecretRef.current = '';
    setHandoff(null);
    setSecretDigits('');
    setSessionSnap(null);
    setActiveTransport(null);
    setEndedDetails(null);
    setDetailsOpen(false);
    setDetailsCopied(false);
    sessionRef.current?.teardown('restarted');
    sessionRef.current = null;
    disposeConsoleKey();

    if (!parentWindow || !repOrigin) {
      setPhase('not_embedded');
      return;
    }

    try {
      // Spec Section 8.2 rule 2: fail closed if WebCrypto X25519 is unsupported.
      const x25519Ok = await probeX25519Support();
      if (cancelledRef.current) return;
      if (!x25519Ok) {
        setPhase('unsupported');
        return;
      }

      // Spec Section 3.4 step 1: generate non-extractable ECDSA P-256 K_con in memory.
      const kCon = await generateConsoleKey();
      if (cancelledRef.current) return;
      kConRef.current = kCon;
      setPhase('code_field');
    } catch (err) {
      disposeConsoleKey();
      if (cancelledRef.current) return;
      setError(t(errorKey(err, 'console')));
      setPhase('error');
    }
  }, [disposeConsoleKey, parentWindow, repOrigin, t]);

  // startBootstrap changes with the language; a language change must not restart the session.
  const startBootstrapRef = useRef(startBootstrap);
  startBootstrapRef.current = startBootstrap;

  useEffect(() => {
    void startBootstrapRef.current();
    const handlePageHide = () => {
      // Best effort: the sealed end frame is sent before teardown, so the customer sees the rep leave.
      const session = sessionRef.current;
      sessionRef.current = null;
      if (!session) return;
      endingSessionRef.current = true;
      void session.endSession('rep_end').catch(() => undefined).finally(() => {
        endingSessionRef.current = false;
        disposeConsoleKey();
      });
    };
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      cancelledRef.current = true;
      window.removeEventListener('pagehide', handlePageHide);
      sessionRef.current?.teardown('unmounted');
      sessionRef.current = null;
      disposeConsoleKey();
    };
  }, [disposeConsoleKey]);

  const postToParent = useCallback(
    (message: ClaimRequestMessage | FrameStateMessage | FrameHeightMessage) => {
      if (!parentWindow || !repOrigin) return;
      parentWindow.postMessage(message, repOrigin);
    },
    [parentWindow, repOrigin],
  );

  const handleSubmitCode = (e: FormEvent) => {
    e.preventDefault();
    const kCon = kConRef.current;
    if (!kCon) return;
    const split = splitCustomerCode(codeInput);
    if (!split) {
      setError(t('assist.console.code.error'));
      return;
    }
    setError(null);
    pendingSecretRef.current = split.secret6;
    setCodeInput('');
    setPhase('claiming');
    claimSentAtSecRef.current = nowMonoSec();
    // Only the locator and the public half of the console key leave this origin.
    postToParent({
      type: CLAIM_REQUEST_TYPE,
      locator4: split.locator4,
      consoleKeySpkiDer: kCon.spkiDerBase64Url,
    });
  };

  // The rep page claims with the rep's account and hands back the grant for this console key.
  useEffect(() => {
    if (phase !== 'claiming') return;
    const onMessage = (event: MessageEvent) => {
      if (!isTrustedMessage(event, repOrigin, parentWindow)) return;
      const granted = parseClaimGranted(event.data);
      const kCon = kConRef.current;
      if (!granted || !kCon) return;
      try {
        const verified = verifyClaimGrant({
          grant: granted.grant as unknown as ClaimGrant,
          kCon,
          monoReqStartSec: claimSentAtSecRef.current,
          monoReqEndSec: nowMonoSec(),
        });
        setHandoff(buildConsoleHandoffContext({ verified, kCon, api }));
        setPhase('code_entry');
      } catch (err) {
        pendingSecretRef.current = '';
        disposeConsoleKey();
        setError(t(errorKey(err, 'console')));
        setPhase('error');
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [api, disposeConsoleKey, parentWindow, phase, repOrigin, t]);

  const startSession = useCallback(async (clean: string) => {
    if (!handoff) return;
    setError(null);
    setSubmittingCode(true);
    try {
      if (onReadyForTunnel) {
        await onReadyForTunnel(handoff, clean);
        // Clear secret digits from React input state immediately after handoff.
        setSecretDigits('');
        setPhase('handoff_ready');
      } else {
        let session = sessionRef.current;
        if (!session || session.getSnapshot().state === 'ENDED') {
          session = new SupportSession(handoff, {
            webSocketFactory,
            onStateChange: (snap) => {
              serviceVersionRef.current = snap.serviceVersion;
              setSessionSnap(snap);
              if (snap.state === 'AWAITING_RETRY') {
                setError(t('assist.console.error.handshake'));
                setPhase('code_entry');
              } else if (snap.state === 'ENDED') {
                if (snap.lastError) setError(t(endReasonKey(snap.endReason)));
                setEndedDetails(session?.describeTrail([`browser ${navigator.userAgent}`]) ?? null);
                setActiveTransport(null);
                if (!endingSessionRef.current) {
                  disposeConsoleKey();
                }
                setHandoff(null);
                setPhase('ended');
              }
            },
            onActive: (transport) => {
              setActiveTransport(transport);
              onSessionActive?.(transport);
            },
          });
          sessionRef.current = session;
        }
        session.startHandshake(clean);
        // Clear secret digits from React input state immediately after handoff.
        setSecretDigits('');
        setPhase('handoff_ready');
      }
    } catch (err) {
      setError(t(errorKey(err, 'console')));
    } finally {
      setSubmittingCode(false);
    }
  }, [disposeConsoleKey, handoff, onReadyForTunnel, onSessionActive, t, webSocketFactory]);

  const handleSubmitSecretDigits = (e: FormEvent) => {
    e.preventDefault();
    const clean = secretDigits.trim();
    if (!isSecret6(clean)) {
      setError(t('assist.console.codeEntry.errorDigits'));
      return;
    }
    void startSession(clean);
  };

  // The customer code was entered once, up front: start the secure session
  // as soon as the claim is granted.
  useEffect(() => {
    if (phase !== 'code_entry' || !handoff || !pendingSecretRef.current) return;
    const secret = pendingSecretRef.current;
    pendingSecretRef.current = '';
    void startSession(secret);
  }, [phase, handoff, startSession]);

  // Tell the rep page when the live view is up so it can give the frame the whole window.
  const frameState: FrameState = activeTransport
    ? 'active'
    : phase === 'claiming' || phase === 'code_entry' || phase === 'handoff_ready'
      ? 'busy'
      : 'idle';
  useEffect(() => {
    postToParent({ type: FRAME_STATE_TYPE, state: frameState });
  }, [frameState, postToParent]);

  useEffect(() => {
    if (!parentWindow) return;
    // Both carry the app background; the rep page's card shows through only when neither paints.
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
  }, [parentWindow]);

  // The rep page gives the frame this height until the live view takes the whole window.
  useEffect(() => {
    const main = mainRef.current;
    if (!main) return undefined;
    const observer = new ResizeObserver(() => {
      const height = Math.ceil(main.getBoundingClientRect().height);
      // Zero while the live view hides the forms.
      if (height > 0) postToParent({ type: FRAME_HEIGHT_TYPE, height });
    });
    observer.observe(main);
    return () => observer.disconnect();
  }, [postToParent]);

  const handleEndSession = useCallback(async () => {
    if (!handoff) return;
    setError(null);
    setSubmittingCode(true);
    endingSessionRef.current = true;
    setActiveTransport(null);
    try {
      if (sessionRef.current) {
        await sessionRef.current.endSession('rep_end');
        sessionRef.current = null;
      } else {
        await handoff.endSession('rep_end');
      }
      setSecretDigits('');
      setHandoff(null);
      setSessionSnap(null);
      setPhase('ended');
    } catch (err) {
      setError(t(errorKey(err, 'console')));
    } finally {
      endingSessionRef.current = false;
      disposeConsoleKey();
      setSubmittingCode(false);
    }
  }, [disposeConsoleKey, handoff, t]);

  const copyDetails = useCallback(async () => {
    if (!endedDetails) return;
    try {
      await navigator.clipboard.writeText(endedDetails);
      setDetailsCopied(true);
    } catch {
      // The text stays on screen to select by hand.
      setDetailsOpen(true);
    }
  }, [endedDetails]);

  const showCard = (children: ReactNode, testId?: string) => (
    <section className={styles.card} data-testid={testId}>
      {children}
    </section>
  );

  return (
    <>
      {activeTransport && (
        <CobrowseViewer transport={activeTransport} onEnd={() => void handleEndSession()} ending={submittingCode} />
      )}
      <main ref={mainRef} className={parentWindow ? styles.shellEmbedded : styles.shell} hidden={activeTransport !== null}>
        {error && (
          <Notice tone="critical" role="alert">
            {error}
          </Notice>
        )}

        {phase === 'bootstrapping' && (
          <p className={styles.subtitle}>{t('assist.console.preparing')}</p>
        )}

        {phase === 'not_embedded' && (
          <Notice tone="info" role="status">
            {t('assist.console.notEmbedded')}
          </Notice>
        )}

        {phase === 'unsupported' && (
          <Notice tone="critical" role="alert">
            <NoticeHeadline>{t('assist.console.unsupportedTitle')}</NoticeHeadline>
            <NoticeSecondary>{t('assist.console.unsupportedBody')}</NoticeSecondary>
          </Notice>
        )}

        {phase === 'code_field' && (
          <form
            className={styles.form}
            data-testid="console-code-field"
            onSubmit={handleSubmitCode}
          >
            <label className={styles.field}>
              <span className={styles.fieldLabel}>{t('assist.console.code.label')}</span>
              <TextInput
                id="console-customer-code"
                name="customer_code"
                value={codeInput}
                maxLength={12}
                mono
                autoComplete="off"
                ariaLabel={t('assist.console.code.label')}
                placeholder={t('assist.console.code.placeholder')}
                sanitize={formatCustomerCode}
                onInput={setCodeInput}
              />
            </label>
            <div className={styles.row}>
              <Button type="submit" tone="accent">
                {t('assist.console.code.connectButton')}
              </Button>
            </div>
          </form>
        )}

        {phase === 'claiming' && (
          <p className={styles.subtitle} role="status">
            {t('assist.console.connecting')}
          </p>
        )}

        {(phase === 'code_entry' || phase === 'handoff_ready') &&
          handoff &&
          showCard(
            <>
              <h2 className={styles.sectionTitle}>{t('assist.console.sessionVerifiedHeading')}</h2>
              <div className={styles.metaGrid}>
                <div className={styles.metaItem}>
                  <span className={styles.metaLabel}>{t('assist.rep.claim.brandLabel')}</span>
                  <span className={styles.metaValue}>{handoff.brandName}</span>
                </div>
                <div className={styles.metaItem}>
                  <span className={styles.metaLabel}>{t('assist.rep.claim.locatorLabel')}</span>
                  <span className={styles.metaValue}>{handoff.locator4}</span>
                </div>
                {handoff.reportedModel && (
                  <div className={styles.metaItem}>
                    <span className={styles.metaLabel}>{t('assist.console.pcLabel')}</span>
                    <span className={styles.metaValue}>{handoff.reportedModel}</span>
                  </div>
                )}
              </div>

              {phase === 'code_entry' ? (
                <form className={styles.form} onSubmit={handleSubmitSecretDigits}>
                  <label className={styles.field}>
                    <span className={styles.fieldLabel}>
                      {t('assist.console.codeEntry.secretDigitsLabel')}
                    </span>
                    <TextInput
                      id="console-secret-digits"
                      name="secret_digits"
                      value={secretDigits}
                      maxLength={6}
                      mono
                      autoComplete="off"
                      ariaLabel={t('assist.console.codeEntry.secretDigitsLabel')}
                      placeholder={t('assist.console.codeEntry.secretDigitsPlaceholder')}
                      sanitize={(v) => v.replace(/[^0-9]/g, '').slice(0, 6)}
                      onInput={setSecretDigits}
                    />
                  </label>
                  <div className={styles.row}>
                    <Button type="submit" tone="accent" loading={submittingCode}>
                      {t('assist.console.codeEntry.connectButton')}
                    </Button>
                    <Button
                      type="button"
                      tone="danger"
                      disabled={submittingCode}
                      onClick={() => void handleEndSession()}
                    >
                      {t('assist.console.endSessionButton')}
                    </Button>
                  </div>
                </form>
              ) : (
                <div className={styles.list}>
                  <Notice tone="info" role="status" data-testid="console-session-status">
                    {sessionSnap?.state === 'AWAITING_IDENTITY_APPROVAL'
                      ? t('assist.console.session.awaitingApproval')
                      : sessionSnap?.state === 'ACTIVE_CONNECTED'
                        ? t('assist.console.session.activeConnected')
                        : sessionSnap?.state === 'FROZEN_FOR_RESUMPTION' ||
                            sessionSnap?.state === 'RESUMING_AWAITING_R2' ||
                            sessionSnap?.state === 'RESUMING_AWAITING_ACK'
                          ? t('assist.console.session.reconnecting')
                          : t('assist.console.handoffReady')}
                  </Notice>
                  <div className={styles.row}>
                    <Button
                      type="button"
                      tone="danger"
                      loading={submittingCode}
                      onClick={() => void handleEndSession()}
                    >
                      {t('assist.console.endSessionButton')}
                    </Button>
                  </div>
                </div>
              )}
            </>,
            'console-code-entry',
          )}

        {phase === 'ended' && (
          <>
            <Notice tone="info" role="status">
              {t('assist.console.sessionEnded')}
            </Notice>
            <div className={styles.row}>
              <Button type="button" tone="accent" onClick={() => void startBootstrap()}>
                {t('assist.console.newSessionButton')}
              </Button>
            </div>
            {endedDetails && (
              <div data-testid="console-session-details">
                <CollapsibleSection
                  title={t('assist.console.details.title')}
                  open={detailsOpen}
                  onToggle={() => setDetailsOpen((o) => !o)}
                  rightInteractive
                  right={
                    <Button type="button" size="sm" onClick={() => void copyDetails()}>
                      {detailsCopied ? t('assist.console.details.copied') : t('assist.console.details.copy')}
                    </Button>
                  }
                >
                  <pre className={styles.detailsText}>{endedDetails}</pre>
                </CollapsibleSection>
              </div>
            )}
          </>
        )}

        {phase === 'error' && (
          <div className={styles.row}>
            <Button type="button" tone="accent" onClick={() => void startBootstrap()}>
              {t('assist.console.tryAgainButton')}
            </Button>
          </div>
        )}
      </main>
    </>
  );
}
