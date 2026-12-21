import { useTranslation } from '../../../lib/i18n';
import styles from './ConflictServiceHint.module.scss';

interface ConflictServiceHintProps {
  appName: string;
}

export function ConflictServiceHint({ appName }: ConflictServiceHintProps) {
  const { t } = useTranslation();
  return (
    <p className={styles.serviceHint}>
      {t('conflicts.modal.backgroundServiceHint', { app: appName })}
    </p>
  );
}
