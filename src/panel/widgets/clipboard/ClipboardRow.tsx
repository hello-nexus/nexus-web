import { memo } from 'react';
import { FileText, Files, Image as ImageIcon, Images, Link, X } from 'lucide-react';
import type { ClipboardHistoryItem } from '../../../api/clipboardHistory';
import { HoverTooltip } from '../../../components/common/HoverTooltip/HoverTooltip';
import { relativeTimeLabel } from '../../../components/views/DiagnosticsView/diagnosticsHelpers';
import { useTranslation } from '../../../lib/i18n';
import { pluralKey } from '../../../lib/pluralKey';
import { clipboardEntryType, summarizeFiles, unavailableReason } from './clipboardData';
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

const TYPE_ICON = { text: FileText, link: Link, image: ImageIcon, images: Images, files: Files } as const;

const TYPE_KEY = {
  text: 'panel.widget.clipboard.type.text',
  link: 'panel.widget.clipboard.type.link',
  image: 'panel.widget.clipboard.type.image',
  images: 'panel.widget.clipboard.type.images',
  files: 'panel.widget.clipboard.type.files',
} as const;

const REASON_KEY = {
  files: 'panel.widget.clipboard.unavailable.files',
  imageTooLarge: 'panel.widget.clipboard.unavailable.imageTooLarge',
  generic: 'panel.widget.clipboard.unavailable.generic',
} as const;

export const ClipboardRow = memo(function ClipboardRow({
  item, nowMs, status, failureKey, compact = false, onCopy, onRemove, loadThumbnail, thumbnailSrc,
}: ClipboardRowProps) {
  const { t, language } = useTranslation();
  const reason = unavailableReason(item);
  const fetched = useClipboardThumbnail(item.id, loadThumbnail && item.kind === 'image');
  const thumb = thumbnailSrc ?? fetched;
  const entry = clipboardEntryType(item);
  const TypeIcon = TYPE_ICON[entry.type];
  const typeLabel = 'count' in entry
    ? t(pluralKey(TYPE_KEY[entry.type], language, entry.count), { count: String(entry.count) })
    : t(TYPE_KEY[entry.type]);

  let preview: string;
  if (item.kind === 'text') {
    preview = item.text ?? '';
  } else if (item.kind === 'image') {
    preview = t('panel.widget.clipboard.imageDimensions', {
      width: String(item.image?.width ?? 0),
      height: String(item.image?.height ?? 0),
    });
  } else {
    const { name, more } = summarizeFiles(item);
    preview = more > 0 ? t('panel.widget.clipboard.filesMore', { name, count: String(more) }) : name;
  }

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
        {thumb && <img className={styles.thumb} src={thumb} alt="" draggable={false} />}
        <span className={styles.body}>
          <span className={styles.preview}>{preview}</span>
          <span className={styles.type}>
            <TypeIcon className={styles.typeIcon} aria-hidden />
            <span className={styles.typeLabel}>{typeLabel}</span>
            {reason && <span className={styles.reason}>{t(REASON_KEY[reason])}</span>}
          </span>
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
