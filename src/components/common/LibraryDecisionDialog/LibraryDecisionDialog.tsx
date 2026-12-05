import { useState } from 'react';
import { ConfirmModal } from '../ConfirmModal/ConfirmModal';
import { resolveLibraryDecision } from '../../../api/cloud';
import { useTranslation } from '../../../lib/i18n';

const ERROR_TONE = 'critical' as const;
const INFO_TONE = 'info' as const;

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
  const [failed, setFailed] = useState(false);

  const answer = async (keep: boolean) => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    const result = await resolveLibraryDecision(keep, accountId);
    setBusy(false);
    if (result.ok) onResolved();
    else setFailed(true);
  };

  return (
    // Never shown before the account's name is known: the question reads "in {account}".
    <ConfirmModal
      open={open && accountLabel !== ''}
      title={t('profile.library.decision.title')}
      message={t('profile.library.decision.message', { account: accountLabel })}
      note={failed ? t('profile.library.decision.error') : t('profile.library.decision.note')}
      noteTone={failed ? ERROR_TONE : INFO_TONE}
      size="wide"
      destructive={false}
      cancelLabel={t('profile.library.decision.later')}
      confirmLabel={t('profile.library.decision.replace')}
      confirmDisabled={busy}
      cancelDisabled={busy}
      primaryAction={{ label: t('profile.library.decision.keep'), onSelect: () => { void answer(true); }, disabled: busy }}
      disableEnter
      onConfirm={() => { void answer(false); }}
      onCancel={onClose}
    />
  );
}
