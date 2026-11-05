import { Notice } from '../../common/Notice/Notice';
import { UsageBar } from '../../common/UsageBar/UsageBar';
import { useTranslation } from '../../../lib/i18n';
import type { ModelNoticeKind } from './wingmanUtils';
import styles from './WingmanModelNotice.module.scss';

const NOTICE_KEYS: Record<ModelNoticeKind, string> = {
  downloading: 'wingman.model.downloadingWait',
  starting: 'wingman.model.starting',
  loading: 'wingman.model.loading',
};

interface WingmanModelNoticeProps {
  /** Fraction in [0, 1] of the download; null when no size is reported yet. */
  progress: number | null;
  kind: ModelNoticeKind;
}

/** Shown wherever a chat surface is open while the local model is not ready yet. Never an error. */
export function WingmanModelNotice({ progress, kind }: WingmanModelNoticeProps) {
  const { t } = useTranslation();
  return (
    <Notice tone="info" role="status">
      <div className={styles.body}>
        <span>{t(NOTICE_KEYS[kind])}</span>
        {kind === 'downloading' && progress !== null && (
          <>
            <UsageBar value={progress} />
            <span className={styles.percent}>{t('wingman.model.downloading', { percent: String(Math.round(progress * 100)) })}</span>
          </>
        )}
      </div>
    </Notice>
  );
}
