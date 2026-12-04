import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { fetchRecoveryRows, recoverFirmware, recoverFirmwareAgain } from '../api/firmwareRecovery';
import { ConfirmModal } from '../components/common/ConfirmModal/ConfirmModal';
import { RecoverDeviceModal } from '../components/common/RecoverDeviceModal/RecoverDeviceModal';
import { useToastSafe } from '../components/common/Toast/Toast';
import { useTranslation } from '../lib/i18n';
import { findRecoveryRow, recoveryRefusalKey, type RecoverAgainOrigin } from '../lib/firmwareRecovery';
import { useFlashStatus, type FlashStatus } from './useFlashStatus';
import type { FirmwareStatusItem, RecoveryCandidate } from './useFirmwareStatus';

const RECOVERY_POLL_MS = 10_000;

/** Polls the lightweight recovery endpoint on mount, then on an interval while enabled; cleared while disabled. */
export function useRecoveryRow(enabled: boolean) {
  const [item, setItem] = useState<FirmwareStatusItem | null>(null);
  const mountedRef = useRef(true);

  const refresh = useCallback(async () => {
    const rows = await fetchRecoveryRows();
    if (!mountedRef.current || !rows) return;
    setItem(findRecoveryRow(rows));
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    if (!enabled) {
      setItem(null);
      return;
    }
    void refresh();
    const id = window.setInterval(() => { void refresh(); }, RECOVERY_POLL_MS);
    return () => {
      window.clearInterval(id);
      mountedRef.current = false;
    };
  }, [enabled, refresh]);

  return { item, refresh };
}

interface PendingRecover {
  item: FirmwareStatusItem;
  deviceType: string;
  version: string;
}

interface PendingChoice {
  item: FirmwareStatusItem;
  candidates: RecoveryCandidate[];
  again: boolean;
}

/**
 * Confirm dialog plus the start call for a recovery flash. `request` opens the dialog.
 * Success is announced with a toast: the recovery row is gone by then (the device left update mode).
 * `recoveryRow` is the page's current recovery row (null once it is gone); omit it where the page does not track one.
 */
