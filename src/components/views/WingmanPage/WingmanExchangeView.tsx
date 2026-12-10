import classNames from 'classnames';
import { useTranslation } from '../../../lib/i18n';
import { WingmanIcon } from '../../icons/WingmanIcon';
import { Notice } from '../../common/Notice/Notice';
import { useWingmanDebug } from '../../../hooks/useWingmanDebug';
import type { WingmanEffort, WingmanExchange } from '../../../api/wingman';
import { WingmanMarkdown } from './WingmanMarkdown';
import { WingmanOptions } from './WingmanOptions';
import { formatCostUsd, formatCount, formatSeconds } from './wingmanUtils';
import styles from './WingmanPage.module.scss';

// The app blocks text selection globally; this class opts chat text back in.
const SELECTABLE = 'selectable';

interface WingmanExchangeViewProps {
  exchange: WingmanExchange;
  /** Only the latest exchange offers its options. */
  latest?: boolean;
  optionsDisabled?: boolean;
  onOption?: (prompt: string) => void;
}

/** One exchange as chat: the user's bubble on the right, Wingman's on the left. */
export function WingmanExchangeView({ exchange, latest, optionsDisabled, onOption }: WingmanExchangeViewProps) {
  const { t } = useTranslation();
  const { debug } = useWingmanDebug();
  const options = latest && onOption ? exchange.options ?? [] : [];
  const effortLabels: Record<WingmanEffort, string> = {
    low: t('wingman.effort.low'),
    medium: t('wingman.effort.medium'),
    high: t('wingman.effort.high'),
  };
  const { usage } = exchange;
  return (
    <article className={styles.exchange} data-exchange-id={exchange.id}>
      <div className={classNames(styles.userBubble, SELECTABLE)}>{exchange.question}</div>
      {(exchange.answer || exchange.error || exchange.stopped) && (
        <div className={styles.replyRow}>
          <WingmanIcon size={22} className={styles.avatar} aria-hidden />
          <div className={styles.replyColumn}>
            <div className={classNames(styles.replyBubble, SELECTABLE)}>
              {exchange.error && <Notice tone="critical" role="alert">{exchange.error}</Notice>}
              {exchange.answer && <WingmanMarkdown text={exchange.answer} />}
              {exchange.stopped && <span className={styles.stoppedNote}>{t('wingman.stopped')}</span>}
              {exchange.truncated && <span className={styles.stoppedNote}>{t('wingman.truncated')}</span>}
            </div>
            {onOption && <WingmanOptions options={options} disabled={optionsDisabled} onPick={onOption} />}
            {debug && (
              <div className={classNames(styles.debug, SELECTABLE)}>
                {exchange.actions.map((action, i) => (
                  <div key={`${action.ts}-${i}`}>{`${action.tool}(${JSON.stringify(action.args)})`}</div>
                ))}
                <div>{`${exchange.provider} ${exchange.model} ${effortLabels[exchange.effort] ?? exchange.effort}`}</div>
                {usage && (
                  <div>{`${t('wingman.usage.tokens', { input: formatCount(usage.inputTokens), output: formatCount(usage.outputTokens) })} ${t('wingman.usage.cost', { cost: formatCostUsd(usage.costUsd) })}`}</div>
                )}
                {usage && (usage.cacheReadTokens > 0 || usage.cacheWriteTokens > 0) && (
                  <div>{t('wingman.usage.cache', { read: formatCount(usage.cacheReadTokens), write: formatCount(usage.cacheWriteTokens) })}</div>
                )}
                <div>{t('wingman.usage.duration', { seconds: formatSeconds(exchange.durationMs) })}</div>
              </div>
            )}
          </div>
        </div>
      )}
    </article>
  );
}

/** The user's pending question with Wingman's typing indicator. */
export function WingmanTypingExchange({ question }: { question: string }) {
  const { t } = useTranslation();
  return (
    <article className={styles.exchange}>
      <div className={classNames(styles.userBubble, SELECTABLE)}>{question}</div>
      <div className={styles.replyRow}>
        <WingmanIcon size={22} className={styles.avatar} aria-hidden />
        <div className={styles.replyBubble} role="status">
          <span className={styles.srOnly}>{t('wingman.typing')}</span>
          <span className={styles.typing} aria-hidden>
            <span /><span /><span />
          </span>
        </div>
      </div>
    </article>
  );
}
