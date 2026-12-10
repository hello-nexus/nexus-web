import { Cloud } from 'lucide-react';
import { EmptyState } from '../../common/EmptyState/EmptyState';
import { useTranslation } from '../../../lib/i18n';
import styles from './SettingsView.module.scss';

/** Stands in for the profile list while the service restores the previous account's profiles; the list returns by itself. */
export function LibraryRestorePending() {
  const { t } = useTranslation();
  return (
    <div className={styles.tabPanel} role="status">
      <EmptyState
        hero
        icon={<Cloud />}
        title={t('profile.library.restoring.title')}
        hint={t('profile.library.restoring.hint')}
      />
    </div>
  );
}
