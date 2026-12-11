import { ArrowUpRight } from 'lucide-react';
import { useTranslation } from '../../../lib/i18n';
import type { WingmanAction } from '../../../api/wingman';
import { useCommandPaletteOptional } from '../../../search/CommandPaletteContext';
import { actionDestination } from './actionHistory';
import { openDestination } from './wingmanDestinations';
import styles from './ActionOpenButton.module.scss';

/** Opens the page a change applied to, framed on it; renders nothing with no destination or no navigation host. */
export function ActionOpenButton({ action }: { action: WingmanAction }) {
  const { t } = useTranslation();
  const host = useCommandPaletteOptional()?.host ?? null;
  const dest = actionDestination(action);
  if (!dest || !host) return null;
  return (
    <button type="button" className={styles.open} aria-label={t('wingman.history.open')} onClick={() => openDestination(host, dest.open, dest.with)}>
      <ArrowUpRight size={14} aria-hidden />
    </button>
  );
}
