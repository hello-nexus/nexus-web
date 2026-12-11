import { Button } from '../../common/Button/Button';
import { HoverTooltip } from '../../common/HoverTooltip/HoverTooltip';
import { UsageBar } from '../../common/UsageBar/UsageBar';
import { InlineError } from '../../common/InlineError/InlineError';
import { Notice } from '../../common/Notice/Notice';
import type { BillingConfigPlan } from '../../../api/billingBackend';
import { BillingClickwrap } from '../SettingsView/Account/BillingSubscribe';
import { useTranslation } from '../../../lib/i18n';
import { useUnitPrefs } from '../../../hooks/useUiSettings';
import { formatBillingDate } from '../SettingsView/Account/billingUtils';
import type { WingmanCloudNoticeReason, WingmanCloudUnavailable, WingmanCloudUsageView } from './wingmanCloud';
import styles from './WingmanCloudNotice.module.scss';

const MESSAGE_KEYS: Record<WingmanCloudNoticeReason, string> = {
  signed_out: 'wingman.cloud.unavailable.signedOut',
  not_entitled: 'wingman.cloud.unavailable.notEntitled',
  not_available: 'wingman.cloud.unavailable.notAvailable',
  allowance_exhausted: 'wingman.cloud.unavailable.allowanceExhausted',
  ai_disabled: 'wingman.cloud.unavailable.aiDisabled',
  offline: 'wingman.cloud.unavailable.offline',
};

/** A one-click subscribe in place of the Billing link: the plan, its agreement line and the state of the click. */
export interface WingmanCloudSubscribe {
  plan: BillingConfigPlan;
  /** When the first charge is deferred (trial, complimentary period): the sentence saying so. */
  firstChargeNote: string | null;
  busy: boolean;
  /** Translated copy for a start that failed. */
  error: string | null;
  onSubscribe: () => void;
  onOpenTerms: (url: string) => void;
}

interface WingmanCloudNoticeProps {
  unavailable: WingmanCloudUnavailable;
  /** Opens Account > Billing, which shows the sign-in form to a signed-out user. Omitted where the app has no account page. */
  onOpenBilling?: () => void;
  /** Goes straight to Checkout; takes the place of the Billing link. */
  subscribe?: WingmanCloudSubscribe;
  /** Opens Settings > Wingman, where the provider is chosen. Shown as a secondary action in the notice variant only. */
  onOpenSettings?: () => void;
  /** 'card' stacks the message over a full-width button, for the setup screen's plan column. */
  variant?: 'notice' | 'card';
}

/** Why Wingman Pro cannot run right now, with the way to fix it. */
export function WingmanCloudNotice({ unavailable, onOpenBilling, subscribe, onOpenSettings, variant = 'notice' }: WingmanCloudNoticeProps) {
  const { t, language } = useTranslation();
  const { dateFormat } = useUnitPrefs();
  const date = formatBillingDate(unavailable.resetsAt, dateFormat, language);
  const message = unavailable.reason === 'allowance_exhausted' && date
    ? t('wingman.cloud.unavailable.allowanceExhaustedUntil', { date })
    : t(MESSAGE_KEYS[unavailable.reason]);
  const label = unavailable.reason === 'signed_out' ? t('account.signIn.submit') : t('wingman.cloud.openBilling');
  const terms = subscribe && (
    <>
      <BillingClickwrap plan={subscribe.plan} onOpenTerms={subscribe.onOpenTerms} className={styles.terms} />
      {subscribe.firstChargeNote && <span className={styles.terms}>{subscribe.firstChargeNote}</span>}
      {subscribe.error && <InlineError>{subscribe.error}</InlineError>}
    </>
  );

  if (variant === 'card') {
    return (
      <div className={styles.card} role="status">
        <span className={styles.message}>{message}</span>
        {subscribe
          ? <Button tone="accent" size="lg" block loading={subscribe.busy} onClick={subscribe.onSubscribe}>{t('account.billing.subscribe')}</Button>
          : onOpenBilling && <Button tone="accent" size="lg" block onClick={onOpenBilling}>{label}</Button>}
        {terms && <span className={styles.cardTerms}>{terms}</span>}
      </div>
    );
  }
  const primary = subscribe
    ? <Button size="sm" tone="accent" loading={subscribe.busy} onClick={subscribe.onSubscribe}>{t('account.billing.subscribe')}</Button>
    : onOpenBilling ? <Button size="sm" tone="accent" onClick={onOpenBilling}>{label}</Button> : undefined;
  const action = primary || onOpenSettings ? (
    <>
      {primary}
      {onOpenSettings && <Button size="sm" onClick={onOpenSettings}>{t('wingman.mode.change')}</Button>}
    </>
  ) : undefined;
  return (
    <Notice tone="warning" role="status" actions={action}>
      {terms ? <span className={styles.stack}><span>{message}</span>{terms}</span> : message}
    </Notice>
  );
}

/** Small bar beside the Wingman page tabs: the share of the Wingman Pro allowance used, with the reset date on hover. */
export function WingmanCloudUsageSummary({ usage, className }: { usage: WingmanCloudUsageView; className?: string }) {
  const { t, language } = useTranslation();
  const { dateFormat } = useUnitPrefs();
  if (!Number.isFinite(usage.usedPercent)) return null;
  const percent = Math.max(0, Math.min(100, Math.round(usage.usedPercent)));
  const date = formatBillingDate(usage.resetsAt, dateFormat, language);
  const resets = date ? t('wingman.cloud.usage.resets', { date }) : '';
  const text = t('wingman.cloud.usage.percent', { percent: String(percent) });
  const meter = (
    <div
      className={`${styles.summary} ${usage.exhausted ? styles.summaryExhausted : ''} ${className ?? ''}`}
      role="meter"
      tabIndex={0}
      aria-label={t('wingman.cloud.usage.label')}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={resets ? `${text}. ${resets}` : text}
    >
      <div className={styles.summaryBar}>
        <UsageBar value={percent / 100} color={usage.exhausted ? 'var(--warn)' : undefined} />
      </div>
      <span>{text}</span>
    </div>
  );
  return <HoverTooltip body={resets}>{meter}</HoverTooltip>;
}
