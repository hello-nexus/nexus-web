import { useEffect, useState } from 'react';
import { CreditCard, ExternalLink, FileDown } from 'lucide-react';
import { Badge } from '../../../common/Badge/Badge';
import { Button } from '../../../common/Button/Button';
import { Checkbox } from '../../../common/Checkbox/Checkbox';
import { ConfirmModal } from '../../../common/ConfirmModal/ConfirmModal';
import { Notice } from '../../../common/Notice/Notice';
import { SettingRow } from '../../../common/SettingRow/SettingRow';
import { SettingsBlock, SettingsSection } from '../../../common/SettingsSection/SettingsSection';
import { Spinner } from '../../../common/Spinner/Spinner';
import { useToastSafe } from '../../../common/Toast/Toast';
import { useTranslation } from '../../../../lib/i18n';
import type { DateFormat } from '../../../../lib/units';
import { hasProAccess } from '../../../../lib/proAccess';
import { NexusProBadge } from '../../../icons/NexusProBadge';
import type { BillingBackend, BillingConfigPlan, BillingInvoice, BillingResult } from '../../../../api/billingBackend';
import type { BillingCheckoutReturn, BillingController, BillingOn } from './useBillingAccess';
import {
  billingErrorMessage, billingView, cardBrandName, consentKey, featureKeys, firstChargeAt, formatBillingDate,
  formatMoney, invoiceStatusKey, isStripeUrl, priceLine, renewsKey, subscriptionStatus, type StatusTone,
} from './billingUtils';
import { WingmanCloudMeter } from './WingmanCloudMeter';
import styles from './AccountBilling.module.scss';

const TERMS_URL = 'https://hellonexus.com/terms';

// A window focus sooner after the last read than this reuses what is shown.
const FOCUS_RELOAD_MIN_GAP_MS = 5000;

const TONE_COLORS: Record<StatusTone, string> = {
  neutral: 'var(--text-dim)',
  accent: 'var(--accent)',
  good: 'var(--good)',
  warn: 'var(--warn)',
};

type Busy = 'checkout' | 'cancel' | 'resume' | 'withdraw' | 'card';

interface AccountBillingSectionProps {
  backend: BillingBackend;
  /** The account's billing state, held by the caller (useBillingAccess) so it outlives this section's mounts. */
  billing: BillingOn;
  controller: BillingController;
  /** How Stripe Checkout sent the browser back to this page. Website only. */
  checkoutReturn?: BillingCheckoutReturn | null;
  /** The viewer's date format; the app passes its setting, the website leaves the browser's. A prop, since the settings hook pulls the whole app into the portal bundle. */
  dateFormat?: DateFormat;
}

/**
 * The subscription page body, shared by the in-app Account > Billing tab and the website's /account/billing:
 * status, Wingman Cloud usage, the plans on offer with their consent, and invoices.
 */
