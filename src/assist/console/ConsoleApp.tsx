import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '../../components/common/Button/Button';
import { Notice, NoticeHeadline, NoticeSecondary } from '../../components/common/Notice/Notice';
import { TextInput } from '../../components/common/TextInput/TextInput';
import { useTranslation } from '../../lib/i18n';
import { probeX25519Support } from '../crypto';
import {
  createConsoleDirectoryWatermarkStore,
  fetchAndVerifyBrandDirectory,
  type DirectoryWatermarkStore,
  type VerifiedBrandDirectory,
} from '../shared/directory';
import { isSecret6 } from '../shared/encoding';
import {
  CLAIM_REQUEST_TYPE,
  FRAME_STATE_TYPE,
  formatCustomerCode,
  resolveRepOrigin,
  splitCustomerCode,
  type ClaimRequestMessage,
  type FrameState,
  type FrameStateMessage,
} from '../shared/embedProtocol';
import {
  ConsoleApiError,
  createConsoleApiClient,
  verifyRedemptionResponse,
  type ConsoleApiClient,
  type ConsoleBindRegistration,
} from './consoleApi';
import { generateConsoleKey, type ConsoleKeyHandle } from './consoleCrypto';
import {
  buildConsoleHandoffContext,
  type AssistConsoleHandoffContext,
  type AssistTunnelStarter,
} from './sessionHandoff';
import type { RelayWebSocketFactory } from './supportRelayClient';
import type { AssistDashboardTransport } from './supportStreamClient';
import { SupportSession, type SupportSessionSnapshot } from './supportSession';
import {
  createLocalAssistDashboardLoader,
  type AssistDashboardLoader,
  type AssistDashboardMountHandle,
} from './assistDashboardLoader';
import styles from '../rep/RepApp.module.scss';

export interface ConsoleBootstrapConfig {
  directoryUrl: string;
  pinnedDirKeys: Readonly<Record<string, string | Uint8Array>>;
  pinnedMinVersion: number;
  pollIntervalMs?: number;
  /** Exact origin of the rep page that embeds this console. Derived from this host when unset. */
  repOrigin?: string;
}

/** The rep page that frames this console; null when the page is not framed. */
export type ConsoleParentWindow = Pick<Window, 'postMessage'>;

export interface ConsoleAppProps {
  config: ConsoleBootstrapConfig;
  apiClient?: ConsoleApiClient;
  watermarkStore?: DirectoryWatermarkStore;
  fetchImpl?: typeof fetch;
  webSocketFactory?: RelayWebSocketFactory;
  dashboardLoader?: AssistDashboardLoader;
  onReadyForTunnel?: AssistTunnelStarter;
  onSessionActive?: (transport: AssistDashboardTransport) => void;
  parentWindow?: ConsoleParentWindow | null;
}

// Lifetime of an unclaimed bind.
const BIND_TTL_MS = 120_000;
// Time that must remain after the code is typed for the challenge and claim.
const CLAIM_WINDOW_MS = 45_000;
// Floor on the restart delay so a short TTL can never make the restart loop hot.
const MIN_BIND_RESTART_DELAY_MS = 5_000;

type ConsolePhase =
  | 'bootstrapping'
  | 'unsupported'
  | 'not_embedded'
  | 'waiting_claim'
  | 'redeeming'
  | 'code_entry'
  | 'handoff_ready'
  | 'ended'
  | 'error';

