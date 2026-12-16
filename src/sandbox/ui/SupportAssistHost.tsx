// Host-owned renderer for the `<ui-support-assist />` SDK element.
//
// Security boundaries:
// - The app worker passes zero props and receives only coarse lifecycle events
//   ('idle' | 'code_shown' | 'connected' | 'ended') via `statechange`.
// - The worker never sees the 10-digit code, rep identity, receipts, or any
//   approval/offer control.
// - Approvals (identity and session extension) are native prompts: this element
//   only shows that a native prompt is waiting and never renders an approve button.
// - First-use capability approval and consent acceptance go through a host-owned
//   portaled ConfirmModal on document.body (outside the app's RemoteTree layout),
//   require a trusted, visible, unobscured user activation, and refuse to render
//   inside ui-layer/ui-manipulable/ui-sprite/interactive or redressing ancestors.

import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type SyntheticEvent,
} from 'react';
import { Download, LifeBuoy, RefreshCw, Shield, ShieldOff, XCircle } from 'lucide-react';
import type { HostProps } from './components';
import { SdkAppIdContext } from '../appIdContext';
import {
  useIsInDisallowedSupportAssistAncestor,
  useSupportAssistContext,
} from '../supportAssistContext';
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
const BLOB_REVOKE_DELAY_MS = 1000;
const MIN_HOST_WIDTH_PX = 160;
const MIN_HOST_HEIGHT_PX = 40;
const MIN_BUTTON_WIDTH_PX = 24;
const MIN_BUTTON_HEIGHT_PX = 16;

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
  window.setTimeout(() => URL.revokeObjectURL(url), BLOB_REVOKE_DELAY_MS);
}

function hasRedressingStyle(el: HTMLElement): boolean {
  if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') return false;
  const cs = window.getComputedStyle(el);
  if (cs.visibility === 'hidden' || cs.visibility === 'collapse') return true;
  if (cs.pointerEvents === 'none') return true;
  if (cs.opacity !== '' && Number.parseFloat(cs.opacity) < 1) return true;
  if (cs.transform && cs.transform !== 'none') return true;
  if (cs.clipPath && cs.clipPath !== 'none') return true;
  return false;
}

/**
 * Inspects ancestors inside the app's sandbox tree (stopping at `[data-sandbox-root]`
 * or `document.body`) for UI redressing: transparency, disabled pointer-events,
 * transforms, clip-path, or overflow clipping that hides or shrinks the host element.
 */
function hasRedressingAncestor(el: HTMLElement | null): boolean {
  if (!el || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
    return false;
  }
  const elRect = el.getBoundingClientRect();
  const hasElBox = elRect.width > 0 || elRect.height > 0;
  let cur: HTMLElement | null = el.parentElement;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    if (cur.hasAttribute('data-sandbox-root')) break;
    if (hasRedressingStyle(cur)) return true;

    const cs = window.getComputedStyle(cur);
    const clipX = cs.overflowX === 'hidden' || cs.overflowX === 'clip';
    const clipY = cs.overflowY === 'hidden' || cs.overflowY === 'clip';
    const clipBoth = (cs.overflow === 'hidden' || cs.overflow === 'clip') || (clipX && clipY);
    if (clipBoth) return true;

    if (clipX || clipY) {
      const ancRect = cur.getBoundingClientRect();
      const hasAncBox = ancRect.width > 0 || ancRect.height > 0;
      if (hasAncBox) {
        if (clipX && ancRect.width < MIN_HOST_WIDTH_PX) return true;
        if (clipY && ancRect.height < MIN_HOST_HEIGHT_PX) return true;
        if (hasElBox) {
          if (clipX && (elRect.left < ancRect.left - 1 || elRect.right > ancRect.right + 1)) return true;
          if (clipY && (elRect.top < ancRect.top - 1 || elRect.bottom > ancRect.bottom + 1)) return true;
        }
      }
    }
    cur = cur.parentElement;
  }
  return false;
}