export function useRecoverConfirm(
  onStarted: () => void,
  status: FlashStatus | null,
  onFinished?: () => void,
  recoveryRow?: FirmwareStatusItem | null,
) {
  const { t } = useTranslation();
  const { push } = useToastSafe();
  const [pending, setPending] = useState<PendingRecover | null>(null);
  const [choice, setChoice] = useState<PendingChoice | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  // Firmware type of the flash this flow started; gates "restored" so an earlier finished flash never counts.
  const [startedType, setStartedType] = useState<string | null>(null);
  const [recoverAgainOrigin, setRecoverAgainOrigin] = useState<RecoverAgainOrigin | null>(null);
  // Set once the started flash has been seen active, so a stale "done" from an earlier flash never toasts.
  const startedRef = useRef<{ deviceType: string; name: string; sawActive: boolean } | null>(null);

  useEffect(() => {
    const started = startedRef.current;
    if (!started || !status || status.deviceType !== started.deviceType) return;
    if (status.active) {
      started.sawActive = true;
      return;
    }
    if (!started.sawActive || (status.phase !== 'done' && status.phase !== 'failed')) return;
    startedRef.current = null;
    // A success keeps startedType while the recovery row is still shown so its "restored" line stays until the row drops.
    setRecoverAgainOrigin(null);
    if (status.phase === 'failed' || !recoveryRow) setStartedType(null);
    onFinished?.();
    if (status.phase === 'done' && status.success) push({ title: t('devices.firmware.recovery.restored', { name: started.name }) });
  }, [status, push, t, onFinished, recoveryRow]);

  // The recovery row going away ends the run's "restored" state, so a row that strands later starts clean.
  useEffect(() => {
    if (recoveryRow === null) setStartedType(null);
  }, [recoveryRow]);

  const request = useCallback((item: FirmwareStatusItem, pick?: { firmwareType: string; version: string }) => {
    setError('');
    setPending({
      item,
      deviceType: pick?.firmwareType ?? item.firmwareType,
      version: pick?.version ?? item.availableVersion,
    });
  }, []);

  // Starts a recovery flash; on a refusal the message stays in the open dialog.
  const start = useCallback(async (
    call: typeof recoverFirmware,
    deviceType: string,
    version: string,
    name: string,
    origin: RecoverAgainOrigin | null,
  ): Promise<boolean> => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    let res: Awaited<ReturnType<typeof recoverFirmware>> | null = null;
    try {
      res = await call(deviceType, version);
    } catch {
      res = null;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
    if (res?.started) {
      startedRef.current = { deviceType, name, sawActive: false };
      setStartedType(deviceType);
      setRecoverAgainOrigin(origin);
      onStarted();
      return true;
    }
    setError(t(recoveryRefusalKey(res?.reason)));
    return false;
  }, [onStarted, t]);

  const confirm = useCallback(async () => {
    if (!pending) return;
    if (await start(recoverFirmware, pending.deviceType, pending.version, pending.item.name, null)) setPending(null);
  }, [pending, start]);

  const requestChoose = useCallback((item: FirmwareStatusItem, again = false) => {
    const candidates = (again ? item.recoverAgain : item.recoveryCandidates) ?? [];
    if (candidates.length === 0) return;
    setError('');
    setChoice({ item, candidates, again });
  }, []);

  const confirmChoice = useCallback(async (candidate: RecoveryCandidate) => {
    if (!choice) return;
    const call = choice.again ? recoverFirmwareAgain : recoverFirmware;
    if (await start(
      call, candidate.firmwareType, candidate.version, candidate.name,
      choice.again ? { rowKey: choice.item.deviceType, deviceType: candidate.firmwareType } : null,
    )) setChoice(null);
  }, [choice, start]);

  // A post in flight cannot be abandoned: it would go on after the dialog closed.
  const cancel = useCallback(() => {
    if (busyRef.current) return;
    setPending(null);
    setChoice(null);
  }, []);

  const clearRecoverAgainOrigin = useCallback(() => setRecoverAgainOrigin(null), []);

  // Only one of the two dialogs is ever open, so the page mounts a single node.
  const modal: ReactNode = choice ? (
    <RecoverDeviceModal
      candidates={choice.candidates}
      busy={busy}
      error={error}
      onConfirm={c => { void confirmChoice(c); }}
      onCancel={cancel}
    />
  ) : (
    <ConfirmModal
      open={pending != null}
      title={t('devices.firmware.recovery.confirmTitle', { name: pending?.item.name ?? '' })}
      message={t('devices.firmware.recovery.confirmMessage', { name: pending?.item.name ?? '', version: pending?.version ?? '' })}
      note={error || undefined}
      // eslint-disable-next-line i18next/no-literal-string -- enum tone value, not user-facing text
      noteTone={error ? 'critical' : 'info'}
      confirmLabel={t('devices.firmware.recovery.action')}
      destructive={false}
      confirmDisabled={busy}
      cancelDisabled={busy}
      onConfirm={() => { void confirm(); }}
      onCancel={cancel}
    />
  );

  return { request, requestChoose, modal, startedType, recoverAgainOrigin, clearRecoverAgainOrigin };
}

/** Everything a page needs to show the recovery banner and act on it. */
export function useFirmwareRecoveryFlow(enabled: boolean) {
  const { item, refresh } = useRecoveryRow(enabled);
  // Keeps the flash poll alive after the row drops mid-flash, so the finish (and its toast) is still seen.
  const [armed, setArmed] = useState(false);
  const { status, refresh: refreshFlash } = useFlashStatus(enabled && (item != null || armed));
  const onStarted = useCallback(() => {
    setArmed(true);
    void refreshFlash();
  }, [refreshFlash]);
  const onFinished = useCallback(() => setArmed(false), []);
  const { request, requestChoose, modal, startedType } = useRecoverConfirm(onStarted, status, onFinished, item);

  const phase = status?.phase;
  const active = !!status?.active;
  useEffect(() => {
    if (!active && (phase === 'done' || phase === 'failed')) void refresh();
  }, [active, phase, refresh]);

  // A run whose active window the poll missed never reports finished; stop once nothing is left to watch.
  useEffect(() => {
    if (armed && item == null && !active) setArmed(false);
  }, [armed, item, active]);

  return { item, status, startedType, request, requestChoose, modal };
}
