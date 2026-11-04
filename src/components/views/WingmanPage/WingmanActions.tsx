import { Check, X } from 'lucide-react';
import classNames from 'classnames';
import { useTranslation } from '../../../lib/i18n';
import type { WingmanAction } from '../../../api/wingman';
import styles from './WingmanActions.module.scss';

/** The tools Wingman ran for an exchange: tool, summary, ok or failed. */
export function WingmanActions({ actions }: { actions: readonly WingmanAction[] }) {
  const { t } = useTranslation();
  if (actions.length === 0) return null;
  return (
    <ul className={styles.list} aria-label={t('wingman.actions.title')}>
      {actions.map((action, i) => (
        <li key={`${action.ts}-${i}`} className={classNames(styles.row, !action.ok && styles.failed)}>
          {action.ok
            ? <Check size={13} className={styles.icon} role="img" aria-label={t('wingman.action.ok')} />
            : <X size={13} className={styles.icon} role="img" aria-label={t('wingman.action.failed')} />}
          <span className={styles.tool}>{action.tool}</span>
          <span className={styles.summary}>{action.summary}</span>
        </li>
      ))}
    </ul>
  );
}