type TrustedEventVerifier = (e: ReactMouseEvent<HTMLElement>) => boolean;
const defaultTrustedEventVerifier: TrustedEventVerifier = (e) => e.isTrusted === true;
let trustedEventVerifier: TrustedEventVerifier = defaultTrustedEventVerifier;

/** Test-only seam for jsdom where MouseEvent.isTrusted is non-configurable.
 *  No-op outside Vitest (`import.meta.env.MODE === 'test'`). */
export function setTrustedEventVerifierForTest(fn: TrustedEventVerifier | null): void {
  if (import.meta.env.MODE !== 'test') return;
  trustedEventVerifier = fn ?? defaultTrustedEventVerifier;
}

/**
 * Verifies that a click on a host-owned control is a real, visible, unobscured
 * user activation: `isTrusted`, active `userActivation` when available, no
 * redressing styles/ancestors, non-shrunk dimensions, and hit-test target match.
 */
function verifyTrustedVisibleClick(
  e: ReactMouseEvent<HTMLElement> | undefined,
  opts: { rootEl?: HTMLElement | null; isPortaled?: boolean } = {},
): boolean {
  if (!e || !trustedEventVerifier(e)) return false;

  const ua = (navigator as Navigator & { userActivation?: { isActive?: boolean } }).userActivation;
  if (ua && ua.isActive === false) return false;

  const target = e.currentTarget;
  if (!target || !target.isConnected) return false;
  if (hasRedressingStyle(target)) return false;
  if (!opts.isPortaled && hasRedressingAncestor(opts.rootEl ?? target)) return false;

  const rect = target.getBoundingClientRect();
  const hasRealLayout = rect.width > 0 || rect.height > 0;
  if (hasRealLayout) {
    if (rect.width < MIN_BUTTON_WIDTH_PX || rect.height < MIN_BUTTON_HEIGHT_PX) return false;
    if (!opts.isPortaled && opts.rootEl) {
      const rootRect = opts.rootEl.getBoundingClientRect();
      if ((rootRect.width > 0 || rootRect.height > 0)
        && (rootRect.width < MIN_HOST_WIDTH_PX || rootRect.height < MIN_HOST_HEIGHT_PX)) {
        return false;
      }
    }
  }

  if (typeof document.elementFromPoint === 'function') {
    if (e.clientX !== 0 || e.clientY !== 0) {
      const hit = document.elementFromPoint(e.clientX, e.clientY);
      if (!hit || (target !== hit && !target.contains(hit))) return false;
    } else if (hasRealLayout) {
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      if (!hit || (target !== hit && !target.contains(hit))) return false;
    }
  }

  return true;
}

function stopHostEvent(e: SyntheticEvent): void {
  e.stopPropagation();
}

