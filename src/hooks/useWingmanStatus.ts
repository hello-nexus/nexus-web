import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchWingmanStatus, postWingmanConfig, type WingmanConfigPatch, type WingmanStatus } from '../api/wingman';
import { useToastSafe } from '../components/common/Toast/Toast';
import { useTranslation } from '../lib/i18n';

export const PENDING_POLL_MS = 1500;

/**
 * Wingman status, fetched on each enabled edge; `setConfig` posts a patch and takes the status the service returns.
 * While `enabled` and the service reports a pending ask it polls lightly, and calls `onPendingCleared` when the ask finishes.
 */
export function useWingmanStatus(enabled: boolean, onPendingCleared?: () => void) {
  const { t } = useTranslation();
  const { push } = useToastSafe();
  const [status, setStatus] = useState<WingmanStatus | null>(null);
  const hadPending = useRef(false);
  const clearedRef = useRef(onPendingCleared);
  useEffect(() => { clearedRef.current = onPendingCleared; });

  const refresh = useCallback(async () => {
    const next = await fetchWingmanStatus().catch(() => null);
    if (next) setStatus(next);
    return next;
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    fetchWingmanStatus().then((next) => {
      if (!cancelled && next) setStatus(next);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [enabled]);

  const pending = status?.pending ?? null;
  useEffect(() => {
    if (pending) {
      hadPending.current = true;
    } else if (hadPending.current) {
      hadPending.current = false;
      clearedRef.current?.();
    }
  }, [pending]);

  const isPending = pending !== null;
  useEffect(() => {
    if (!enabled || !isPending) return;
    const id = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') void refresh();
    }, PENDING_POLL_MS);
    return () => window.clearInterval(id);
  }, [enabled, isPending, refresh]);

  const setConfig = useCallback(async (patch: WingmanConfigPatch) => {
    const next = await postWingmanConfig(patch).catch(() => null);
    if (next) setStatus(next);
    else push({ title: t('wingman.picker.error') });
  }, [push, t]);

  return { status, pending, refresh, setConfig };
}
