import { useRef, useState } from 'react';
import classNames from 'classnames';
import { ChevronDown, Headset, X } from 'lucide-react';
import { useClickOutside } from '../hooks/useClickOutside';
import { useTranslation } from '../lib/i18n';
import { endSupportAssistSession } from '../sandbox/supportAssistClient';
import { refreshAssistHostStatus, useAssistHostStatus } from './assistHostStatus';
import styles from './FocusChip.module.scss';

/** Customer-side "Remote Assist" chip while a rep is connected; its menu says who and ends the session. */
export function AssistSessionChip() {
  const { t } = useTranslation();
  const status = useAssistHostStatus();
  const [open, setOpen] = useState(false);
  const [ending, setEnding] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, () => setOpen(false), open);
  if (!status || status.state !== 'active_connected') return null;
  const brand = status.brandName || t('assist.chip.brandFallback');
  const rep = status.repDisplayName || t('assist.prompt.repFallback');

  const end = async () => {
    setOpen(false);
    setEnding(true);
    try { await endSupportAssistSession(); } finally {
      setEnding(false);
      refreshAssistHostStatus();
    }
  };

  return (
    <div className={styles.wrap} ref={ref} data-assist-no-rep="">
      <button
        type="button"
        className={classNames(styles.chip, styles.chipActive, { [styles.chipOpen]: open })}
        onClick={() => setOpen(o => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <span className={styles.icon}><Headset size={17} /></span>
        <span className={styles.label}>{t('assist.chip.label')}</span>
        <ChevronDown size={12} className={styles.caret} />
      </button>
      {open && (
        <div className={styles.dropdown} role="menu">
          <div className={styles.item} role="presentation">
            <span className={styles.itemIcon} />
            {t('assist.chip.connected', { brand, rep })}
          </div>
          <div className={styles.item} role="presentation">
            <span className={styles.itemIcon} />
            {t('assist.chip.scopeChange')}
          </div>
          <div className={styles.separator} role="separator" />
          <button type="button" role="menuitem" className={styles.item} disabled={ending} onClick={() => void end()}>
            <span className={styles.itemIcon}><X size={14} /></span>
            {t('assist.host.action.endSession')}
          </button>
        </div>
      )}
    </div>
  );
}
