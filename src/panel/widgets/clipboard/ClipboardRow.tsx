import { memo } from 'react';
import { FileText, Files, Image as ImageIcon, X } from 'lucide-react';
import type { ClipboardHistoryItem } from '../../../api/clipboardHistory';
import { HoverTooltip } from '../../../components/common/HoverTooltip/HoverTooltip';
import { relativeTimeLabel } from '../../../components/views/DiagnosticsView/diagnosticsHelpers';
import { useTranslation } from '../../../lib/i18n';
import { pluralKey } from '../../../lib/pluralKey';
import { clipboardDetail, summarizeFiles, unavailableReason, type ClipboardDetail } from './clipboardData';
import { useClipboardThumbnail } from './useClipboardThumbnail';
import styles from './ClipboardRow.module.scss';

export type ClipboardRowStatus = 'idle' | 'copied' | 'failed';

interface ClipboardRowProps {
  item: ClipboardHistoryItem;
  nowMs: number;
  status: ClipboardRowStatus;
  /** Translation key shown while status is failed; defaults to the generic copy failure. */
  failureKey?: string;
  onCopy: (id: string) => void;
  onRemove: (id: string) => void;
  /** Narrow tiles, see isCompactSize: no remove button or time, and the copy state replaces the preview while it shows. */
  compact?: boolean;
  /** Fetch the thumbnail from the service; false in previews and stories. */
  loadThumbnail: boolean;
  /** Replaces the fetched thumbnail (preview fixtures, stories). */
  thumbnailSrc?: string;
}

const KIND_ICON = { text: FileText, image: ImageIcon, files: Files } as const;

const REASON_KEY = {
  files: 'panel.widget.clipboard.unavailable.files',
  imageTooLarge: 'panel.widget.clipboard.unavailable.imageTooLarge',
  generic: 'panel.widget.clipboard.unavailable.generic',
} as const;

const COUNT_KEY = {
  chars: 'panel.widget.clipboard.detail.chars',
  lines: 'panel.widget.clipboard.detail.lines',
  files: 'panel.widget.clipboard.detail.files',
  images: 'panel.widget.clipboard.detail.images',
} as const;

function detailLabel(detail: ClipboardDetail, { t, language }: Pick<ReturnType<typeof useTranslation>, 't' | 'language'>): string {
  switch (detail.kind) {
    case 'dimensions':
      return t('panel.widget.clipboard.imageDimensions', { width: String(detail.width), height: String(detail.height) });
    case 'domain':
      return detail.host;
    default:
      return t(pluralKey(COUNT_KEY[detail.kind], language, detail.count), { count: String(detail.count) });
  }
}

export const ClipboardRow = memo(function ClipboardRow({
  item, nowMs, status, failureKey, compact = false, onCopy, onRemove, loadThumbnail, thumbnailSrc,
}: ClipboardRowProps) {
  const { t, language } = useTranslation();
  const reason = unavailableReason(item);
  const fetched = useClipboardThumbnail(item.id, loadThumbnail && item.kind === 'image');
  const thumb = thumbnailSrc ?? fetched;
  const Icon = KIND_ICON[item.kind];

  let preview: string;
  if (item.kind === 'text') {
    preview = item.text ?? '';
  } else if (item.kind === 'image') {
    preview = t('panel.widget.clipboard.image');
  } else {
    const { name, more } = summarizeFiles(item);
    preview = more > 0 ? t('panel.widget.clipboard.filesMore', { name, count: String(more) }) : name;
  }

  const detailData = clipboardDetail(item);
  const detail = detailData && detailLabel(detailData, { t, language });

  const removeLabel = t('panel.widget.clipboard.remove');

  return (
    <li className={styles.row} data-assist-mask="" data-unavailable={reason ? 'true' : undefined}
      data-compact={compact ? 'true' : 'false'}
      data-status={status}>
      <button
        type="button"
        className={styles.main}
        aria-disabled={reason ? true : undefined}
        onClick={() => { if (!reason) onCopy(item.id); }}
      >
        {thumb ? (
          <img className={styles.thumb} src={thumb} alt="" draggable={false} />
        ) : (
          <span className={styles.icon} aria-hidden><Icon size="1.35em" /></span>
        )}
        <span className={styles.body}>
          <span className={styles.preview}>{preview}</span>
          {(reason || detail) && (
            <span className={styles.sub}>
              {reason && <span className={styles.reason}>{t(REASON_KEY[reason])}</span>}
              {detail && <span className={styles.detail}>{detail}</span>}
            </span>
          )}
        </span>
        <span className={styles.meta} aria-live="polite">
          <span className={styles.metaTime} data-active={status === 'idle' ? 'true' : undefined}>
            {relativeTimeLabel(item.copiedAt, nowMs, t)}
          </span>
          <span className={styles.metaCopied} data-active={status === 'copied' ? 'true' : undefined}>
            {t('panel.widget.clipboard.copied')}
          </span>
          <span className={styles.metaFailed} data-active={status === 'failed' ? 'true' : undefined}>
            {t(failureKey ?? 'panel.widget.clipboard.copyFailed')}
          </span>
        </span>
      </button>
      {!compact && (
      <HoverTooltip body={removeLabel} side="left">
        <button
          type="button"
          className={styles.remove}
          aria-label={removeLabel}
          onClick={() => onRemove(item.id)}
        >
          <X size={14} aria-hidden />
        </button>
      </HoverTooltip>
      )}
    </li>
  );
});
