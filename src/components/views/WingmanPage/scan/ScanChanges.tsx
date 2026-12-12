import { Ban, BrushCleaning, CircleMinus, CirclePlus, Power, PowerOff, Sparkles, Tag, Trash2, type LucideIcon } from 'lucide-react';
import { useTranslation } from '../../../../lib/i18n';
import type { ScanChange, ScanChangeType } from '../../../../api/wingmanScan';
import styles from './Scan.module.scss';

const ICONS: Record<ScanChangeType, LucideIcon> = {
  appeared: CirclePlus,
  gone: CircleMinus,
  'startup-disabled': PowerOff,
  'startup-enabled': Power,
  uninstalled: Trash2,
  marked: Tag,
  unmarked: Ban,
  explained: Sparkles,
  cleaned: BrushCleaning,
};

const CHANGE_LIMIT = 200;

/** The scan's one history, newest first. */
export function ScanChangeList({ changes, names }: { changes: readonly ScanChange[]; names: ReadonlyMap<string, string> }) {
  const { t, language } = useTranslation();
  const when = new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <ul className={styles.changes}>
      {changes.slice(0, CHANGE_LIMIT).map((c, i) => {
        const Icon = ICONS[c.type];
        const name = c.name || names.get(c.key) || c.key.split('|').pop() || c.key;
        return (
          <li key={`${c.tUtcMs}:${c.key}:${c.type}:${i}`} className={styles.change}>
            <Icon size={16} className={styles.changeIcon} aria-hidden />
            <span className={styles.changeText}>{t(`wingman.scan.change.${c.type}`, { name })}</span>
            <span className={styles.changeTime}>{when.format(new Date(c.tUtcMs))}</span>
          </li>
        );
      })}
    </ul>
  );
}
