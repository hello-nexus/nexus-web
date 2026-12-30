import { useEffect, useState } from 'react';
import { fetchPanelStatus, type PanelStatus } from '../../../api/panel';
import { useTranslation } from '../../../lib/i18n';
import { Notice, NoticeHeadline, NoticeSecondary } from '../../common/Notice/Notice';

// The service re-probes for a browser at this pace.
const STATUS_POLL_MS = 30_000;

/** Warns that streamed panels stay dark for lack of a usable browser; renders nothing otherwise. */
export function PanelRendererNotice({ className }: { className?: string }) {
  const { t } = useTranslation();
  const [reason, setReason] = useState<PanelStatus['rendererUnavailable']>();

  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      try {
        const status = await fetchPanelStatus();
        if (alive && status) setReason(status.rendererUnavailable);
      } catch {
        // A failed read keeps the last answer.
      }
    };
    const onFocus = () => { void refresh(); };
    onFocus();
    window.addEventListener('focus', onFocus);
    const id = window.setInterval(onFocus, STATUS_POLL_MS);
    return () => {
      alive = false;
      window.removeEventListener('focus', onFocus);
      window.clearInterval(id);
    };
  }, []);

  if (!reason) return null;
  return (
    <div className={className} data-settings-aside="true">
      <Notice tone="warning" role="status">
        <NoticeHeadline>{t('devices.panels.rendererUnavailable.title')}</NoticeHeadline>
        <NoticeSecondary>
          {t(reason === 'flatpak' ? 'devices.panels.rendererUnavailable.flatpak' : 'devices.panels.rendererUnavailable.noBrowser')}
        </NoticeSecondary>
      </Notice>
    </div>
  );
}
