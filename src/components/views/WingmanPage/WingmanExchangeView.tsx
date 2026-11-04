import { useTranslation } from '../../../lib/i18n';
import { Notice } from '../../common/Notice/Notice';
import type { WingmanEffort, WingmanExchange } from '../../../api/wingman';
import { WingmanMarkdown } from './WingmanMarkdown';
import { WingmanActions } from './WingmanActions';
import { formatCostUsd, formatCount, formatSeconds } from './wingmanUtils';
import styles from './WingmanPage.module.scss';

export function WingmanExchangeView({ exchange }: { exchange: WingmanExchange }) {
  const { t } = useTranslation();
  const effortLabels: Record<WingmanEffort, string> = {
    low: t('wingman.effort.low'),
    medium: t('wingman.effort.medium'),
    high: t('wingman.effort.high'),
  };
  const { usage } = exchange;
  return (
    <article className={styles.exchange}>
      <p className={styles.question}>{exchange.question}</p>
      <div className={styles.answer}>
        {exchange.error && <Notice tone="critical" role="alert">{exchange.error}</Notice>}
        {exchange.answer && <WingmanMarkdown text={exchange.answer} />}
        <WingmanActions actions={exchange.actions} />
      </div>
      <div className={styles.meta}>
        <span>{exchange.provider}</span>
        <span>{exchange.model}</span>
        <span>{effortLabels[exchange.effort] ?? exchange.effort}</span>
        {usage && (
          <>
            <span>{t('wingman.usage.tokens', { input: formatCount(usage.inputTokens), output: formatCount(usage.outputTokens) })}</span>
            {(usage.cacheReadTokens > 0 || usage.cacheWriteTokens > 0) && (
              <span>{t('wingman.usage.cache', { read: formatCount(usage.cacheReadTokens), write: formatCount(usage.cacheWriteTokens) })}</span>
            )}
            <span>{t('wingman.usage.cost', { cost: formatCostUsd(usage.costUsd) })}</span>
          </>
        )}
        <span>{t('wingman.usage.duration', { seconds: formatSeconds(exchange.durationMs) })}</span>
      </div>
    </article>
  );
}
