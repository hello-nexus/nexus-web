import { describe, expect, it } from 'vitest';
import {
  BILLING_CONFIG, BILLING_CONFIG_TRIAL, BILLING_ME_ACTIVE, BILLING_ME_CANCELED, BILLING_ME_CANCELING, BILLING_ME_COMPLIMENTARY,
  BILLING_ME_COMPLIMENTARY_SUBSCRIBED, BILLING_ME_NONE, BILLING_ME_PAST_DUE, BILLING_ME_TRIALING,
} from '../../../../api/billingMock';
import {
  billingEmbedFrame, billingEmbedState, billingErrorMessage, billingView, cardBrandName, clickwrapKey, featureKeys, firstChargeAt, formatBillingDate, formatMoney,
  hasLiveSubscription, invoiceStatusKey, isStripeUrl, priceLine, subscriptionStatus,
} from './billingUtils';

const t = (key: string, params?: Record<string, string | number>) => (params ? `${key} ${JSON.stringify(params)}` : key);
const PLANS = BILLING_CONFIG.plans;

describe('formatMoney', () => {
  it('formats cents in the given currency and language', () => {
    expect(formatMoney(999, 'usd', 'en-US')).toBe('$9.99');
    expect(formatMoney(1499, 'EUR', 'en-US')).toBe('€14.99');
  });

  it('treats a zero-decimal currency amount as whole units', () => {
    expect(formatMoney(1500, 'jpy', 'en-US')).toBe('¥1,500');
  });

  it('still shows the amount for a currency code Intl rejects', () => {
    expect(formatMoney(999, 'not-a-code', 'en-US')).toBe('9.99 NOT-A-CODE');
  });
});

describe('formatBillingDate', () => {
  it('is empty for a missing or unreadable date', () => {
    expect(formatBillingDate(null, 'system', 'en-US')).toBe('');
    expect(formatBillingDate('nope', 'system', 'en-US')).toBe('');
  });

  it('formats an ISO time with the year', () => {
    expect(formatBillingDate('2027-01-10T12:00:00Z', 'system', 'en-US')).toBe('Jan 10, 2027');
  });
});

describe('priceLine', () => {
  it('names the interval', () => {
    expect(priceLine(t, PLANS[0], 'en-US')).toBe('account.billing.price.month {"price":"$9.99"}');
    expect(priceLine(t, { ...PLANS[0], interval: 'year' }, 'en-US')).toBe('account.billing.price.year {"price":"$9.99"}');
  });
});

describe('clickwrapKey', () => {
  it('names the interval the charge recurs on', () => {
    expect(clickwrapKey('month')).toBe('account.billing.clickwrap.month');
    expect(clickwrapKey('year')).toBe('account.billing.clickwrap.year');
  });
});

describe('featureKeys', () => {
  it('lists copy for known features and drops ids this build has no copy for', () => {
    expect(featureKeys(['wingman_cloud', 'future_thing'])).toEqual(['account.billing.feature.wingmanCloud']);
    expect(featureKeys(['toString'])).toEqual([]);
  });
});

describe('billingErrorMessage', () => {
  it.each([
    ['billing_disabled', 'account.billing.error.billingDisabled'],
    ['email_unverified', 'account.billing.error.emailUnverified'],
    ['terms_outdated', 'account.billing.error.termsOutdated'],
    ['plan_not_found', 'account.billing.error.planNotFound'],
    ['already_subscribed', 'account.billing.error.alreadySubscribed'],
    ['checkout_in_progress', 'account.billing.error.checkoutInProgress'],
    ['no_subscription', 'account.billing.error.noSubscription'],
    ['withdrawal_not_available', 'account.billing.error.withdrawalNotAvailable'],
    ['offline', 'account.billing.error.offline'],
  ])('maps the contract code %s to its own message', (code, key) => {
    expect(billingErrorMessage(t, { status: 409, code })).toBe(key);
  });

  it('asks for a new sign-in on a 401 with no known code', () => {
    expect(billingErrorMessage(t, { status: 401, code: null })).toBe('account.billing.error.signedOut');
    expect(billingErrorMessage(t, { status: 401, code: 'Unauthorized' })).toBe('account.billing.error.signedOut');
    expect(billingErrorMessage(t, { status: 403, code: 'no_session' })).toBe('account.billing.error.signedOut');
    expect(billingErrorMessage(t, { status: 200, code: 'no_session' })).toBe('account.billing.error.signedOut');
    expect(billingErrorMessage(t, { status: 403, code: null })).toBe('account.error.generic');
  });

  it('never shows an unknown code or a network failure as raw text', () => {
    expect(billingErrorMessage(t, { status: 500, code: 'Could not reach the Nexus cloud.' })).toBe('account.error.generic');
    expect(billingErrorMessage(t, { status: 0, code: null })).toBe('account.error.generic');
    expect(billingErrorMessage(t, { status: 400, code: 'constructor' })).toBe('account.error.generic');
  });
});

