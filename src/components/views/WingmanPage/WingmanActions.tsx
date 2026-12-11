import { useState } from 'react';
import { Check, ChevronDown, ChevronRight, X } from 'lucide-react';
import classNames from 'classnames';
import { useTranslation } from '../../../lib/i18n';
import { pluralKey } from '../../../lib/pluralKey';
import { useWingmanDebug } from '../../../hooks/useWingmanDebug';
import type { WingmanAction } from '../../../api/wingman';
import { ActionOpenButton } from './ActionOpenButton';
import { describeAction, isHistoryAction } from './actionHistory';
import styles from './WingmanActions.module.scss';

/**
 * What Wingman did, collapsed to a count line. Everyone sees the changes in plain language;
 * with debug on it lists every tool call with its args.
 */
export function WingmanActions({ actions }: { actions: readonly WingmanAction[] }) {
  const { t, language } = useTranslation();
  const { debug } = useWingmanDebug();
  const [open, setOpen] = useState(false);
  const shown = debug ? actions : actions.filter(isHistoryAction);
  if (shown.length === 0) return null;
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <div className={styles.root}>
      <button type="button" className={styles.toggle} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Chevron size={12} aria-hidden />
        <span>{t(pluralKey('wingman.actions.count', language, shown.length), { count: shown.length })}</span>
      </button>
      {open && (
        <ul className={classNames(styles.list, 'selectable')}>
          {shown.map((action, i) => (
            <li key={`${action.ts}-${i}`} className={classNames(styles.row, !action.ok && styles.failed)}>
              {action.ok
                ? <Check size={13} className={styles.icon} role="img" aria-label={t('wingman.action.ok')} />
                : <X size={13} className={styles.icon} role="img" aria-label={t('wingman.action.failed')} />}
              {debug ? (
                <>
                  <span className={styles.tool}>{action.tool}</span>
                  <span className={styles.summary}>{JSON.stringify(action.args)}</span>
                </>
              ) : (
                <>
                  <span className={styles.summary}>{describeAction(t, action)}</span>
                  <ActionOpenButton action={action} />
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
