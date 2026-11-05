import { useMemo } from 'react';
import { useTranslation } from '../../../lib/i18n';
import type { WingmanExchange } from '../../../api/wingman';
import { describeAction, historyEntries } from './actionHistory';
import styles from './WingmanHistoryPanel.module.scss';

const NEAR_END_PX = 80;

interface WingmanHistoryPanelProps {
  exchanges: readonly WingmanExchange[];
  /** Scrolling near the end asks for the next older page of the stream. */
  onNearEnd: () => void;
  onSelect: (exchangeId: string) => void;
}

/** Changes Wingman made, newest first; a click jumps the chat to the exchange behind it. */
export function WingmanHistoryPanel({ exchanges, onNearEnd, onSelect }: WingmanHistoryPanelProps) {
  const { t } = useTranslation();
  const entries = useMemo(() => historyEntries(exchanges), [exchanges]);
  const formatter = useMemo(() => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }), []);
  return (
    <aside className={styles.panel} aria-label={t('wingman.history.title')}>
      <h2 className={styles.title}>{t('wingman.history.title')}</h2>
      <ul
        className={styles.list}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_END_PX) onNearEnd();
        }}
      >
        {entries.length === 0 && <li className={styles.empty}>{t('wingman.history.empty')}</li>}
        {entries.map((entry) => (
          <li key={entry.key}>
            <button type="button" className={styles.entry} onClick={() => onSelect(entry.exchangeId)}>
              <span className={styles.what}>{describeAction(t, entry.action)}</span>
              <time className={styles.when} dateTime={entry.ts}>{formatter.format(new Date(entry.ts))}</time>
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}
