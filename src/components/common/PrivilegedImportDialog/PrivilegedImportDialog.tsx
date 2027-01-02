import { useTranslation } from '../../../lib/i18n';
import type { PrivilegedMode } from '../../../api/presetTransfer';
import { ConfirmModal } from '../ConfirmModal/ConfirmModal';

const P = 'presets.transfer.privileged.';
const KNOWN_KINDS = new Set(['hotkey', 'hotkeySwitch', 'text', 'openFile', 'openFolder', 'playAudio', 'deviceSetting', 'unlistedApp']);

interface PrivilegedImportDialogProps {
  /** The action kinds the file holds; null keeps the dialog closed. */
  kinds: string[] | null;
  /** Null imports nothing. */
  onAnswer: (mode: PrivilegedMode | null) => void;
}

/** Asks whether an imported file's machine-specific actions come along. */
export function PrivilegedImportDialog({ kinds, onAnswer }: PrivilegedImportDialogProps) {
  const { t } = useTranslation();
  const bullets = [...new Set((kinds ?? []).map(k => t(`${P}kind.${KNOWN_KINDS.has(k) ? k : 'other'}`)))];
  return (
    <ConfirmModal
      open={kinds !== null}
      size="wide"
      title={t(`${P}title`)}
      message={t(`${P}message`)}
      bullets={bullets}
      // eslint-disable-next-line i18next/no-literal-string -- bullet tone enum value
      bulletTone="warning"
      destructive={false}
      disableEnter
      noRep
      confirmLabel={t(`${P}withThem`)}
      onConfirm={() => onAnswer('keep')}
      primaryAction={{ label: t(`${P}withoutThem`), onSelect: () => onAnswer('drop') }}
      onCancel={() => onAnswer(null)}
    />
  );
}
