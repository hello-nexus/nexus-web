import { useState } from 'react';
import type { RecoveryCandidate } from '../../../hooks/useFirmwareStatus';
import { useTranslation } from '../../../lib/i18n';
import { Checkbox } from '../Checkbox/Checkbox';
import { ConfirmModal } from '../ConfirmModal/ConfirmModal';
import { Notice, NoticeHeadline } from '../Notice/Notice';
import { Select } from '../Select/Select';
import styles from './RecoverDeviceModal.module.scss';

export interface RecoverDeviceModalProps {
  /** The devices that share the update ID; the first is preselected. */
  candidates: RecoveryCandidate[];
  busy?: boolean;
  /** A refusal or failure from the service, shown above the form. */
  error?: string;
  onConfirm: (candidate: RecoveryCandidate) => void;
  onCancel: () => void;
}

/** Choose-the-device dialog for a HYTE device in update mode that the service cannot identify. Mount it only while open. */
export function RecoverDeviceModal({ candidates, busy = false, error, onConfirm, onCancel }: RecoverDeviceModalProps) {
  const { t } = useTranslation();
  const [index, setIndex] = useState(0);
  const [checked, setChecked] = useState(false);
  const chosen = candidates[index] ?? candidates[0];

  return (
    <ConfirmModal
      open
      size="wide"
      title={t('devices.firmware.recovery.choose.title')}
      message=""
      note={error || undefined}
      // eslint-disable-next-line i18next/no-literal-string -- enum tone value, not user-facing text
      noteTone="critical"
      confirmLabel={t('devices.firmware.recovery.action')}
      destructive={false}
      confirmDisabled={busy || !checked || !chosen}
      cancelDisabled={busy}
      onConfirm={() => { if (chosen) onConfirm(chosen); }}
      onCancel={() => { if (!busy) onCancel(); }}
    >
      <div className={styles.form}>
        <Notice tone="warning" role="status">
          <NoticeHeadline>{t('devices.firmware.recovery.choose.warnTitle')}</NoticeHeadline>
          <span>{t('devices.firmware.recovery.choose.warnBody')}</span>
        </Notice>
        <div className={styles.field}>
          <span className={styles.label}>{t('devices.firmware.recovery.choose.device')}</span>
          <Select
            value={String(index)}
            onChange={v => setIndex(Number(v))}
            disabled={busy}
            ariaLabel={t('devices.firmware.recovery.choose.device')}
            options={candidates.map((c, i) => ({ value: String(i), label: c.name }))}
          />
        </div>
        <Checkbox checked={checked} onChange={setChecked} disabled={busy} label={t('devices.firmware.recovery.choose.ack')} />
      </div>
    </ConfirmModal>
  );
}
