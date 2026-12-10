import { Button } from '../../common/Button/Button';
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
  /** 'card' stacks the message over a full-width button, for the setup screen's plan column. */
  variant?: 'notice' | 'card';
}

/** Why Wingman Cloud cannot run right now, with the way to fix it. */
export function WingmanCloudNotice({ unavailable, onOpenBilling, subscribe, variant = 'notice' }: WingmanCloudNoticeProps) {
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
  const action = subscribe
    ? <Button size="sm" tone="accent" loading={subscribe.busy} onClick={subscribe.onSubscribe}>{t('account.billing.subscribe')}</Button>
    : onOpenBilling ? <Button size="sm" tone="accent" onClick={onOpenBilling}>{label}</Button> : undefined;
  return (
    <Notice tone="warning" role="status" actions={action}>
      {terms ? <span className={styles.stack}><span>{message}</span>{terms}</span> : message}
    </Notice>
  );
}

/** One line beside the Wingman page tabs: the share of the Wingman Cloud allowance used and when it resets. */
export function WingmanCloudUsageSummary({ usage, className }: { usage: WingmanCloudUsageView; className?: string }) {
  const { t, language } = useTranslation();
  const { dateFormat } = useUnitPrefs();
  const percent = String(Math.max(0, Math.min(100, Math.round(usage.usedPercent))));
  const date = formatBillingDate(usage.resetsAt, dateFormat, language);
  const text = date ? t('wingman.cloud.usage.summary', { percent, date }) : t('wingman.cloud.usage.value', { percent });
  return (
    <span className={`${usage.exhausted ? styles.summaryExhausted : styles.summary} ${className ?? ''}`}>{text}</span>
  );
}
