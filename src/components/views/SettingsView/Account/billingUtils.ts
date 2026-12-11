import type {
  BillingConfigPlan, BillingInterval, BillingMe, BillingSubscriptionStatus,
} from '../../../../api/billingBackend';
import { formatDate, type DateFormat } from '../../../../lib/units';

type Translate = (key: string, params?: Record<string, string | number>) => string;

/** A price in the currency's own minor unit (cents, or whole yen), in the viewer's language. */
export function formatMoney(minorUnits: number, currency: string, locale: string): string {
  const code = currency.toUpperCase();
  try {
    const format = new Intl.NumberFormat(locale, { style: 'currency', currency: code });
    return format.format(minorUnits / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2));
  } catch {
    return `${(minorUnits / 100).toFixed(2)} ${code}`;
  }
}

/** Empty for a date the api did not send or sent unreadable. */
export function formatBillingDate(iso: string | null | undefined, dateFormat: DateFormat, locale: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return formatDate(date, dateFormat, { variant: 'year', locale, system: { year: 'numeric', month: 'short', day: 'numeric' } });
}

const PRICE_KEYS: Record<BillingInterval, string> = {
  month: 'account.billing.price.month',
  year: 'account.billing.price.year',
};

export function priceLine(t: Translate, plan: { priceCents: number; currency: string; interval: BillingInterval }, locale: string): string {
  return t(PRICE_KEYS[plan.interval] ?? PRICE_KEYS.month, { price: formatMoney(plan.priceCents, plan.currency, locale) });
}

const RENEWS_KEYS: Record<BillingInterval, string> = {
  month: 'account.billing.renews.month',
  year: 'account.billing.renews.year',
};

export const renewsKey = (interval: BillingInterval): string => RENEWS_KEYS[interval] ?? RENEWS_KEYS.month;

const CLICKWRAP_KEYS: Record<BillingInterval, string> = {
  month: 'account.billing.clickwrap.month',
  year: 'account.billing.clickwrap.year',
};

export const clickwrapKey = (interval: BillingInterval): string => CLICKWRAP_KEYS[interval] ?? CLICKWRAP_KEYS.month;

export const TERMS_URL = 'https://hellonexus.com/terms';

// The api's entitlement ids; one it adds later lists nothing until it has copy here.
const FEATURE_KEYS: Record<string, string> = {
  wingman_cloud: 'account.billing.feature.wingmanCloud',
};

/** Translation keys for the plan features this build has copy for. */
export function featureKeys(features: readonly string[]): string[] {
  return features.flatMap(id => (Object.hasOwn(FEATURE_KEYS, id) ? [FEATURE_KEYS[id]] : []));
}

const ERROR_KEYS: Record<string, string> = {
  billing_disabled: 'account.billing.error.billingDisabled',
  email_unverified: 'account.billing.error.emailUnverified',
  terms_outdated: 'account.billing.error.termsOutdated',
  plan_not_found: 'account.billing.error.planNotFound',
  already_subscribed: 'account.billing.error.alreadySubscribed',
  checkout_in_progress: 'account.billing.error.checkoutInProgress',
  no_subscription: 'account.billing.error.noSubscription',
  withdrawal_not_available: 'account.billing.error.withdrawalNotAvailable',
  // The service passthrough's own codes: no signed-in account (whatever status it rides on), and a cloud it could not reach.
  no_session: 'account.billing.error.signedOut',
  offline: 'account.billing.error.offline',
};

const UNAUTHORIZED = 401;

/** Translated copy for a failed billing call; the api's raw code or message never reaches the page. */
export function billingErrorMessage(t: Translate, failure: { status: number; code: string | null }): string {
  if (failure.code && Object.hasOwn(ERROR_KEYS, failure.code)) return t(ERROR_KEYS[failure.code]);
  if (failure.status === UNAUTHORIZED) return t('account.billing.error.signedOut');
  return t('account.error.generic');
}

export type StatusTone = 'neutral' | 'accent' | 'good' | 'warn';

const STATUS: Record<BillingSubscriptionStatus, { key: string; tone: StatusTone }> = {
  trialing: { key: 'account.billing.status.trialing', tone: 'accent' },
  active: { key: 'account.billing.status.active', tone: 'good' },
  past_due: { key: 'account.billing.status.pastDue', tone: 'warn' },
  canceled: { key: 'account.billing.status.canceled', tone: 'neutral' },
  unpaid: { key: 'account.billing.status.unpaid', tone: 'warn' },
  incomplete: { key: 'account.billing.status.incomplete', tone: 'warn' },
  incomplete_expired: { key: 'account.billing.status.expired', tone: 'neutral' },
  paused: { key: 'account.billing.status.paused', tone: 'neutral' },
};

/** Null for a status this build does not know. */
export function subscriptionStatus(status: string): { key: string; tone: StatusTone } | null {
  return Object.hasOwn(STATUS, status) ? STATUS[status as BillingSubscriptionStatus] : null;
}

const INVOICE_STATUS_KEYS: Record<string, string> = {
  paid: 'account.billing.invoices.status.paid',
  open: 'account.billing.invoices.status.open',
  void: 'account.billing.invoices.status.void',
  uncollectible: 'account.billing.invoices.status.uncollectible',
  draft: 'account.billing.invoices.status.draft',
};

export function invoiceStatusKey(status: string): string | null {
  return Object.hasOwn(INVOICE_STATUS_KEYS, status) ? INVOICE_STATUS_KEYS[status] : null;
}