export function AccountBillingSection({ backend, billing, controller, checkoutReturn = null, dateFormat = 'system' }: AccountBillingSectionProps) {
  const { t, language } = useTranslation();
  const { push } = useToastSafe();
  const { me, config, readAt, waiting, timedOut } = billing;
  const [invoices, setInvoices] = useState<BillingInvoice[]>([]);
  const [consentedPlan, setConsentedPlan] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);

  const date = (iso: string | null | undefined) => formatBillingDate(iso, dateFormat, language);

  // Invoices follow the account state: a new read or a change may have added one.
  useEffect(() => {
    let cancelled = false;
    void backend.listInvoices().then((list) => { if (!cancelled && list) setInvoices(list); });
    return () => { cancelled = true; };
  }, [backend, readAt]);

  // A card change or checkout finishes in another window; coming back shows its result.
  useEffect(() => {
    if (waiting) return undefined;
    const onFocus = () => {
      if (Date.now() - readAt > FOCUS_RELOAD_MIN_GAP_MS) void controller.reload();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [controller, waiting, readAt]);

  // Back from Stripe can restore this page from the back/forward cache with the leaving button still spinning.
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => { if (event.persisted) setBusy(null); };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);

  const run = async <T,>(kind: Busy, call: () => Promise<BillingResult<T>>): Promise<T | null> => {
    if (busy) return null;
    setBusy(kind);
    setError(null);
    const res = await call();
    setBusy(null);
    if (res.ok) return res.data;
    setError(billingErrorMessage(t, res));
    if (res.code === 'terms_outdated') {
      setConsentedPlan(null);
      void controller.reloadConfig();
    } else if (res.code === 'already_subscribed' || res.code === 'no_subscription' || res.code === 'withdrawal_not_available') {
      void controller.reload();
    }
    return null;
  };

  // A Stripe page: the app opens it in the system browser and stays; the website leaves for it.
  const openHosted = (url: string, kind: Busy): boolean => {
    if (!isStripeUrl(url)) {
      setError(t('account.error.generic'));
      return false;
    }
    backend.openHosted(url);
    if (backend.surface === 'web') setBusy(kind);
    return true;
  };

  const subscribe = async (plan: BillingConfigPlan) => {
    const data = await run('checkout', () => backend.checkout(plan.id, config.termsVersion));
    if (!data || !openHosted(data.url, 'checkout')) return;
    if (backend.surface === 'app') controller.startWaiting();
  };

  const changeCard = async () => {
    const data = await run('card', () => backend.paymentMethod());
    if (data) openHosted(data.url, 'card');
  };

  const cancel = async () => {
    const data = await run('cancel', () => backend.cancel());
    setCancelOpen(false);
    if (!data) return;
    controller.setMe(data);
    push({ title: t('account.billing.cancel.done', { date: date(data.subscription?.currentPeriodEnd) }) });
  };

  const resume = async () => {
    const data = await run('resume', () => backend.resume());
    if (!data) return;
    controller.setMe(data);
    push({ title: t('account.billing.resume.done') });
  };

  const withdraw = async () => {
    const data = await run('withdraw', () => backend.withdraw());
    setWithdrawOpen(false);
    if (!data) return;
    controller.setMe(data);
    push({ title: t('account.billing.withdraw.done') });
  };

  const openInvoice = (url: string) => { if (isStripeUrl(url)) backend.openDocument(url); };

  const view = billingView(me, config.plans);
  const sub = me.subscription;
  const status = sub ? subscriptionStatus(sub.status) : null;
  const periodEnd = date(sub?.currentPeriodEnd);
  const complimentary = view.complimentaryUntil ? t('account.billing.status.complimentary', { date: date(view.complimentaryUntil) }) : null;
  const card = sub?.paymentMethod
    ? t('account.billing.paymentMethod.value', { brand: cardBrandName(sub.paymentMethod.brand) ?? t('account.billing.paymentMethod.card'), last4: sub.paymentMethod.last4 })
    : t('account.billing.paymentMethod.none');
  const changeCardButton = (tone: 'neutral' | 'accent') => (
    <Button size="sm" tone={tone} icon={<CreditCard size={14} />} loading={busy === 'card'} disabled={busy !== null} onClick={() => { void changeCard(); }}>
      {t('account.billing.changeCard')}
    </Button>
  );

  return (
    <>
      {error && (
        <SettingsBlock><Notice tone="critical" role="alert">{error}</Notice></SettingsBlock>
      )}
      {checkoutReturn === 'canceled' && (
        <SettingsBlock><Notice tone="info" role="status">{t('account.billing.checkoutCanceled')}</Notice></SettingsBlock>
      )}
      {view.pastDue && (
        <SettingsBlock>
          <Notice tone="warning" role="alert" actions={changeCardButton('accent')}>{t('account.billing.pastDue')}</Notice>
        </SettingsBlock>
      )}
      {timedOut && (
        <SettingsBlock>
          <Notice
            tone="warning"
            role="status"
            actions={<Button size="sm" onClick={() => { controller.clearTimedOut(); void controller.reload(); }}>{t('account.billing.refresh')}</Button>}
          >
            {t('account.billing.waitTimedOut')}
          </Notice>
        </SettingsBlock>
      )}
      {waiting && (
        <SettingsBlock>
          <Notice
            tone="info"
            role="status"
            actions={<Button size="sm" onClick={controller.stopWaiting}>{t('account.billing.stopWaiting')}</Button>}
          >
            <span className={styles.waiting}>
              <Spinner size={16} />
              <span>{t(waiting.activating ? 'account.billing.activating' : 'account.billing.waiting')}</span>
            </span>
          </Notice>
        </SettingsBlock>
      )}

      {view.showStatus && (
        <SettingsSection title={t('account.billing.subscription.title')}>
          {me.plan && (
            <SettingRow label={t('account.billing.plan.label')} description={sub ? priceLine(t, me.plan, language) : undefined}>
              <span className={styles.value}>
                {me.plan.name}
                {hasProAccess(me) && <NexusProBadge className={styles.planBadge} />}
              </span>
            </SettingRow>
          )}
          <SettingRow
            label={t('account.billing.status.label')}
            description={sub && complimentary ? complimentary : undefined}
            state={status ? { label: t(status.key), tone: status.tone } : undefined}
          >
            {!sub && complimentary && <span className={styles.value}>{complimentary}</span>}
          </SettingRow>
          {sub?.status === 'trialing' && sub.trialEnd && !view.complimentaryUntil && (
            <SettingRow label={t('account.billing.trialEnds.label')}>
              <span className={styles.value}>{date(sub.trialEnd)}</span>
            </SettingRow>
          )}
          {sub?.nextCharge && (
            <SettingRow label={t('account.billing.nextCharge.label')}>
              <span className={styles.value}>
                {t('account.billing.nextCharge.value', {
                  amount: formatMoney(sub.nextCharge.amountCents, sub.nextCharge.currency, language),
                  date: date(sub.nextCharge.at),
                })}
              </span>
            </SettingRow>
          )}
          {view.canChangeCard && (
            <SettingRow label={t('account.billing.paymentMethod.label')} description={card} stackOnNarrow>
              {changeCardButton('neutral')}
            </SettingRow>
          )}
          {view.canResume && (
            <SettingRow label={t('account.billing.resume.label')} description={t('account.billing.resume.description', { date: periodEnd })} stackOnNarrow>
              <Button size="sm" tone="accent" loading={busy === 'resume'} disabled={busy !== null} onClick={() => { void resume(); }}>
                {t('account.billing.resume.button')}
              </Button>
            </SettingRow>
          )}
          {view.canCancel && (
            <SettingRow label={t('account.billing.cancel.label')} description={t('account.billing.cancel.description', { date: periodEnd })} stackOnNarrow>
              <Button size="sm" tone="danger" disabled={busy !== null} onClick={() => setCancelOpen(true)}>
                {t('account.billing.cancel.button')}
              </Button>
            </SettingRow>
          )}
          {me.withdrawal && (
            <SettingRow
              label={t('account.billing.withdraw.label')}
              description={t('account.billing.withdraw.description', { date: date(me.withdrawal.deadline) })}
              stackOnNarrow
            >
              <Button size="sm" tone="danger" disabled={busy !== null} onClick={() => setWithdrawOpen(true)}>
                {t('account.billing.withdraw.button')}
              </Button>
            </SettingRow>
          )}
        </SettingsSection>
      )}

      {me.wingmanCloud && (
        <SettingsSection title={t('wingman.mode.cloud')}>
          <WingmanCloudMeter
            usedPercent={me.wingmanCloud.usedPercent}
            resetsAt={me.wingmanCloud.resetsAt}
            exhausted={me.wingmanCloud.exhausted}
            dateFormat={dateFormat}
          />
        </SettingsSection>
      )}

      {!waiting && view.offers.map((plan) => {
        const price = formatMoney(plan.priceCents, plan.currency, language);
        const features = featureKeys(plan.features);
        const firstCharge = date(firstChargeAt(plan, view.complimentaryUntil, readAt));
        const consented = consentedPlan === plan.id;
        return (
          <SettingsSection key={plan.id} title={plan.name}>
            <div className={styles.offer}>
              <span className={styles.price}>{priceLine(t, plan, language)}</span>
              <p className={styles.terms}>{t(renewsKey(plan.interval))}</p>
              {features.length > 0 && (
                <>
                  <p className={styles.includes}>{t('account.billing.includes')}</p>
                  <ul className={styles.features}>
                    {features.map(key => <li key={key}>{t(key)}</li>)}
                  </ul>
                </>
              )}
              {view.complimentaryUntil && (
                <p className={styles.terms}>{t('account.billing.firstCharge.complimentary', { date: firstCharge, price })}</p>
              )}
              {!view.complimentaryUntil && plan.trialDays > 0 && (
                <p className={styles.terms}>{t('account.billing.firstCharge.trial', { days: String(plan.trialDays), date: firstCharge, price })}</p>
              )}
              <p className={styles.terms}>{t('account.billing.howToCancel')}</p>
              <div className={styles.consent}>
                <Checkbox
                  className={styles.consentBox}
                  checked={consented}
                  onChange={checked => setConsentedPlan(checked ? plan.id : null)}
                  label={t(consentKey(plan.interval), { price })}
                />
                <a
                  className={styles.link}
                  href={TERMS_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => { e.preventDefault(); backend.openDocument(TERMS_URL); }}
                >
                  {t('account.billing.terms')}
                </a>
              </div>
              <Button
                tone="accent"
                loading={busy === 'checkout' && consented}
                disabled={!consented || busy !== null}
                onClick={() => { void subscribe(plan); }}
              >
                {t('account.billing.subscribe')}
              </Button>
            </div>
          </SettingsSection>
        );
      })}

      {invoices.length > 0 && (
        <SettingsSection title={t('account.billing.invoices.title')}>
          <ul className={styles.invoices}>
            {invoices.map((invoice) => {
              const statusKey = invoiceStatusKey(invoice.status);
              const hostedUrl = invoice.hostedUrl;
              const pdfUrl = invoice.pdfUrl;
              return (
                <li key={invoice.id} className={styles.invoice}>
                  <div className={styles.invoiceInfo}>
                    <span className={styles.value}>{date(invoice.createdAt)}</span>
                    {invoice.number && <span className={styles.valueDim}>{invoice.number}</span>}
                  </div>
                  <span className={styles.value}>{formatMoney(invoice.totalCents, invoice.currency, language)}</span>
                  {statusKey && <Badge label={t(statusKey)} color={TONE_COLORS[invoice.status === 'paid' ? 'good' : 'neutral']} />}
                  <div className={styles.invoiceActions}>
                    {hostedUrl && (
                      <Button size="sm" icon={<ExternalLink size={14} />} onClick={() => openInvoice(hostedUrl)}>
                        {t('account.billing.invoices.view')}
                      </Button>
                    )}
                    {pdfUrl && (
                      <Button size="sm" icon={<FileDown size={14} />} onClick={() => openInvoice(pdfUrl)}>
                        {t('account.billing.invoices.pdf')}
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </SettingsSection>
      )}

      <ConfirmModal
        open={cancelOpen}
        title={me.plan ? t('account.billing.cancel.confirmTitle', { plan: me.plan.name }) : t('account.billing.cancel.label')}
        message={t('account.billing.cancel.confirmMessage', { date: periodEnd })}
        confirmLabel={t('account.billing.cancel.button')}
        cancelLabel={t('account.billing.cancel.keep')}
        confirmDisabled={busy !== null}
        onConfirm={() => { void cancel(); }}
        onCancel={() => setCancelOpen(false)}
      />
      <ConfirmModal
        open={withdrawOpen}
        title={t('account.billing.withdraw.confirmTitle')}
        message={t('account.billing.withdraw.confirmMessage')}
        confirmLabel={t('account.billing.withdraw.confirm')}
        confirmDisabled={busy !== null}
        noEnterConfirm
        onConfirm={() => { void withdraw(); }}
        onCancel={() => setWithdrawOpen(false)}
      />
    </>
  );
}
