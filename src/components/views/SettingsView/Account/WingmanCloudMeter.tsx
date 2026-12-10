import { UsageBar } from '../../../common/UsageBar/UsageBar';
import { useTranslation } from '../../../../lib/i18n';
import type { DateFormat } from '../../../../lib/units';
import { formatBillingDate } from './billingUtils';
import styles from './AccountBilling.module.scss';

interface WingmanCloudMeterProps {
  /** Integer in [0, 100]. */
  usedPercent: number;
  /** ISO time the allowance resets; null when the source did not say. */
  resetsAt: string | null;
  exhausted: boolean;
  /** The viewer's date format; defaults to the browser's. */
  dateFormat?: DateFormat;
}

/** Wingman Cloud allowance: the share used this period and when it resets. Used by Billing and the Wingman surfaces. */
export function WingmanCloudMeter({ usedPercent, resetsAt, exhausted, dateFormat = 'system' }: WingmanCloudMeterProps) {
  const { t, language } = useTranslation();
  const percent = Math.max(0, Math.min(100, Math.round(usedPercent)));
  const date = formatBillingDate(resetsAt, dateFormat, language);
  const used = t('wingman.cloud.usage.value', { percent: String(percent) });
  const resets = date ? t('wingman.cloud.usage.resets', { date }) : '';
  return (
    <div
      className={styles.meter}
      role="meter"
      aria-label={t('wingman.cloud.usage.label')}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={resets ? `${used}. ${resets}` : used}
    >
      <div className={styles.meterHead}>
        <span className={exhausted ? styles.meterExhausted : styles.meterValue}>{used}</span>
        {resets && <span className={styles.meterResets}>{resets}</span>}
      </div>
      <UsageBar value={percent / 100} color={exhausted ? 'var(--warn)' : undefined} />
    </div>
  );
}