describe('subscriptionStatus and invoiceStatusKey', () => {
  it('know every contract status and nothing else', () => {
    for (const status of ['trialing', 'active', 'past_due', 'canceled', 'unpaid', 'incomplete', 'incomplete_expired', 'paused']) {
      expect(subscriptionStatus(status)?.key).toMatch(/^account\.billing\.status\./);
    }
    expect(subscriptionStatus('something_new')).toBeNull();
    expect(invoiceStatusKey('paid')).toBe('account.billing.invoices.status.paid');
    expect(invoiceStatusKey('something_new')).toBeNull();
  });
});

describe('cardBrandName', () => {
  it('names known brands and leaves unknown ones to the caller', () => {
    expect(cardBrandName('visa')).toBe('Visa');
    expect(cardBrandName('AMEX')).toBe('American Express');
    expect(cardBrandName('unknown')).toBeNull();
  });
});

describe('isStripeUrl', () => {
  it.each([
    'https://checkout.stripe.com/c/pay/cs_test_1',
    'https://billing.stripe.com/p/session/test_1',
    'https://invoice.stripe.com/i/acct_1/test_1',
    'https://pay.stripe.com/invoice/acct_1/test_1/pdf?s=ap',
  ])('accepts the Stripe page %s', (url) => {
    expect(isStripeUrl(url)).toBe(true);
  });

  it.each([
    'https://example.com/checkout',
    'https://checkout.stripe.com.example.com/c/pay',
    'https://evil.example/?next=https://checkout.stripe.com/',
    'https://checkout.stripe.com@evil.example/',
    'https://user:pw@checkout.stripe.com/',
    'https://dashboard.stripe.com/customers/cus_1',
    'https://stripe.com/',
    'http://checkout.stripe.com/c/pay',
    'javascript:alert(1)',
    '//checkout.stripe.com/c/pay',
    '/account/billing',
    '',
  ])('refuses %s', (url) => {
    expect(isStripeUrl(url)).toBe(false);
  });

  it('refuses anything that is not a string', () => {
    expect(isStripeUrl(undefined)).toBe(false);
    expect(isStripeUrl(null)).toBe(false);
    expect(isStripeUrl({ href: 'https://checkout.stripe.com/' })).toBe(false);
  });
});

describe('billingEmbedFrame', () => {
  const API = 'https://api.hellonexus.com';
  const APP = 'https://localhost:9443';
  const session = (embedUrl: unknown, clientSecret: unknown = 'cs_test_a/b+c') => ({ embedUrl, clientSecret });
  const onlyApi = (origin: string) => origin === API;
  const framed = (value: unknown, allows: (origin: string) => boolean = onlyApi) => billingEmbedFrame(value, allows, APP);

  it('frames a page on the allowed origin: this page named as parent, the secret encoded in the fragment', () => {
    expect(framed(session(`${API}/billing/embed`))).toEqual({
      src: `${API}/billing/embed?parent=https%3A%2F%2Flocalhost%3A9443#cs=cs_test_a%2Fb%2Bc`, origin: API,
    });
    expect(framed(session(`${API}/billing/embed?m=card#old`))?.src).toBe(`${API}/billing/embed?m=card&parent=https%3A%2F%2Flocalhost%3A9443#cs=cs_test_a%2Fb%2Bc`);
  });

  it('encodes a secret that carries percent signs of its own, whole', () => {
    const secret = 'cs_test_a1%2Fb%3D_secret_x%25y';
    const src = framed(session(`${API}/billing/embed`, secret))?.src ?? '';
    expect(src.endsWith(`#cs=${encodeURIComponent(secret)}`)).toBe(true);
    expect(decodeURIComponent(new URL(src).hash.slice('#cs='.length))).toBe(secret);
  });

  it.each([
    'https://evil.example/billing/embed',
    'https://api.hellonexus.com.evil.example/billing/embed',
    'https://api.hellonexus.com:8443/billing/embed',
    'http://api.hellonexus.com/billing/embed',
    'http://localhost:3000/billing/embed',
    'http://127.0.0.1:3000/billing/embed',
  ])('frames nothing from %s when only the cloud API is allowed', (embedUrl) => {
    expect(framed(session(embedUrl))).toBeNull();
  });

  it('frames an api on this machine only where the backend allows that origin', () => {
    const withLocal = (origin: string) => origin === API || origin === 'http://localhost:3000';
    expect(framed(session('http://localhost:3000/billing/embed'), withLocal)?.origin).toBe('http://localhost:3000');
    expect(framed(session('http://localhost:3001/billing/embed'), withLocal)).toBeNull();
  });

  it.each([
    'javascript:alert(1)', 'data:text/html,x', '/billing/embed', '', 'https://user:pw@api.hellonexus.com/billing/embed', 42, null,
  ])('frames nothing for the address %s, whatever is allowed', (embedUrl) => {
    expect(framed(session(embedUrl), () => true)).toBeNull();
  });

  it('frames nothing without a session secret, or for an answer of another form', () => {
    expect(framed(session(`${API}/billing/embed`, ''))).toBeNull();
    expect(framed({ embedUrl: `${API}/billing/embed` })).toBeNull();
    expect(framed({ url: 'https://checkout.stripe.com/c/pay/x' })).toBeNull();
    expect(framed(null)).toBeNull();
    expect(framed(`${API}/billing/embed`)).toBeNull();
  });
});

