import { useState } from 'react';
import { useTranslation } from '../../../lib/i18n';
import { useAppBilling } from '../../../lib/appBilling';
import { useUnitPrefs } from '../../../hooks/useUiSettings';
import { localBillingBackend } from '../../../api/localBillingBackend';
import { BillingCheckoutWait } from '../SettingsView/Account/BillingSubscribe';
import { billingErrorMessage, firstChargeAt, formatBillingDate, formatMoney } from '../SettingsView/Account/billingUtils';
import { WingmanCloudNotice } from './WingmanCloudNotice';
import { wingmanCloudOffer, type WingmanCloudUnavailable } from './wingmanCloud';

interface WingmanCloudGateProps {
  unavailable: WingmanCloudUnavailable;
  /** Opens Account > Billing (the sign-in form for a signed-out user). Omitted where the notice may not link there. */
  onOpenBilling?: () => void;
  /** Opens Settings > Wingman so a blocked Wingman Pro user can switch provider. */
  onOpenSettings?: () => void;
  variant?: 'notice' | 'card';
  /** Called as Subscribe starts a checkout, before it opens. */
  onSubscribeStart?: () => void;
  /** Called when the checkout could not start. */
  onSubscribeFailed?: () => void;
}

/**
 * Why Wingman Pro cannot run, with the shortest way out: Subscribe goes straight to Stripe Checkout when
 * the account may subscribe and one plan carries Wingman Pro, and a checkout already open in the browser
 * shows its wait here. Everything else falls back to the plain notice.
 */
export function WingmanCloudGate({ unavailable, onOpenBilling, onOpenSettings, variant, onSubscribeStart, onSubscribeFailed }: WingmanCloudGateProps) {
  const { t, language } = useTranslation();
  const { dateFormat } = useUnitPrefs();
  const { access, controller } = useAppBilling();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (access.status === 'on' && access.waiting) return <BillingCheckoutWait waiting={access.waiting} controller={controller} />;

  const plan = access.status === 'on' ? wingmanCloudOffer(access.me, access.config.plans, unavailable.reason) : null;
  if (access.status !== 'on' || !plan) return <WingmanCloudNotice unavailable={unavailable} onOpenBilling={onOpenBilling} onOpenSettings={onOpenSettings} variant={variant} />;

  const complimentaryUntil = access.me.complimentary?.endsAt ?? null;
  const firstCharge = formatBillingDate(firstChargeAt(plan, complimentaryUntil, access.readAt), dateFormat, language);
  const price = formatMoney(plan.priceCents, plan.currency, language);
  const firstChargeNote = complimentaryUntil ? t('account.billing.firstCharge.complimentary', { date: firstCharge, price })
    : plan.trialDays > 0 ? t('account.billing.firstCharge.trial', { days: String(plan.trialDays), date: firstCharge, price })
    : null;

  const subscribe = async () => {
    if (busy) return;
    onSubscribeStart?.();
    setBusy(true);
    setError(null);
    const res = await controller.checkout(plan);
    setBusy(false);
    if (!res || !res.ok) onSubscribeFailed?.();
    if (res && !res.ok) setError(billingErrorMessage(t, res));
  };

  return (
    <WingmanCloudNotice
      unavailable={unavailable}
      variant={variant}
      onOpenSettings={onOpenSettings}
      subscribe={{ plan, firstChargeNote, busy, error, onSubscribe: () => { void subscribe(); }, onOpenTerms: localBillingBackend.openDocument }}
    />
  );
}
