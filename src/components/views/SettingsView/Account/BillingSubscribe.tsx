import { Button } from '../../../common/Button/Button';
import { Notice, NoticeHeadline, NoticeSecondary } from '../../../common/Notice/Notice';
import { Spinner } from '../../../common/Spinner/Spinner';
import { useTranslation } from '../../../../lib/i18n';
import type { BillingConfigPlan } from '../../../../api/billingBackend';
import type { BillingController, BillingWaiting } from './billingSession';
import { TERMS_URL, clickwrapKey, formatMoney } from './billingUtils';
import styles from './AccountBilling.module.scss';

interface BillingClickwrapProps {
  plan: BillingConfigPlan;
  /** Opens the terms beside the page: the system browser in the app, a new tab on the website. */
  onOpenTerms: (url: string) => void;
  className?: string;
}

/**
 * The line that stands in for a consent step: pressing Subscribe is the agreement, so the plan, the recurring
 * charge and the terms are named right where the button is.
 */
export function BillingClickwrap({ plan, onOpenTerms, className }: BillingClickwrapProps) {
  const { t, language } = useTranslation();
  return (
    <span className={className ?? styles.clickwrap}>
      {t(clickwrapKey(plan.interval), { plan: plan.name, price: formatMoney(plan.priceCents, plan.currency, language) })}
      {' '}
      <a
        className={styles.link}
        href={TERMS_URL}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => { e.preventDefault(); onOpenTerms(TERMS_URL); }}
      >
        {t('account.billing.terms')}
      </a>
    </span>
  );
}

interface BillingCheckoutWaitProps {
  waiting: BillingWaiting;
  controller: BillingController;
}

/** A checkout in progress in the browser: what to do, the page again if it was closed, and a way to stop waiting. Flips away by itself once the payment lands. */
export function BillingCheckoutWait({ waiting, controller }: BillingCheckoutWaitProps) {
  const { t } = useTranslation();
  return (
    <Notice
      tone="info"
      role="status"
      actions={(
        <>
          {waiting.checkoutUrl && (
            <Button size="sm" tone="ghost" onClick={controller.reopenCheckout}>{t('account.billing.wait.reopen')}</Button>
          )}
          <Button size="sm" tone="ghost" onClick={controller.stopWaiting}>{t('account.billing.stopWaiting')}</Button>
        </>
      )}
    >
      <span className={styles.waiting}>
        <Spinner size={16} />
        <span className={styles.waitingText}>
          <NoticeHeadline>{t(waiting.activating ? 'account.billing.activating' : 'account.billing.wait.title')}</NoticeHeadline>
          {!waiting.activating && <NoticeSecondary>{t('account.billing.wait.body')}</NoticeSecondary>}
        </span>
      </span>
    </Notice>
  );
}
