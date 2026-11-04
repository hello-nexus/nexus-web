import { useCallback, useEffect, useState } from 'react';
import { fetchWingmanStatus, postWingmanConfig, type WingmanConfigPatch, type WingmanStatus } from '../api/wingman';
import { useToastSafe } from '../components/common/Toast/Toast';
import { useTranslation } from '../lib/i18n';

/** Wingman status, fetched on each enabled edge; `setConfig` posts a patch and takes the status the service returns. */
export function useWingmanStatus(enabled: boolean) {
  const { t } = useTranslation();
  const { push } = useToastSafe();
  const [status, setStatus] = useState<WingmanStatus | null>(null);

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

  const setConfig = useCallback(async (patch: WingmanConfigPatch) => {
    const next = await postWingmanConfig(patch).catch(() => null);
    if (next) setStatus(next);
    else push({ title: t('wingman.picker.error') });
  }, [push, t]);

  return { status, refresh, setConfig };
}
