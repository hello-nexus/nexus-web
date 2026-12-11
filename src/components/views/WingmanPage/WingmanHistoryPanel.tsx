import { useMemo, useState } from 'react';
import { CornerDownRight, Loader2, RotateCw } from 'lucide-react';
import { HoverTooltip } from '../../common/HoverTooltip/HoverTooltip';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { useTranslation } from '../../../lib/i18n';
import { runWingmanAction, type WingmanExchange } from '../../../api/wingman';
import { useToastSafe } from '../../common/Toast/Toast';
import { ActionOpenButton } from './ActionOpenButton';
import { describeAction, historyEntries, type HistoryEntry } from './actionHistory';
import styles from './WingmanHistoryPanel.module.scss';

const NEAR_END_PX = 80;

const RUN_ERROR_KEYS = {
  notFound: 'wingman.history.run.notFound',
  notAllowed: 'wingman.history.run.notAllowed',
  disabled: 'wingman.history.run.disabled',
  busy: 'wingman.history.run.busy',
  error: 'wingman.history.run.error',
} as const;

interface WingmanHistoryPanelProps {
  exchanges: readonly WingmanExchange[];
  /** Scrolling near the end asks for the next older page of the stream. */
  onNearEnd: () => void;
  onSelect: (exchangeId: string) => void;
}

/** Changes Wingman made, newest first; a click jumps the chat to the exchange behind it. */
export function WingmanHistoryPanel({ exchanges, onNearEnd, onSelect }: WingmanHistoryPanelProps) {
  const { t } = useTranslation();
  const { push } = useToastSafe();
  const [running, setRunning] = useState<string | null>(null);
  const entries = useMemo(() => historyEntries(exchanges), [exchanges]);
  const formatter = useMemo(() => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }), []);
  const run = async (entry: HistoryEntry) => {
    if (running) return;
    setRunning(entry.key);
    const result = await runWingmanAction(entry.exchangeId, entry.index).catch((): { kind: 'error' } => ({ kind: 'error' }));
    setRunning(null);
    // The service summary is the tool's raw result and can be JSON, so toasts never show it.
    const action = describeAction(t, entry.action);
    if (result.kind === 'ok') push({ title: t('wingman.history.runDone', { action }) });
    else push({ title: t('wingman.history.runFailedAction', { action }), body: result.kind === 'failed' ? undefined : t(RUN_ERROR_KEYS[result.kind]) });
  };

  return (
    <SettingsSection title={t('wingman.history.title')} fill flush ariaLabel={t('wingman.history.title')} boxClassName={styles.panelBox}>
      <ul
        className={styles.list}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_END_PX) onNearEnd();
        }}
      >
        {entries.length === 0 && <li className={styles.empty}>{t('wingman.history.empty')}</li>}
        {entries.map((entry) => (
          <li key={entry.key} className={styles.item}>
            <HoverTooltip body={t('wingman.history.runHint')}>
              <button
                type="button"
                className={styles.entry}
                disabled={running !== null}
                aria-busy={running === entry.key}
                aria-label={t('wingman.history.runAria', { action: describeAction(t, entry.action) })}
                onClick={() => { void run(entry); }}
              >
                <span className={styles.what}>
                  <RotateCw size={14} className={styles.runIcon} aria-hidden />
                  {describeAction(t, entry.action)}
                </span>
                <time className={styles.when} dateTime={entry.ts}>{formatter.format(new Date(entry.ts))}</time>
              </button>
            </HoverTooltip>
            {running === entry.key && <Loader2 size={14} className={styles.spin} role="img" aria-label={t('wingman.history.running')} />}
            <ActionOpenButton action={entry.action} />
            <button
              type="button"
              className={styles.jump}
              aria-label={t('wingman.history.jump')}
              onClick={() => onSelect(entry.exchangeId)}
            >
              <CornerDownRight size={14} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </SettingsSection>
  );
}
