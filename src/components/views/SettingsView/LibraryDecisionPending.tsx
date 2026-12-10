import { useState } from 'react';
import { Cloud } from 'lucide-react';
import { Button } from '../../common/Button/Button';
import { EmptyState } from '../../common/EmptyState/EmptyState';
import { LibraryDecisionDialog } from '../../common/LibraryDecisionDialog/LibraryDecisionDialog';
import { pendingAccountLabel } from '../../common/LibraryDecisionDialog/accountLabel';
import { useCloudAccounts } from '../../../hooks/useCloudAccounts';
import { useTranslation } from '../../../lib/i18n';
import styles from './SettingsView.module.scss';

/** Stands in for every profile list until the signed-in account decides about another account's profiles. */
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
          // Without the account's name there is no question to ask; retry refetches the accounts and profiles.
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