describe('billingEmbedState', () => {
  it('reads the embed page\'s three messages and nothing else', () => {
    expect(billingEmbedState({ type: 'nexus-billing', state: 'complete' })).toBe('complete');
    expect(billingEmbedState({ type: 'nexus-billing', state: 'complete', extra: 1 })).toBe('complete');
    expect(billingEmbedState({ type: 'nexus-billing', state: 'ready' })).toBe('ready');
    expect(billingEmbedState({ type: 'nexus-billing', state: 'error' })).toBe('error');
    expect(billingEmbedState({ type: 'nexus-billing', state: 'paid' })).toBeNull();
    expect(billingEmbedState({ type: 'nexus-billing', state: 7 })).toBeNull();
    expect(billingEmbedState({ type: 'stripe', state: 'complete' })).toBeNull();
    expect(billingEmbedState('complete')).toBeNull();
    expect(billingEmbedState(null)).toBeNull();
  });
});

describe('hasLiveSubscription', () => {
  it('is true only for a subscription on trial, active or retrying a payment', () => {
    expect(hasLiveSubscription(BILLING_ME_ACTIVE)).toBe(true);
    expect(hasLiveSubscription(BILLING_ME_TRIALING)).toBe(true);
    expect(hasLiveSubscription(BILLING_ME_PAST_DUE)).toBe(true);
    expect(hasLiveSubscription(BILLING_ME_COMPLIMENTARY_SUBSCRIBED)).toBe(true);
    expect(hasLiveSubscription(BILLING_ME_CANCELED)).toBe(false);
    expect(hasLiveSubscription(BILLING_ME_COMPLIMENTARY)).toBe(false);
    expect(hasLiveSubscription(BILLING_ME_NONE)).toBe(false);
  });
});

describe('billingView', () => {
  it('no access: offers every plan and shows no status', () => {
    expect(billingView(BILLING_ME_NONE, PLANS)).toEqual({
      showStatus: false, offers: PLANS, pastDue: false, canChangeCard: false, canCancel: false, canResume: false, complimentaryUntil: null,
    });
  });

  it('complimentary: shows the status and still offers the plan, with the complimentary end as the first charge', () => {
    const view = billingView(BILLING_ME_COMPLIMENTARY, PLANS);
    expect(view.showStatus).toBe(true);
    expect(view.offers).toEqual(PLANS);
    expect(view.complimentaryUntil).toBe('2027-03-01T00:00:00Z');
    expect(view.canCancel).toBe(false);
  });

  it('subscribed: can cancel and change the card, offers nothing', () => {
    expect(billingView(BILLING_ME_ACTIVE, PLANS)).toEqual({
      showStatus: true, offers: [], pastDue: false, canChangeCard: true, canCancel: true, canResume: false, complimentaryUntil: null,
    });
    expect(billingView(BILLING_ME_TRIALING, PLANS).canCancel).toBe(true);
  });

  it('past due: flags it and keeps the card change', () => {
    const view = billingView(BILLING_ME_PAST_DUE, PLANS);
    expect(view.pastDue).toBe(true);
    expect(view.canChangeCard).toBe(true);
    expect(view.canCancel).toBe(true);
  });

  it('set to cancel at the period end: offers resume in place of cancel', () => {
    const view = billingView(BILLING_ME_CANCELING, PLANS);
    expect(view.canResume).toBe(true);
    expect(view.canCancel).toBe(false);
  });

  it('subscribed during a complimentary period (access is the paid one): both shown, nothing offered', () => {
    expect(BILLING_ME_COMPLIMENTARY_SUBSCRIBED.access).toBe('subscription');
    const view = billingView(BILLING_ME_COMPLIMENTARY_SUBSCRIBED, PLANS);
    expect(view.complimentaryUntil).toBe('2027-03-01T00:00:00Z');
    expect(view.showStatus).toBe(true);
    expect(view.offers).toEqual([]);
    expect(view.canCancel).toBe(true);
  });

  it('a canceled subscription: status stays, no card or cancel actions, the plan is offered again', () => {
    const view = billingView(BILLING_ME_CANCELED, PLANS);
    expect(view).toMatchObject({ showStatus: true, canChangeCard: false, canCancel: false, canResume: false });
    expect(view.offers).toEqual(PLANS);
  });
});

describe('firstChargeAt', () => {
  const now = Date.parse('2026-12-10T00:00:00Z');

  it('is immediate for a plan with no trial', () => {
    expect(firstChargeAt(PLANS[0], null, now)).toBeNull();
  });

  it('follows the trial length', () => {
    expect(firstChargeAt(BILLING_CONFIG_TRIAL.plans[0], null, now)).toBe('2026-12-17T00:00:00.000Z');
  });

  it('waits for the complimentary period, whatever the trial says', () => {
    expect(firstChargeAt(BILLING_CONFIG_TRIAL.plans[0], '2027-03-01T00:00:00Z', now)).toBe('2027-03-01T00:00:00Z');
  });
});
