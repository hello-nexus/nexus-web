// Host-owned renderer for the `<ui-support-assist />` SDK element.
//
// Security boundaries:
// - The app worker passes zero props and receives only coarse lifecycle events
//   ('idle' | 'code_shown' | 'connected' | 'ended') via `statechange`.
// - The worker never sees the 10-digit code, rep identity, receipts, or any
//   approval/offer control.
// - Approvals (identity and session extension) are native prompts: this element
//   only shows that a native prompt is waiting and never renders an approve button.
// - First-use capability approval is host-owned here: until the user accepts on
//   the consent screen (calling POST /assist/apps/{appId}/approve once), zero
//   offers and zero directory fetches are made.

import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Download, LifeBuoy, RefreshCw, Shield, ShieldOff, XCircle } from 'lucide-react';
import type { HostProps } from './components';
import { SdkAppIdContext } from '../appIdContext';
import { useSupportAssistContext } from '../supportAssistContext';
import {
  SUPPORT_ASSIST_CONSENT_VERSION,
  approveSupportAssistApp,
  cancelSupportAssistOffer,
  endSupportAssistSession,
  exportSupportAssistReceipt,
  extendSupportAssistSession,
  fetchSupportAssistEligibility,
  fetchSupportAssistReceipts,
  fetchSupportAssistStatus,
  revokeSupportAssistApp,
  startSupportAssistOffer,
  type AssistAppEligibility,
  type AssistExportActivity,
  type AssistReceiptList,
  type AssistReceiptSummary,
  type AssistSessionState,
  type AssistStatus,
} from '../supportAssistClient';
import { isRemotePaired, isTunnelActive } from '../../api/service';
import { isAssistMode } from '../../api/assistTransport';
import { useTranslation } from '../../lib/i18n';
import { useUnitPrefs } from '../../hooks/useUiSettings';
import { formatDateTime, hour12OptionFor } from '../../lib/units';
import { Card } from '../../components/common/Card/Card';
import { Button } from '../../components/common/Button/Button';
import { Badge } from '../../components/common/Badge/Badge';
import { Notice, NoticeSecondary } from '../../components/common/Notice/Notice';
import { ConfirmModal } from '../../components/common/ConfirmModal/ConfirmModal';
import { HoverTooltip } from '../../components/common/HoverTooltip/HoverTooltip';
import styles from './SupportAssistHost.module.scss';

type CoarseWorkerState = 'idle' | 'code_shown' | 'connected' | 'ended';

const STATUS_POLL_MS = 2000;

function toCoarseState(state: AssistSessionState): CoarseWorkerState {
  switch (state) {
    case 'offer_open':
    case 'awaiting_identity_approval':
      return 'code_shown';
    case 'active_connected':
    case 'frozen_for_resumption':
      return 'connected';
    case 'ended':
      return 'ended';
    case 'off':
    default:
      return 'idle';
  }
}

function isEligibilityRenderable(e: AssistAppEligibility): boolean {
  if (!e.marketplaceVerified || !e.declaresSupportAssist) return false;
  if (e.directoryListed === false || e.pcEligible === false) return false;
  return true;
}

function formatDuration(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) return `${hours}:${pad(mins)}:${pad(secs)}`;
  return `${mins}:${pad(secs)}`;
}

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