export function ConsoleApp({
  config,
  apiClient,
  watermarkStore,
  fetchImpl = fetch,
  webSocketFactory,
  dashboardLoader,
  onReadyForTunnel,
  onSessionActive,
  parentWindow = typeof window !== 'undefined' && window.parent !== window ? window.parent : null,
}: ConsoleAppProps) {
  const { t } = useTranslation();
  const api = useMemo(() => apiClient ?? createConsoleApiClient({ fetchImpl }), [apiClient, fetchImpl]);
  const store = useMemo(
    () => watermarkStore ?? createConsoleDirectoryWatermarkStore(),
    [watermarkStore],
  );
  const loader = useMemo(
    () => dashboardLoader ?? createLocalAssistDashboardLoader(),
    [dashboardLoader],
  );
  const pollIntervalMs = Math.max(1000, config.pollIntervalMs ?? 1500);

  const [phase, setPhase] = useState<ConsolePhase>('bootstrapping');
  const [error, setError] = useState<string | null>(null);
  const [directoryPersistence, setDirectoryPersistence] = useState<'indexeddb' | 'memory' | null>(null);
  const [bindInfo, setBindInfo] = useState<ConsoleBindRegistration | null>(null);
  const [readyClaim, setReadyClaim] = useState<{
    bindId: string;
    claimRedeemCode: string;
    redeemChallenge: string;
  } | null>(null);
  const [codeInput, setCodeInput] = useState('');
  const [claimSent, setClaimSent] = useState(false);
  const [handoff, setHandoff] = useState<AssistConsoleHandoffContext | null>(null);
  const [secretDigits, setSecretDigits] = useState('');
  const [submittingCode, setSubmittingCode] = useState(false);
  const [sessionSnap, setSessionSnap] = useState<SupportSessionSnapshot | null>(null);
  const [activeTransport, setActiveTransport] = useState<AssistDashboardTransport | null>(null);
  const [dashboardMounted, setDashboardMounted] = useState(false);

  const kConRef = useRef<ConsoleKeyHandle | null>(null);
  const directoryRef = useRef<VerifiedBrandDirectory | null>(null);
  const pollChallengeRef = useRef<string | null>(null);
  const sessionRef = useRef<SupportSession | null>(null);
  const dashboardContainerRef = useRef<HTMLDivElement | null>(null);
  const mountedDashboardRef = useRef<AssistDashboardMountHandle | null>(null);
  const serviceVersionRef = useRef('');
  const endingSessionRef = useRef(false);
  const cancelledRef = useRef(false);
  // The secret digits live only here, in console-origin memory, until the handshake consumes them.
  const pendingSecretRef = useRef('');
  const bindReceivedAtRef = useRef(0);
  const repOrigin = useMemo(
    () => resolveRepOrigin(window.location, config.repOrigin),
    [config.repOrigin],
  );

  const unmountDashboard = useCallback(() => {
    mountedDashboardRef.current?.unmount();
    mountedDashboardRef.current = null;
    setDashboardMounted(false);
  }, []);

  const disposeConsoleKey = useCallback(() => {
    kConRef.current?.dispose();
    kConRef.current = null;
  }, []);

  const startBootstrap = useCallback(async () => {
    cancelledRef.current = false;
    endingSessionRef.current = false;
    setPhase('bootstrapping');
    setError(null);
    setBindInfo(null);
    setClaimSent(false);
    setCodeInput('');
    pendingSecretRef.current = '';
    setReadyClaim(null);
    setHandoff(null);
    setSecretDigits('');
    setSessionSnap(null);
    setActiveTransport(null);
    unmountDashboard();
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

      // Spec Section 6.1: directory URL is a required build-time setting with no default.
      if (!config.directoryUrl.trim()) {
        throw new Error(t('assist.console.errorDirectoryUrlMissing'));
      }

      // Spec Section 6.1: fetch and verify K_dir-signed brand directory before code entry.
      const { directory, persistence } = await fetchAndVerifyBrandDirectory(
        config.directoryUrl,
        {
          pinnedDirKeys: config.pinnedDirKeys,
          pinnedMinVersion: config.pinnedMinVersion,
          watermarkStore: store,
        },
        fetchImpl,
      );
      if (cancelledRef.current) return;
      directoryRef.current = directory;
      setDirectoryPersistence(persistence);

      // Spec Section 3.4 step 1: generate non-extractable ECDSA P-256 K_con in memory.
      const kCon = await generateConsoleKey();
      if (cancelledRef.current) return;
      kConRef.current = kCon;

      const registration = await api.registerBind(kCon);
      if (cancelledRef.current) return;
      bindReceivedAtRef.current = performance.now();
      pollChallengeRef.current = registration.poll_challenge;
      setBindInfo(registration);
      setPhase('waiting_claim');
    } catch (err) {
      disposeConsoleKey();
      if (cancelledRef.current) return;
      setError(err instanceof Error ? err.message : t('assist.console.errorGeneric'));
      setPhase('error');
    }
  }, [
    api,
    config.directoryUrl,
    config.pinnedDirKeys,
    config.pinnedMinVersion,
    disposeConsoleKey,
    fetchImpl,
    parentWindow,
    repOrigin,
    store,
    t,
    unmountDashboard,
  ]);

  // startBootstrap changes with the language, which the mirrored customer UI state can switch mid-session; the session must not restart.
  const startBootstrapRef = useRef(startBootstrap);
  startBootstrapRef.current = startBootstrap;

  useEffect(() => {
    void startBootstrapRef.current();
    const handlePageHide = () => {
      unmountDashboard();
      sessionRef.current?.teardown('tab_closed');
      sessionRef.current = null;
      disposeConsoleKey();
    };
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      cancelledRef.current = true;
      window.removeEventListener('pagehide', handlePageHide);
      unmountDashboard();
      sessionRef.current?.teardown('unmounted');
      sessionRef.current = null;
      disposeConsoleKey();
    };
  }, [disposeConsoleKey, unmountDashboard]);

  // Poll bind status at >= 1s intervals until ready, then redeem and verify.
  useEffect(() => {
    if (phase !== 'waiting_claim' || !bindInfo || !claimSent) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const scheduleNext = () => {
      if (!active) return;
      timer = setTimeout(() => void tick(), pollIntervalMs);
    };

    const tick = async () => {
      if (!active || !kConRef.current) return;
      const kCon = kConRef.current;
      try {
        let challenge = pollChallengeRef.current;
        if (!challenge) {
          const fresh = await api.fetchPollChallenge(bindInfo.bind_id);
          if (!active) return;
          challenge = fresh.poll_challenge;
        }
        pollChallengeRef.current = null;

        const pollResp = await api.pollBind(kCon, bindInfo.bind_id, challenge);
        if (!active) return;

        if (pollResp.status === 'pending') {
          pollChallengeRef.current = pollResp.next_poll_challenge;
          scheduleNext();
          return;
        }

        // status === 'ready': transition to redeeming effect.
        setReadyClaim({
          bindId: bindInfo.bind_id,
          claimRedeemCode: pollResp.claim_redeem_code,
          redeemChallenge: pollResp.redeem_challenge,
        });
        setPhase('redeeming');
      } catch (err) {
        if (!active) return;
        const isTerminal =
          (err instanceof ConsoleApiError &&
            (err.status === 404 || err.status === 409 || err.status === 410)) ||
          Date.now() / 1000 >= bindInfo.expires_at;
        if (isTerminal) {
          disposeConsoleKey();
          setError(err instanceof Error ? err.message : t('assist.console.errorGeneric'));
          setPhase('error');
          return;
        }
        // Spec Section 3.4 step 3: on transient poll error while bind_id is unexpired,
        // clear the consumed challenge so the next tick fetches a fresh /poll/challenge.
        pollChallengeRef.current = null;
        scheduleNext();
      }
    };

    scheduleNext();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [api, bindInfo, claimSent, disposeConsoleKey, phase, pollIntervalMs, t]);

  // Restart an unused bind early enough that a code typed just before the
  // restart still has its claim window. Measured on the local monotonic clock
  // from receipt, so a skewed wall clock cannot move it.
  useEffect(() => {
    if (phase !== 'waiting_claim' || !bindInfo || claimSent) return;
    const elapsed = performance.now() - bindReceivedAtRef.current;
    const delay = Math.max(MIN_BIND_RESTART_DELAY_MS, BIND_TTL_MS - CLAIM_WINDOW_MS - elapsed);
    const timer = setTimeout(() => void startBootstrap(), delay);
    return () => clearTimeout(timer);
  }, [bindInfo, claimSent, phase, startBootstrap]);

  const postToParent = useCallback(
    (message: ClaimRequestMessage | FrameStateMessage) => {
      if (!parentWindow || !repOrigin) return;
      parentWindow.postMessage(message, repOrigin);
    },
    [parentWindow, repOrigin],
  );

  const handleSubmitCode = (e: FormEvent) => {
    e.preventDefault();
    if (!bindInfo) return;
    const split = splitCustomerCode(codeInput);
    if (!split) {
      setError(t('assist.console.code.error'));
      return;
    }
    setError(null);
    pendingSecretRef.current = split.secret6;
    setCodeInput('');
    setClaimSent(true);
    // Only the bind id, the locator and the tab code leave this origin.
    postToParent({
      type: CLAIM_REQUEST_TYPE,
      bindId: bindInfo.bind_id,
      locator4: split.locator4,
      tabCode: bindInfo.tab_code,
    });
  };

  // Redeem the reserved claim with K_con PoP and verify rep_credential + lease.
  useEffect(() => {
    if (phase !== 'redeeming' || !readyClaim) return;
    let active = true;

    const doRedeem = async () => {
      const kCon = kConRef.current;
      const dir = directoryRef.current;
      if (!kCon || !dir) return;
      try {
        const { response, monoReqStartSec, monoReqEndSec } = await api.redeemClaim(
          kCon,
          readyClaim.bindId,
          readyClaim.claimRedeemCode,
          readyClaim.redeemChallenge,
        );
        if (!active) return;

        const verified = await verifyRedemptionResponse({
          response,
          kCon,
          directory: dir,
          monoReqStartSec,
          monoReqEndSec,
        });
        if (!active) return;

        const ctx = buildConsoleHandoffContext({
          verified,
          kCon,
          directory: dir,
          api,
        });
        setHandoff(ctx);
        setReadyClaim(null);
        setPhase('code_entry');
      } catch (err) {
        if (!active) return;
        disposeConsoleKey();
        setError(err instanceof Error ? err.message : t('assist.console.errorGeneric'));
        setPhase('error');
      }
    };

    void doRedeem();
    return () => {
      active = false;
    };
  }, [api, disposeConsoleKey, phase, readyClaim, t]);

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
                setError(snap.lastError);
                setPhase('code_entry');
              } else if (snap.state === 'ENDED') {
                if (snap.lastError) setError(snap.lastError);
                unmountDashboard();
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
      setError(err instanceof Error ? err.message : t('assist.console.errorGeneric'));
    } finally {
      setSubmittingCode(false);
    }
  }, [disposeConsoleKey, handoff, onReadyForTunnel, onSessionActive, t, unmountDashboard, webSocketFactory]);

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
  // as soon as the approved claim has been redeemed and verified.
  useEffect(() => {
    if (phase !== 'code_entry' || !handoff || !pendingSecretRef.current) return;
    const secret = pendingSecretRef.current;
    pendingSecretRef.current = '';
    void startSession(secret);
  }, [phase, handoff, startSession]);

  // Tell the rep page when the dashboard is live so it can give the frame the whole window.
  const frameState: FrameState = dashboardMounted
    ? 'active'
    : phase === 'redeeming' ||
        phase === 'code_entry' ||
        phase === 'handoff_ready' ||
        (phase === 'waiting_claim' && claimSent)
      ? 'busy'
      : 'idle';
  useEffect(() => {
    postToParent({ type: FRAME_STATE_TYPE, state: frameState });
  }, [frameState, postToParent]);

  useEffect(() => {
    if (!parentWindow) return;
    document.body.style.background = 'transparent';
  }, [parentWindow]);

  const handleEndSession = useCallback(async () => {
    if (!handoff) return;
    setError(null);
    setSubmittingCode(true);
    endingSessionRef.current = true;
    unmountDashboard();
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
      setError(err instanceof Error ? err.message : t('assist.console.errorGeneric'));
    } finally {
      endingSessionRef.current = false;
      disposeConsoleKey();
      setSubmittingCode(false);
    }
  }, [disposeConsoleKey, handoff, t, unmountDashboard]);

  // Mount the separate assist-mode dashboard entry once the sealed session
  // reaches ACTIVE_CONNECTED and tear it down when the session ends.
  useEffect(() => {
    if (!activeTransport || !handoff) return;
    const container = dashboardContainerRef.current;
    if (!container) return;
    let cancelled = false;

    const mountDashboard = async () => {
      try {
        const mod = await loader.load({
          webCommit: activeTransport.webCommit,
          bundleIntegrityDigest: activeTransport.bundleIntegrityDigest,
        });
        if (cancelled) return;
        const handle = mod.mount(container, activeTransport, {
          sessionId: activeTransport.sessionId,
          brandId: activeTransport.brandId,
          brandName: activeTransport.brandName,
          reportedManufacturer: handoff.reportedManufacturer,
          reportedModel: handoff.reportedModel,
          proofLevel: handoff.proofLevel,
          webCommit: activeTransport.webCommit,
          serviceVersion: sessionRef.current?.getSnapshot().serviceVersion ?? serviceVersionRef.current,
          onEndSession: handleEndSession,
        });
        if (cancelled) {
          handle.unmount();
          return;
        }
        mountedDashboardRef.current = handle;
        setDashboardMounted(true);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : t('assist.console.errorGeneric'));
      }
    };

    void mountDashboard();
    return () => {
      cancelled = true;
      unmountDashboard();
    };
  }, [activeTransport, handleEndSession, handoff, loader, t, unmountDashboard]);

  const showCard = (children: ReactNode, testId?: string) => (
    <section className={styles.card} data-testid={testId}>
      {children}
    </section>
  );

  return (
    <>
      {activeTransport && (
        <div
          ref={dashboardContainerRef}
          data-testid="console-dashboard-host"
          style={dashboardMounted ? { position: 'fixed', inset: 0, zIndex: 20 } : undefined}
        />
      )}
      <main className={parentWindow ? styles.shellEmbedded : styles.shell} hidden={dashboardMounted}>
        {error && (
          <Notice tone="critical" role="alert">
            {error}
          </Notice>
        )}

        {directoryPersistence === 'memory' && (
          <span className={`${styles.badge} ${styles.badgeWarn}`} data-testid="dir-memory-fallback">
            {t('assist.console.directoryMemoryFallback')}
          </span>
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

        {phase === 'waiting_claim' && bindInfo && !claimSent && (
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

        {phase === 'waiting_claim' && claimSent && (
          <p className={styles.subtitle} role="status" data-testid="console-waiting-passkey">
            {t('assist.console.waitingPasskey')}
          </p>
        )}

        {phase === 'redeeming' && (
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
                <div className={styles.metaItem}>
                  <span className={styles.metaLabel}>{t('assist.rep.admin.pcProofLabel')}</span>
                  <span className={styles.metaValue} data-testid="console-pc-proof">
                    {t('assist.pcProof.selfReportedWithModel', {
                      model: [handoff.reportedManufacturer, handoff.reportedModel]
                        .filter(Boolean)
                        .join(' '),
                    })}
                  </span>
                </div>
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
