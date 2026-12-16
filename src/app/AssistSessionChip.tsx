import { useState } from 'react';
import { Headset, X } from 'lucide-react';
import { HoverTooltip } from '../components/common/HoverTooltip/HoverTooltip';
import { useTranslation } from '../lib/i18n';
import { endSupportAssistSession } from '../sandbox/supportAssistClient';
import { refreshAssistHostStatus, useAssistHostStatus } from './assistHostStatus';
import styles from './AssistSessionChip.module.scss';

/** Customer-side pill while a support rep is connected: who, what they view, and End. */
export function AssistSessionChip({ viewingLabel, onOpenViewing }: {
  viewingLabel: string;
  onOpenViewing: () => void;
}) {
  const { t } = useTranslation();
  const status = useAssistHostStatus();
  const [ending, setEnding] = useState(false);
  if (!status || status.state !== 'active_connected') return null;
  const brand = status.brandName || t('assist.chip.brandFallback');
  const rep = status.repDisplayName || t('assist.prompt.repFallback');

  const end = async () => {
    setEnding(true);
    try { await endSupportAssistSession(); } finally {
      setEnding(false);
      refreshAssistHostStatus();
    }
  };

  return (
    <HoverTooltip body={t('assist.chip.scope')} side="bottom">
      <div className={styles.chip} role="status">
        <Headset size={15} className={styles.icon} aria-hidden />
        <span className={styles.label}>{t('assist.chip.connected', { brand, rep })}</span>
        {viewingLabel && (
          <button type="button" className={styles.viewing} onClick={onOpenViewing}>
            {t('assist.chip.viewing', { section: viewingLabel })}
          </button>
        )}
        <button type="button" className={styles.end} onClick={() => void end()} disabled={ending}>
          <X size={13} aria-hidden />
          {t('assist.chip.end')}
        </button>
      </div>
    </HoverTooltip>
  );
}
