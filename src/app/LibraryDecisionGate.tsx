import { useEffect, useState } from 'react';
import { LibraryDecisionDialog } from '../components/common/LibraryDecisionDialog/LibraryDecisionDialog';

// Mounted at the layout root so the question appears wherever the user is the moment an
// account signs in on a PC holding another account's profiles. The service owns the pending
// state, so a restart or a closed dashboard still finds the question open; "Decide later"
// only hides this dialog for the session.
export function LibraryDecisionGate(
  { pendingAccountId, accountLabel, open, onOpenChange, onResolved }: {
    pendingAccountId: string | null;
    accountLabel: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onResolved: () => void;
  },
) {
  const [announced, setAnnounced] = useState<string | null>(null);

  useEffect(() => {
    if (pendingAccountId === null) {
      setAnnounced(null);
      return;
    }
    if (announced !== pendingAccountId) {
      setAnnounced(pendingAccountId);
      onOpenChange(true);
    }
  }, [pendingAccountId, announced, onOpenChange]);

  return (
    <LibraryDecisionDialog
      open={open && pendingAccountId !== null}
      accountId={pendingAccountId ?? ''}
      accountLabel={accountLabel}
      onClose={() => onOpenChange(false)}
      onResolved={() => { onOpenChange(false); onResolved(); }}
    />
  );
}