// Stripe's card brand ids; the names are proper nouns and stay untranslated.
const CARD_BRANDS: Record<string, string> = {
  amex: 'American Express',
  diners: 'Diners Club',
  discover: 'Discover',
  jcb: 'JCB',
  mastercard: 'Mastercard',
  unionpay: 'UnionPay',
  visa: 'Visa',
};

/** Null for a brand with no known name; the caller then names it generically. */
export function cardBrandName(brand: string): string | null {
  const id = brand.toLowerCase();
  return Object.hasOwn(CARD_BRANDS, id) ? CARD_BRANDS[id] : null;
}

// Where Stripe serves what nexus-api hands back: Checkout, the billing portal, a hosted invoice, an invoice PDF.
const STRIPE_HOSTS: readonly string[] = ['checkout.stripe.com', 'billing.stripe.com', 'invoice.stripe.com', 'pay.stripe.com'];

/** True for an https link to one of Stripe's hosted pages. Billing follows nothing else the api returns, since the website navigates to it. */
export function isStripeUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  return parsed.protocol === 'https:' && parsed.username === '' && parsed.password === '' && STRIPE_HOSTS.includes(parsed.hostname);
}

/** Where an in-page Stripe form is framed from, and the one origin its messages are accepted from. */
export interface BillingEmbedFrame {
  src: string;
  origin: string;
}

/**
 * The frame for an embedded session, or null when what the api returned must not be framed: the page has to
 * be on an origin the backend allows (the cloud API it is configured for), over https unless that origin is
 * plain http by configuration, and carry no credentials. The session secret rides in the fragment, which is
 * never sent to a server; it carries percent signs of its own, so it is encoded whole. The frame is loaded
 * without a referrer, so this page's origin goes along as `parent` for a browser that tells the framed page
 * nothing else about who frames it; the page checks it against its own list.
 */
export function billingEmbedFrame(session: unknown, allowsOrigin: (origin: string) => boolean, parentOrigin: string): BillingEmbedFrame | null {
  if (!session || typeof session !== 'object') return null;
  const { embedUrl, clientSecret } = session as { embedUrl?: unknown; clientSecret?: unknown };
  if (typeof embedUrl !== 'string' || typeof clientSecret !== 'string' || clientSecret === '') return null;
  let parsed: URL;
  try {
    parsed = new URL(embedUrl);
  } catch {
    return null;
  }
  const web = parsed.protocol === 'https:' || parsed.protocol === 'http:';
  if (!web || parsed.username !== '' || parsed.password !== '' || !allowsOrigin(parsed.origin)) return null;
  parsed.hash = '';
  parsed.searchParams.set('parent', parentOrigin);
  return { src: `${parsed.toString()}#cs=${encodeURIComponent(clientSecret)}`, origin: parsed.origin };
}

export type BillingEmbedState = 'ready' | 'complete' | 'error';

const EMBED_STATES: readonly string[] = ['ready', 'complete', 'error'];

/**
 * What a message from nexus-api's embed page says: `ready` once the Stripe form is on screen, `complete` once
 * it has finished, `error` when it could not start. Null for anything else.
 */
export function billingEmbedState(data: unknown): BillingEmbedState | null {
  if (!data || typeof data !== 'object') return null;
  const { type, state } = data as { type?: unknown; state?: unknown };
  return type === 'nexus-billing' && typeof state === 'string' && EMBED_STATES.includes(state) ? state as BillingEmbedState : null;
}

const PAID_STATUSES: readonly string[] = ['trialing', 'active', 'past_due'];
const ENDED_STATUSES: readonly string[] = ['canceled', 'incomplete_expired'];

/** True while the account holds a subscription that is running: on trial, active or retrying a payment. */
export function hasLiveSubscription(me: BillingMe): boolean {
  return me.subscription !== null && PAID_STATUSES.includes(me.subscription.status);
}

/** What the page offers for one account state. */
export interface BillingView {
  /** The status block: a subscription row set, a complimentary period, or both. */
  showStatus: boolean;
  /** The plans the account may subscribe to; empty when it may not. */
  offers: BillingConfigPlan[];
  pastDue: boolean;
  canChangeCard: boolean;
  canCancel: boolean;
  canResume: boolean;
  /** When a new subscription's first charge waits for the complimentary period to end. */
  complimentaryUntil: string | null;
}

export function billingView(me: BillingMe, plans: readonly BillingConfigPlan[]): BillingView {
  const sub = me.subscription;
  const paid = sub !== null && PAID_STATUSES.includes(sub.status);
  return {
    showStatus: sub !== null || me.complimentary !== null,
    offers: me.canSubscribe ? [...plans] : [],
    pastDue: sub?.status === 'past_due',
    canChangeCard: sub !== null && !ENDED_STATUSES.includes(sub.status),
    canCancel: paid && !sub.cancelAtPeriodEnd,
    canResume: paid && sub.cancelAtPeriodEnd,
    complimentaryUntil: me.complimentary?.endsAt ?? null,
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * When a subscription started now is first charged: after the complimentary period when one runs (the api sets
 * the trial end to it), else after the plan's trial. Null when the charge is immediate.
 */
export function firstChargeAt(plan: BillingConfigPlan, complimentaryUntil: string | null, now: number): string | null {
  if (complimentaryUntil) return complimentaryUntil;
  return plan.trialDays > 0 ? new Date(now + plan.trialDays * DAY_MS).toISOString() : null;
}