export function SupportAssistHost(p: HostProps) {
  const { t, language } = useTranslation();
  const { dateFormat, timeFormat } = useUnitPrefs();
  const appId = useContext(SdkAppIdContext);
  const { declared, surface, preview } = useSupportAssistContext();
  const inDisallowedAncestor = useIsInDisallowedSupportAssistAncestor();

  const rootRef = useRef<HTMLDivElement | null>(null);
  const [containerBlocked, setContainerBlocked] = useState(false);

  const canAttempt = !!appId
    && declared
    && !preview
    && surface === 'page'
    && !inDisallowedAncestor
    && !containerBlocked
    && !isRemotePaired
    && !isTunnelActive()
    && !isAssistMode();

  const [eligibility, setEligibility] = useState<AssistAppEligibility | null>(null);
  const [status, setStatus] = useState<AssistStatus | null>(null);
  const [receiptList, setReceiptList] = useState<AssistReceiptList | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [extensionPendingLocal, setExtensionPendingLocal] = useState(false);
  const [consentModalOpen, setConsentModalOpen] = useState(false);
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

  // Inspect ancestor styles once mounted to refuse redressed containers.
  useLayoutEffect(() => {
    if (!rootRef.current) return;
    if (hasRedressingAncestor(rootRef.current)) {
      setContainerBlocked(true);
    }
  }, [eligibility, status]);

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

  const handleOpenConsentModal = useCallback((e: ReactMouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (busy || !verifyTrustedVisibleClick(e, { rootEl: rootRef.current })) return;
    setError(null);
    setConsentModalOpen(true);
  }, [busy]);

  const handleConfirmShowCode = useCallback(async (e?: ReactMouseEvent<HTMLButtonElement>) => {
    if (!verifyTrustedVisibleClick(e, { isPortaled: true })) return;
    if (!appId || !eligibility || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (!eligibility.approved) {
        const approval = await approveSupportAssistApp(appId);
        if (!approval.ok) {
          setError(approval.error ?? t('assist.host.error.approveFailed'));
          setConsentModalOpen(false);
          return;
        }
        setEligibility((prev) => (prev ? { ...prev, approved: true } : prev));
      }

      const offer = await startSupportAssistOffer(appId, SUPPORT_ASSIST_CONSENT_VERSION);
      if (!offer.ok || !offer.displayCode) {
        setError(offer.error ?? t('assist.host.error.offerFailed'));
        setConsentModalOpen(false);
        return;
      }

      setConsentModalOpen(false);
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

  const handleNewCode = useCallback(async (e: ReactMouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (!verifyTrustedVisibleClick(e, { rootEl: rootRef.current })) return;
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

  const handleCancelOffer = useCallback(async (e: ReactMouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (!verifyTrustedVisibleClick(e, { rootEl: rootRef.current })) return;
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

  const handleEndSession = useCallback(async (e: ReactMouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (!verifyTrustedVisibleClick(e, { rootEl: rootRef.current })) return;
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

  const handleExtend = useCallback(async (e: ReactMouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (!verifyTrustedVisibleClick(e, { rootEl: rootRef.current })) return;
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

  const handleOpenRevokeModal = useCallback((e: ReactMouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (busy || !verifyTrustedVisibleClick(e, { rootEl: rootRef.current })) return;
    setError(null);
    setRevokeOpen(true);
  }, [busy]);

  const handleRevokeConfirm = useCallback(async (e?: ReactMouseEvent<HTMLButtonElement>) => {
    if (!verifyTrustedVisibleClick(e, { isPortaled: true })) return;
    if (!appId || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await revokeSupportAssistApp(appId);
      if (!res.ok) {
        setError(res.error ?? t('assist.host.error.revokeFailed'));
        setRevokeOpen(false);
        return;
      }
      setRevokeOpen(false);
      setConsentModalOpen(false);
      setExtensionPendingLocal(false);
      const wasActive = currentState === 'active_connected' || currentState === 'frozen_for_resumption';
      setEligibility((prev) => (prev ? { ...prev, approved: false } : prev));
      if (wasActive) {
        emitCoarseTransition('ended');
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
      setReceiptList(null);
    } finally {
      setBusy(false);
    }
  }, [appId, busy, currentState, emitCoarseTransition, syncStatus, t]);

  const handleExportReceipt = useCallback(async (
    e: ReactMouseEvent<HTMLButtonElement>,
    receipt: AssistReceiptSummary,
  ) => {
    e.stopPropagation();
    if (!verifyTrustedVisibleClick(e, { rootEl: rootRef.current })) return;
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

  const handleDismissEnded = useCallback((e: ReactMouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (!verifyTrustedVisibleClick(e, { rootEl: rootRef.current })) return;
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

  const consentBullets = [
    brandName
      ? t('assist.host.consent.bullet1WithBrand', { brand: brandName })
      : t('assist.host.consent.bullet1Generic'),
    t('assist.host.consent.bullet2'),
    t('assist.host.consent.bullet3'),
    t('assist.host.consent.bullet4'),
    t('assist.host.consent.bullet5'),
    t('assist.host.consent.bullet6'),
  ];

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
    <div
      ref={rootRef}
      className={styles.root}
      data-testid="support-assist-host"
      onClick={stopHostEvent}
      onPointerDown={stopHostEvent}
      onPointerUp={stopHostEvent}
      onMouseDown={stopHostEvent}
      onMouseUp={stopHostEvent}
      onKeyDown={stopHostEvent}
      onTouchStart={stopHostEvent}
      onTouchEnd={stopHostEvent}
    >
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
                {consentBullets.map((bullet, idx) => <li key={idx}>{bullet}</li>)}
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
                    onClick={handleOpenConsentModal}
                  >
                    {t('assist.host.action.showCode')}
                  </Button>
                </div>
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
                    onClick={(e) => { void handleNewCode(e); }}
                  >
                    {t('assist.host.action.newCode')}
                  </Button>
                  <Button
                    type="button"
                    tone="ghost"
                    disabled={busy}
                    onClick={(e) => { void handleCancelOffer(e); }}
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
                    onClick={(e) => { void handleCancelOffer(e); }}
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
                  {status.completedExports.map((exp) => {
                    const timestamp = formatTimestamp(exp.completedAtUtcMs ?? exp.startedAtUtcMs);
                    const meta = [timestamp, formatByteSize(exp.totalBytes)].filter(Boolean).join(', ');
                    return (
                      <div key={exp.exportId} className={styles.exportRow} data-testid="support-assist-completed-export">
                        <span>{exportKindLabel(exp.kind, t)}</span>
                        <span className={styles.exportMeta}>{meta}</span>
                      </div>
                    );
                  })}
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
                    onClick={(e) => { void handleEndSession(e); }}
                  >
                    {t('assist.host.action.endSession')}
                  </Button>
                  {!extensionPending && status?.canExtend && !status?.extended && (
                    <Button
                      type="button"
                      tone="neutral"
                      disabled={busy}
                      onClick={(e) => { void handleExtend(e); }}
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

          {/* Always reachable whenever the app is approved, including during an offer or active session (M2). */}
          {approved && (
            <div className={styles.footerBar}>
              <HoverTooltip body={t('assist.host.action.turnOffTooltip')}>
                <Button
                  type="button"
                  tone="ghost"
                  size="sm"
                  icon={<ShieldOff size={14} aria-hidden="true" />}
                  disabled={busy}
                  onClick={handleOpenRevokeModal}
                >
                  {t('assist.host.action.turnOff')}
                </Button>
              </HoverTooltip>
            </div>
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
                        onClick={(e) => { void handleExportReceipt(e, r); }}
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

      {/* Host-owned portaled consent modal (rendered on document.body outside app layout). */}
      <ConfirmModal
        open={consentModalOpen}
        size="wide"
        title={heading}
        message={approved ? t('assist.host.code.shareWarning') : t('assist.host.approval.firstUseNotice')}
        bullets={consentBullets}
        note={t('assist.host.consent.version', { version: SUPPORT_ASSIST_CONSENT_VERSION })}
        confirmLabel={t('assist.host.action.showCode')}
        cancelLabel={t('confirm.cancel')}
        destructive={false}
        disableEnter
        confirmDisabled={busy}
        cancelDisabled={busy}
        onConfirm={(e) => { void handleConfirmShowCode(e); }}
        onCancel={() => setConsentModalOpen(false)}
      />

      {/* Host-owned portaled revoke confirmation modal (Cancel left, Enter disabled). */}
      <ConfirmModal
        open={revokeOpen}
        title={t('assist.host.revoke.title')}
        message={t('assist.host.revoke.message')}
        confirmLabel={t('assist.host.revoke.confirm')}
        cancelLabel={t('confirm.cancel')}
        destructive
        disableEnter
        confirmDisabled={busy}
        cancelDisabled={busy}
        onConfirm={(e) => { void handleRevokeConfirm(e); }}
        onCancel={() => setRevokeOpen(false)}
      />
    </div>
  );
}
