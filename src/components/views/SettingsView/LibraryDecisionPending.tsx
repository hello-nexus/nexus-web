import { useState } from 'react';
import { Cloud } from 'lucide-react';
import { Button } from '../../common/Button/Button';
import { EmptyState } from '../../common/EmptyState/EmptyState';
import { LibraryDecisionDialog } from '../../common/LibraryDecisionDialog/LibraryDecisionDialog';
import { pendingAccountLabel } from '../../common/LibraryDecisionDialog/accountLabel';
import { useCloudAccounts } from '../../../hooks/useCloudAccounts';
import { useTranslation } from '../../../lib/i18n';
import styles from './SettingsView.module.scss';

/**
 * Stands in for every profile list while another account's profiles are on this PC and the
 * signed-in account has not decided about them: nothing is listed, created or backed up until it does.
 */
export function LibraryDecisionPending(
  { accountId, onResolved, onRetry }: { accountId: string; onResolved: () => void; onRetry: () => void },
) {
  const { t } = useTranslation();
  const accounts = useCloudAccounts(true);
  const [open, setOpen] = useState(false);
  const accountLabel = pendingAccountLabel(accounts.activeAccount, accountId);
  return (
    <div className={styles.tabPanel}>
      <EmptyState
        hero
        icon={<Cloud />}
        title={t('profile.library.decision.pending.title')}
        hint={t('profile.library.decision.pending.hint')}
        action={accountLabel === '' ? (
          // The account's name is not known, so there is nothing to ask about yet. Before the first
          // load finishes there is nothing to retry either; after it, retry refetches the accounts
          // and the profile list, which together name the pending account.
          accounts.loaded ? (
            <Button type="button" tone="accent" onClick={() => { void accounts.refresh(); onRetry(); }}>
              {t('profile.library.decision.pending.retry')}
            </Button>
          ) : null
        ) : (
          <Button type="button" tone="accent" onClick={() => setOpen(true)}>
            {t('profile.library.decision.pending.action')}
          </Button>
        )}
      />
      <LibraryDecisionDialog
        open={open}
        accountId={accountId}
        accountLabel={accountLabel}
        onClose={() => setOpen(false)}
        onResolved={() => { setOpen(false); onResolved(); }}
      />
    </div>
  );
}
