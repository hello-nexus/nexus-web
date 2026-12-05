import { useEffect, useState } from 'react';
import { LibraryDecisionDialog } from '../components/common/LibraryDecisionDialog/LibraryDecisionDialog';

// Mounted at the layout root so the question appears on any page; "Decide later" hides it for the session only.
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
