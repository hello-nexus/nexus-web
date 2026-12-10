import { useState } from 'react';
import { ConfirmModal } from '../ConfirmModal/ConfirmModal';
import { resolveLibraryDecision } from '../../../api/cloud';
import { useTranslation } from '../../../lib/i18n';

const ERROR_TONE = 'critical' as const;
const INFO_TONE = 'info' as const;

/** Service failure codes that have their own copy; anything else reads as the cloud being unreachable. */
const FAILURE_COPY: Record<string, string> = {
  state_changed: 'profile.library.decision.error.stateChanged',
  library_replaced: 'profile.library.decision.error.replaced',
  account_mismatch: 'profile.library.decision.error.mismatch',
  not_found: 'profile.library.decision.error.answered',
  library_decision_pending: 'profile.library.decision.error.pending',
  library_restore_pending: 'profile.library.restorePending',
};

interface LibraryDecisionDialogProps {
  open: boolean;
  /** The account the question is for; the service refuses an answer given for any other. */
  accountId: string;
  /** The signed-in account as the UI names it elsewhere. */
  accountLabel: string;
  /** Closing without answering leaves the question open; nothing is shown or uploaded meanwhile. */
  onClose: () => void;
  onResolved: () => void;
}

/** Asked once when an account signs in on a PC whose profiles belong to another account. */
export function LibraryDecisionDialog({ open, accountId, accountLabel, onClose, onResolved }: LibraryDecisionDialogProps) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ accountId: string; msg: string } | null>(null);

  const answer = async (keep: boolean) => {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    const result = await resolveLibraryDecision(keep, accountId);
    setBusy(false);
    if (result.ok) onResolved();
    else setFailure({ accountId, msg: result.msg ?? '' });
  };

  // A note belongs to the question it answered; once the question is for another account it is gone.
  const failedMsg = failure !== null && failure.accountId === accountId ? failure.msg : null;
  const failedNote = t(FAILURE_COPY[failedMsg ?? ''] ?? 'profile.library.decision.error');

  return (
    // Never shown before the account's name is known: the question reads "in {account}".
    <ConfirmModal
      open={open && accountLabel !== ''}
      title={t('profile.library.decision.title')}
      message={t('profile.library.decision.message', { account: accountLabel })}
      note={failedMsg !== null ? failedNote : t('profile.library.decision.note')}
      noteTone={failedMsg !== null ? ERROR_TONE : INFO_TONE}
      size="wide"
      destructive={false}
      cancelLabel={t('profile.library.decision.later')}
      confirmLabel={t('profile.library.decision.replace')}
      confirmDisabled={busy}
      cancelDisabled={busy}
      primaryAction={{ label: t('profile.library.decision.keep'), onSelect: () => { void answer(true); }, disabled: busy }}
      disableEnter
      onConfirm={() => { void answer(false); }}
      onCancel={() => { setFailure(null); onClose(); }}
    />
  );
}
