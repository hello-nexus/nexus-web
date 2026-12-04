import { useState } from 'react';
import { Cloud } from 'lucide-react';
import { Button } from '../../common/Button/Button';
import { EmptyState } from '../../common/EmptyState/EmptyState';
import { LibraryDecisionDialog } from '../../common/LibraryDecisionDialog/LibraryDecisionDialog';
import { useCloudAccounts } from '../../../hooks/useCloudAccounts';
import { useTranslation } from '../../../lib/i18n';
import styles from './SettingsView.module.scss';

/**
 * Stands in for every profile list while another account's profiles are on this PC and the
 * signed-in account has not decided about them: nothing is listed, created or backed up until it does.
 */
export function LibraryDecisionPending({ accountId, onResolved }: { accountId: string; onResolved: () => void }) {
  const { t } = useTranslation();
  const accounts = useCloudAccounts(true);
  const [open, setOpen] = useState(false);
  return (
    <div className={styles.tabPanel}>
      <EmptyState
        hero
        icon={<Cloud />}
        title={t('profile.library.decision.pending.title')}
        hint={t('profile.library.decision.pending.hint')}
        action={(
          <Button type="button" tone="accent" onClick={() => setOpen(true)}>
            {t('profile.library.decision.pending.action')}
          </Button>
        )}
      />
      <LibraryDecisionDialog
        open={open}
        accountId={accountId}
        accountLabel={accounts.activeAccount?.username || accounts.activeAccount?.email || ''}
        onClose={() => setOpen(false)}
        onResolved={() => { setOpen(false); onResolved(); }}
      />
    </div>
  );
}
