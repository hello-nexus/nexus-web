import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardList, ClipboardX } from 'lucide-react';
import {
  clearClipboardHistory,
  copyClipboardItem,
  removeClipboardItem,
  setClipboardHistoryPaused,
  type ClipboardHistoryPayload,
} from '../../../api/clipboardHistory';
import { HoverTooltip } from '../../../components/common/HoverTooltip/HoverTooltip';
import { InlineError } from '../../../components/common/InlineError/InlineError';
import { Toggle } from '../../../components/common/Toggle/Toggle';
import { useTranslation } from '../../../lib/i18n';
import { usePanelPreview } from '../common/PanelPreviewContext';
import type { WidgetProps } from '../types';
import { copyErrorKey, visibleItems } from './clipboardData';
import { CLIPBOARD_PREVIEW_THUMBNAIL, clipboardPreview } from './clipboardPreviewData';
import { ClipboardRow, type ClipboardRowStatus } from './ClipboardRow';
import { useClipboardHistory } from './useClipboardHistory';
import styles from './ClipboardWidget.module.scss';

const STATUS_RESET_MS = 2000;
const CLOCK_TICK_MS = 30_000;

/** The PC's clipboard history; one tap on a row copies it back, and the service moves it to the top. */
export function ClipboardWidget({ widget }: WidgetProps) {
  const { t } = useTranslation();
  const preview = usePanelPreview();
  const live = useClipboardHistory(!preview);
  const [statuses, setStatuses] = useState<Record<string, ClipboardRowStatus>>({});
  const [failureKeys, setFailureKeys] = useState<Record<string, string>>({});
  const [actionFailed, setActionFailed] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const previewPayload = useMemo(() => (preview ? clipboardPreview(nowMs) : null), [preview, nowMs]);
  const payload = preview ? previewPayload : live.payload;
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    if (preview) return;
    const id = setInterval(() => setNowMs(Date.now()), CLOCK_TICK_MS);
    const pending = timers.current;
    return () => {
      clearInterval(id);
      pending.forEach(clearTimeout);
      pending.clear();
    };
  }, [preview]);

  const setStatus = useCallback((id: string, status: ClipboardRowStatus) => {
    clearTimeout(timers.current.get(id));
    setStatuses(prev => ({ ...prev, [id]: status }));
    timers.current.set(id, setTimeout(() => {
      setStatuses(prev => ({ ...prev, [id]: 'idle' }));
    }, STATUS_RESET_MS));
  }, []);

  const { apply } = live;

  const handleCopy = useCallback(async (id: string) => {
    if (preview) return;
    setActionFailed(false);
    const res = await copyClipboardItem(id);
    if (res.ok) apply(res.payload);
    else setFailureKeys(prev => ({ ...prev, [id]: copyErrorKey(res.code) }));
    setStatus(id, res.ok ? 'copied' : 'failed');
  }, [preview, apply, setStatus]);

  const runAction = useCallback(async (action: () => Promise<ClipboardHistoryPayload | null>) => {
    if (preview) return;
    const res = await action();
    setActionFailed(!res);
    apply(res);
  }, [preview, apply]);

  const handleRemove = useCallback((id: string) => {
    void runAction(() => removeClipboardItem(id));
  }, [runAction]);

  const items = useMemo(() => visibleItems(payload?.items ?? []), [payload]);

  if (payload && !payload.supported) {
    return (
      <div className={styles.container} data-size={widget.size}>
        <div className={styles.empty}>
          <ClipboardX className={styles.emptyIcon} aria-hidden />
          <span>{t('panel.widget.clipboard.notSupported')}</span>
        </div>
      </div>
    );
  }

  if (!payload) {
    return (
      <div className={styles.container} data-size={widget.size}>
        {live.loadFailed && (
          <div className={styles.empty}>
            <ClipboardX className={styles.emptyIcon} aria-hidden />
            <span>{t('panel.widget.clipboard.loadFailed')}</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={styles.container} data-size={widget.size}>
      <div className={styles.controls}>
        <HoverTooltip body={t('panel.widget.clipboard.recordHint')} side="bottom">
          <span className={styles.record}>
            <Toggle
              size="sm"
              checked={!payload.paused}
              ariaLabel={t('panel.widget.clipboard.record')}
              onChange={next => void runAction(() => setClipboardHistoryPaused(!next))}
            />
            <span className={styles.recordLabel}>{t('panel.widget.clipboard.record')}</span>
          </span>
        </HoverTooltip>
        <span className={styles.status}>
          {actionFailed && <InlineError>{t('panel.widget.clipboard.actionFailed')}</InlineError>}
        </span>
        <button
          type="button"
          className={`panel-chip ${styles.clear}`}
          disabled={items.length === 0}
          onClick={() => void runAction(clearClipboardHistory)}
        >
          {t('panel.widget.clipboard.clear')}
        </button>
      </div>
      {items.length === 0 ? (
        <div className={styles.empty}>
          <ClipboardList className={styles.emptyIcon} aria-hidden />
          <span>{t('panel.widget.clipboard.empty')}</span>
        </div>
      ) : (
        <ul className={styles.list}>
          {items.map(item => (
            <ClipboardRow
              key={item.id}
              item={item}
              nowMs={nowMs}
              status={statuses[item.id] ?? 'idle'}
              failureKey={failureKeys[item.id]}
              onCopy={id => void handleCopy(id)}
              onRemove={handleRemove}
              loadThumbnail={!preview}
              thumbnailSrc={preview && item.kind === 'image' ? CLIPBOARD_PREVIEW_THUMBNAIL : undefined}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

export default ClipboardWidget;
