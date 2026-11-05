import { Notice } from '../../common/Notice/Notice';
import { UsageBar } from '../../common/UsageBar/UsageBar';
import { useTranslation } from '../../../lib/i18n';
import styles from './WingmanModelNotice.module.scss';

interface WingmanModelNoticeProps {
  /** Fraction in [0, 1] of the download; null when no size is reported yet. */
  progress: number | null;
  /** The local runtime is starting rather than a model downloading. */
  starting?: boolean;
}

/** Shown wherever a chat surface is open while the local model is not ready yet. Never an error. */
export function WingmanModelNotice({ progress, starting = false }: WingmanModelNoticeProps) {
  const { t } = useTranslation();
  return (
    <Notice tone="info" role="status">
      <div className={styles.body}>
        <span>{t(starting ? 'wingman.model.starting' : 'wingman.model.downloadingWait')}</span>
        {!starting && progress !== null && (
          <>
            <UsageBar value={progress} />
            <span className={styles.percent}>{t('wingman.model.downloading', { percent: String(Math.round(progress * 100)) })}</span>
          </>
        )}
      </div>
    </Notice>
  );
}