function exportKindLabel(kind: string, t: (key: string, params?: Record<string, string | number>) => string): string {
  if (kind === 'support_bundle') return t('assist.host.export.supportBundle');
  if (kind === 'diagnostics_report') return t('assist.host.export.diagnosticsReport');
  return t('assist.host.export.generic');
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function SupportAssistHost(p: HostProps) {
  const { t, language } = useTranslation();
  const { dateFormat, timeFormat } = useUnitPrefs();
  const appId = useContext(SdkAppIdContext);
  const { declared, surface, preview } = useSupportAssistContext();

  const canAttempt = !!appId
    && declared
    && !preview
    && surface === 'page'
    && !isRemotePaired
    && !isTunnelActive()
    && !isAssistMode();

  const [eligibility, setEligibility] = useState<AssistAppEligibility | null>(null);
  const [status, setStatus] = useState<AssistStatus | null>(null);
  const [receiptList, setReceiptList] = useState<AssistReceiptList | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [extensionPendingLocal, setExtensionPendingLocal] = useState(false);
  const [revokeOpen, setRevokeOpen] = useState(false);
  const [exportingId, setExportingId] = useState<string | null>(null);

  // Local 1-second counters synced from server snapshots.
  const [offerRemaining, setOfferRemaining] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState(0);

  const emitRef = useRef(p.__events?.statechange);
  emitRef.current = p.__events?.statechange;
  const lastEmittedRef = useRef<CoarseWorkerState | null>(null);

  const emitCoarseTransition = useCallback((nextState: AssistSessionState) => {
    const coarse = toCoarseState(nextState);
    // Never emit 'idle' before a session has ever started, and never emit duplicates.
    if (lastEmittedRef.current === null && coarse === 'idle') return;
    if (lastEmittedRef.current === coarse) return;
    lastEmittedRef.current = coarse;
    emitRef.current?.(coarse);
  }, []);

  const syncStatus = useCallback((next: AssistStatus | null) => {
    setStatus(next);
    if (!next) return;
    setOfferRemaining(Math.max(0, Math.floor(next.offerRemainingSeconds)));
    setElapsedSeconds(Math.max(0, Math.floor(next.elapsedSeconds)));
    setRemainingSeconds(Math.max(0, Math.floor(next.remainingSessionSeconds)));
    if (next.extended || next.state === 'ended' || next.state === 'off') {
      setExtensionPendingLocal(false);
    } else if (next.extensionPending) {
      setExtensionPendingLocal(true);
    }
    emitCoarseTransition(next.state);
  }, [emitCoarseTransition]);

  const loadReceipts = useCallback(async (signal?: AbortSignal) => {
    const list = await fetchSupportAssistReceipts(signal);
    if (list) setReceiptList(list);
  }, []);

  // Initial eligibility check (local only; makes zero directory fetches before approval).
  useEffect(() => {
    if (!canAttempt || !appId) {
      setEligibility(null);
      return;
    }
    const controller = new AbortController();
    void fetchSupportAssistEligibility(appId, controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      setEligibility(res);
    });
    return () => controller.abort();
  }, [canAttempt, appId]);

  const approved = eligibility?.approved === true;
  const renderable = canAttempt && eligibility !== null && isEligibilityRenderable(eligibility);

  // When already approved, load initial status and past receipts.
  useEffect(() => {
    if (!renderable || !approved) return;
    const controller = new AbortController();
    void fetchSupportAssistStatus(controller.signal).then((s) => {
      if (controller.signal.aborted) return;
      if (s) syncStatus(s);
    });
    void loadReceipts(controller.signal);
    return () => controller.abort();
  }, [renderable, approved, syncStatus, loadReceipts]);

  const currentState: AssistSessionState = status?.state ?? 'off';
  const shouldPoll = renderable && approved && (
    currentState === 'offer_open'
    || currentState === 'awaiting_identity_approval'
    || currentState === 'active_connected'
    || currentState === 'frozen_for_resumption'
  );

  // Poll /assist/status while an offer or session is active.
  useEffect(() => {
    if (!shouldPoll) return;
    const controller = new AbortController();
    const id = window.setInterval(() => {
      void fetchSupportAssistStatus(controller.signal).then((s) => {
        if (controller.signal.aborted || !s) return;
        syncStatus(s);
        if (s.state === 'ended' || s.state === 'off') {
          void loadReceipts(controller.signal);
        }
      });
    }, STATUS_POLL_MS);
    return () => {
      controller.abort();
      window.clearInterval(id);
    };
  }, [shouldPoll, currentState, syncStatus, loadReceipts]);

  // 1-second local countdown / elapsed timer tick.
  useEffect(() => {
    if (!renderable || !approved) return;
    if (currentState === 'offer_open') {
      const id = window.setInterval(() => {
        setOfferRemaining((prev) => (prev > 0 ? prev - 1 : 0));
      }, 1000);
      return () => window.clearInterval(id);
    }
    if (currentState === 'active_connected' || currentState === 'frozen_for_resumption') {
      const id = window.setInterval(() => {
        setElapsedSeconds((prev) => prev + 1);
        setRemainingSeconds((prev) => (prev > 0 ? prev - 1 : 0));
      }, 1000);
      return () => window.clearInterval(id);
    }
    return undefined;
  }, [renderable, approved, currentState]);

  const handleShowCode = useCallback(async () => {
    if (!appId || !eligibility || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (!eligibility.approved) {
        const approval = await approveSupportAssistApp(appId);
        if (!approval.ok) {
          setError(approval.error ?? t('assist.host.error.approveFailed'));
          return;
        }
        setEligibility((prev) => (prev ? { ...prev, approved: true } : prev));
      }

      const offer = await startSupportAssistOffer(appId, SUPPORT_ASSIST_CONSENT_VERSION);
      if (!offer.ok || !offer.displayCode) {
        setError(offer.error ?? t('assist.host.error.offerFailed'));
        return;
      }

      setEligibility((prev) => (prev ? {
        ...prev,
        approved: true,
        directoryListed: true,
        brandId: offer.brandId ?? prev.brandId,
        brandName: offer.brandName ?? prev.brandName,
      } : prev));

      syncStatus({
        state: 'offer_open',
        localSessionId: offer.localSessionId ?? null,
        sessionId: offer.sessionId ?? null,
        brandId: offer.brandId ?? eligibility.brandId ?? null,
        brandName: offer.brandName ?? eligibility.brandName ?? null,
        displayCode: offer.displayCode,
        offerRemainingSeconds: offer.offerRemainingSeconds ?? offer.offerTtlSeconds ?? 600,
        repDisplayName: null,
        repId: null,
        elapsedSeconds: 0,
        remainingSessionSeconds: 0,
        mode: 'view_only',
        canExtend: false,
        extended: false,
      });
    } finally {
      setBusy(false);
    }
  }, [appId, eligibility, busy, syncStatus, t]);

  const handleNewCode = useCallback(async () => {
    if (!appId || busy) return;
    setBusy(true);
    setError(null);
    try {
      await cancelSupportAssistOffer();
      const offer = await startSupportAssistOffer(appId, SUPPORT_ASSIST_CONSENT_VERSION);
      if (!offer.ok || !offer.displayCode) {
        setError(offer.error ?? t('assist.host.error.offerFailed'));
        return;
      }
      syncStatus({
        state: 'offer_open',
        localSessionId: offer.localSessionId ?? null,
        sessionId: offer.sessionId ?? null,
        brandId: offer.brandId ?? eligibility?.brandId ?? null,
        brandName: offer.brandName ?? eligibility?.brandName ?? null,
        displayCode: offer.displayCode,
        offerRemainingSeconds: offer.offerRemainingSeconds ?? offer.offerTtlSeconds ?? 600,
        repDisplayName: null,
        repId: null,
        elapsedSeconds: 0,
        remainingSessionSeconds: 0,
        mode: 'view_only',
        canExtend: false,
        extended: false,
      });
    } finally {
      setBusy(false);
    }
  }, [appId, busy, eligibility, syncStatus, t]);

  const handleCancelOffer = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await cancelSupportAssistOffer();
      if (!res.ok) {
        setError(res.error ?? t('assist.host.error.cancelFailed'));
        return;
      }
      syncStatus({
        state: 'off',
        offerRemainingSeconds: 0,
        elapsedSeconds: 0,
        remainingSessionSeconds: 0,
        mode: 'view_only',
        canExtend: false,
        extended: false,
      });
    } finally {
      setBusy(false);
    }
  }, [busy, syncStatus, t]);

  const handleEndSession = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await endSupportAssistSession();
      if (!res.ok) {
        setError(res.error ?? t('assist.host.error.endFailed'));
        return;
      }
      syncStatus({
        state: 'ended',
        offerRemainingSeconds: 0,
        elapsedSeconds,
        remainingSessionSeconds: 0,
        mode: 'view_only',
        canExtend: false,
        extended: status?.extended ?? false,
      });
      void loadReceipts();
    } finally {
      setBusy(false);
    }
  }, [busy, elapsedSeconds, loadReceipts, status?.extended, syncStatus, t]);

  const handleExtend = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await extendSupportAssistSession();
      if (!res.ok) {
        setError(res.error ?? t('assist.host.error.extendFailed'));
        return;
      }
      if (res.pending) {
        setExtensionPendingLocal(true);
      } else {
        setExtensionPendingLocal(false);
        if (typeof res.remainingSessionSeconds === 'number') {
          setRemainingSeconds(Math.max(0, Math.floor(res.remainingSessionSeconds)));
        }
        setStatus((prev) => (prev ? { ...prev, extended: true, canExtend: false } : prev));
      }
    } finally {
      setBusy(false);
    }
  }, [busy, t]);

  const handleRevokeConfirm = useCallback(async () => {
    if (!appId || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await revokeSupportAssistApp(appId);
      if (!res.ok) {
        setError(res.error ?? t('assist.host.error.revokeFailed'));
        return;
      }
      setRevokeOpen(false);
      setExtensionPendingLocal(false);
      setEligibility((prev) => (prev ? { ...prev, approved: false } : prev));
      syncStatus({
        state: 'off',
        offerRemainingSeconds: 0,
        elapsedSeconds: 0,
        remainingSessionSeconds: 0,
        mode: 'view_only',
        canExtend: false,
        extended: false,
      });
      setReceiptList(null);
    } finally {
      setBusy(false);
    }
  }, [appId, busy, syncStatus, t]);

  const handleExportReceipt = useCallback(async (receipt: AssistReceiptSummary) => {
    if (exportingId) return;
    setExportingId(receipt.localSessionId);
    setError(null);
    try {
      const exported = await exportSupportAssistReceipt(receipt.localSessionId);
      if (!exported) {
        setError(t('assist.host.error.exportFailed'));
        return;
      }
      triggerBlobDownload(exported.blob, exported.filename);
    } finally {
      setExportingId(null);
    }
  }, [exportingId, t]);

  const handleDismissEnded = useCallback(() => {
    setError(null);
    syncStatus({
      state: 'off',
      offerRemainingSeconds: 0,
      elapsedSeconds: 0,
      remainingSessionSeconds: 0,
      mode: 'view_only',
      canExtend: false,
      extended: false,
    });
  }, [syncStatus]);

  if (!renderable) return null;

  const brandName = status?.brandName ?? eligibility.brandName ?? null;
  const heading = brandName
    ? t('assist.host.titleWithBrand', { brand: brandName })
    : t('assist.host.title');

  const formatTimestamp = (utcMs: number): string => {
    if (!utcMs) return '';
    return formatDateTime(
      new Date(utcMs),
      dateFormat,
      {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hour12: hour12OptionFor(timeFormat),
      },
      { variant: 'year', locale: language },
    );
  };

  const renderExportNotice = (exp: AssistExportActivity) => {
    const kind = exportKindLabel(exp.kind, t);
    const rep = status?.repDisplayName ?? brandName ?? t('assist.host.specialistFallback');
    return (
      <Notice tone="info" key={exp.exportId}>
        {t('assist.host.export.inProgress', { rep, kind })}
      </Notice>
    );
  };

  const isOfferExpired = currentState === 'offer_open' && offerRemaining <= 0;
  const isActive = currentState === 'active_connected' || currentState === 'frozen_for_resumption';
  const extensionPending = extensionPendingLocal || status?.extensionPending === true;

  return (
    <div className={styles.root} data-testid="support-assist-host">
      <Card>
        <div className={styles.cardBody}>
          <div className={styles.headerRow}>
            <div className={styles.titleGroup}>
              <LifeBuoy size={18} className={styles.titleIcon} aria-hidden="true" />
              <h2 className={styles.title}>{heading}</h2>
            </div>
            {isActive && (
              <div className={styles.badges}>
                <Badge
                  label={currentState === 'frozen_for_resumption'
                    ? t('assist.host.status.reconnecting')
                    : t('assist.host.status.connected')}
                  color={currentState === 'frozen_for_resumption' ? 'var(--warn)' : 'var(--good)'}
                />
                <Badge label={t('assist.host.mode.viewOnly')} color="var(--accent)" />
              </div>
            )}
          </div>

          {error && <Notice tone="critical">{error}</Notice>}

          {/* Consent / idle screen */}
          {(!approved || currentState === 'off') && (
            <>
              <ul className={styles.consentList}>
                <li>
                  {brandName
                    ? t('assist.host.consent.bullet1WithBrand', { brand: brandName })
                    : t('assist.host.consent.bullet1Generic')}
                </li>
                <li>{t('assist.host.consent.bullet2')}</li>
                <li>{t('assist.host.consent.bullet3')}</li>
                <li>{t('assist.host.consent.bullet4')}</li>
                <li>{t('assist.host.consent.bullet5')}</li>
                <li>{t('assist.host.consent.bullet6')}</li>
              </ul>

              {!approved && (
                <Notice tone="info">
                  {t('assist.host.approval.firstUseNotice')}
                </Notice>
              )}

              <p className={styles.consentMeta}>
                {t('assist.host.consent.version', { version: SUPPORT_ASSIST_CONSENT_VERSION })}
              </p>

              <div className={styles.actions}>
                <div className={styles.primaryActions}>
                  <Button
                    type="button"
                    tone="accent"
                    disabled={busy}
                    onClick={() => { void handleShowCode(); }}
                  >
                    {t('assist.host.action.showCode')}
                  </Button>
                </div>
                {approved && (
                  <HoverTooltip body={t('assist.host.action.turnOffTooltip')}>
                    <Button
                      type="button"
                      tone="ghost"
                      size="sm"
                      icon={<ShieldOff size={14} aria-hidden="true" />}
                      disabled={busy}
                      onClick={() => setRevokeOpen(true)}
                    >
                      {t('assist.host.action.turnOff')}
                    </Button>
                  </HoverTooltip>
                )}
              </div>
            </>
          )}

          {/* Offer open: 10-digit code + countdown */}
          {approved && currentState === 'offer_open' && (
            <>
              {isOfferExpired ? (
                <Notice tone="warning">
                  {t('assist.host.code.expired')}
                </Notice>
              ) : (
                <div className={styles.codeBox}>
                  <span className={`${styles.codeValue} selectable`} data-testid="support-assist-code">
                    {status?.displayCode ?? ''}
                  </span>
                  <span className={styles.countdown} data-testid="support-assist-countdown">
                    {t('assist.host.code.expiresIn', { time: formatDuration(offerRemaining) })}
                  </span>
                </div>
              )}

              <Notice tone="info">
                {t('assist.host.code.shareWarning')}
              </Notice>

              <div className={styles.actions}>
                <div className={styles.primaryActions}>
                  <Button
                    type="button"
                    tone={isOfferExpired ? 'accent' : 'neutral'}
                    icon={<RefreshCw size={14} aria-hidden="true" />}
                    disabled={busy}
                    onClick={() => { void handleNewCode(); }}
                  >
                    {t('assist.host.action.newCode')}
                  </Button>
                  <Button
                    type="button"
                    tone="ghost"
                    disabled={busy}
                    onClick={() => { void handleCancelOffer(); }}
                  >
                    {t('confirm.cancel')}
                  </Button>
                </div>
              </div>
            </>
          )}

          {/* Waiting for native identity approval (never shows an approve button or rep identity) */}
          {approved && currentState === 'awaiting_identity_approval' && (
            <>
              <div data-testid="support-assist-native-approval-wait">
                <Notice tone="info">
                  {t('assist.host.approval.waitingIdentity')}
                  <NoticeSecondary>{t('assist.host.approval.waitingIdentityHint')}</NoticeSecondary>
                </Notice>
              </div>

              <div className={styles.actions}>
                <div className={styles.primaryActions}>
                  <Button
                    type="button"
                    tone="ghost"
                    disabled={busy}
                    onClick={() => { void handleCancelOffer(); }}
                  >
                    {t('confirm.cancel')}
                  </Button>
                </div>
              </div>
            </>
          )}

          {/* Active connected / reconnecting session */}
          {approved && isActive && (
            <>
              <dl className={styles.statusGrid}>
                {status?.repDisplayName && (
                  <div className={styles.statusCell}>
                    <dt className={styles.statusLabel}>{t('assist.host.status.specialist')}</dt>
                    <dd className={`${styles.statusValue} selectable`} data-testid="support-assist-rep">
                      {brandName
                        ? t('assist.host.status.repWithBrand', { rep: status.repDisplayName, brand: brandName })
                        : status.repDisplayName}
                    </dd>
                  </div>
                )}
                <div className={styles.statusCell}>
                  <dt className={styles.statusLabel}>{t('assist.host.status.mode')}</dt>
                  <dd className={styles.statusValue}>{t('assist.host.mode.viewOnly')}</dd>
                </div>
                <div className={styles.statusCell}>
                  <dt className={styles.statusLabel}>{t('assist.host.status.elapsed')}</dt>
                  <dd className={styles.statusNumeric} data-testid="support-assist-elapsed">
                    {formatDuration(elapsedSeconds)}
                  </dd>
                </div>
                <div className={styles.statusCell}>
                  <dt className={styles.statusLabel}>{t('assist.host.status.remaining')}</dt>
                  <dd className={styles.statusNumeric}>
                    {formatDuration(remainingSeconds)}
                  </dd>
                </div>
              </dl>

              {status?.activeExport && status.activeExport.status === 'in_progress' && (
                renderExportNotice(status.activeExport)
              )}

              {status?.completedExports && status.completedExports.length > 0 && (
                <div className={styles.exportList}>
                  <h3 className={styles.sectionHeading}>{t('assist.host.export.completedHeading')}</h3>
                  {status.completedExports.map((exp) => (
                    <div key={exp.exportId} className={styles.exportRow}>
                      <span>{exportKindLabel(exp.kind, t)}</span>
                      <span>{formatByteSize(exp.totalBytes)}</span>
                    </div>
                  ))}
                </div>
              )}

              {extensionPending && (
                <div data-testid="support-assist-native-extend-wait">
                  <Notice tone="info">
                    {t('assist.host.approval.waitingExtension')}
                  </Notice>
                </div>
              )}

              <div className={styles.actions}>
                <div className={styles.primaryActions}>
                  <Button
                    type="button"
                    tone="danger"
                    icon={<XCircle size={14} aria-hidden="true" />}
                    disabled={busy}
                    onClick={() => { void handleEndSession(); }}
                  >
                    {t('assist.host.action.endSession')}
                  </Button>
                  {!extensionPending && status?.canExtend && !status?.extended && (
                    <Button
                      type="button"
                      tone="neutral"
                      disabled={busy}
                      onClick={() => { void handleExtend(); }}
                    >
                      {t('assist.host.action.extend')}
                    </Button>
                  )}
                  {status?.extended && (
                    <Badge label={t('assist.host.status.extended')} color="var(--text-dim)" />
                  )}
                </div>
              </div>
            </>
          )}

          {/* Session ended */}
          {approved && currentState === 'ended' && (
            <>
              <div data-testid="support-assist-ended">
                <Notice tone="info">
                  {t('assist.host.status.ended')}
                </Notice>
              </div>
              <div className={styles.actions}>
                <div className={styles.primaryActions}>
                  <Button
                    type="button"
                    tone="neutral"
                    onClick={handleDismissEnded}
                  >
                    {t('assist.host.action.done')}
                  </Button>
                </div>
              </div>
            </>
          )}
        </div>
      </Card>

      {/* Past session receipts */}
      {approved && receiptList && (receiptList.integrityCompromised || receiptList.receipts.length > 0) && (
        <Card>
          <div className={styles.cardBody}>
            <div className={styles.titleGroup}>
              <Shield size={16} className={styles.titleIcon} aria-hidden="true" />
              <h3 className={styles.sectionHeading}>{t('assist.host.receipts.heading')}</h3>
            </div>

            {receiptList.integrityCompromised && (
              <Notice tone="warning">
                {t('assist.host.receipts.integrityWarning')}
              </Notice>
            )}

            {receiptList.receipts.length > 0 && (
              <div className={styles.receiptList}>
                {receiptList.receipts.map((r) => {
                  const durationSec = r.endedAtUtcMs && r.startedAtUtcMs && r.endedAtUtcMs >= r.startedAtUtcMs
                    ? Math.round((r.endedAtUtcMs - r.startedAtUtcMs) / 1000)
                    : null;
                  const metaParts: string[] = [];
                  if (durationSec !== null) metaParts.push(formatDuration(durationSec));
                  if (r.repDisplayName) metaParts.push(r.repDisplayName);
                  if (r.endReason) metaParts.push(r.endReason);
                  if (r.consentVersion) metaParts.push(t('assist.host.consent.version', { version: r.consentVersion }));

                  return (
                    <div key={r.localSessionId} className={styles.receiptRow} data-testid="support-assist-receipt">
                      <div className={styles.receiptInfo}>
                        <span className={`${styles.receiptPrimary} selectable`}>
                          {formatTimestamp(r.startedAtUtcMs) || r.sessionId}
                        </span>
                        {metaParts.length > 0 && (
                          <span className={`${styles.receiptMeta} selectable`}>
                            {metaParts.join(', ')}
                          </span>
                        )}
                      </div>
                      <Button
                        type="button"
                        tone="neutral"
                        size="sm"
                        icon={<Download size={14} aria-hidden="true" />}
                        disabled={exportingId === r.localSessionId}
                        onClick={() => { void handleExportReceipt(r); }}
                      >
                        {t('assist.host.receipts.export')}
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </Card>
      )}

      <ConfirmModal
        open={revokeOpen}
        title={t('assist.host.revoke.title')}
        message={t('assist.host.revoke.message')}
        confirmLabel={t('assist.host.revoke.confirm')}
        cancelLabel={t('confirm.cancel')}
        destructive
        confirmDisabled={busy}
        cancelDisabled={busy}
        onConfirm={() => { void handleRevokeConfirm(); }}
        onCancel={() => setRevokeOpen(false)}
      />
    </div>
  );
}
