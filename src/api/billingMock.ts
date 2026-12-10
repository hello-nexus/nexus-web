// Contract-shaped fixtures for the /billing/* routes, one per state the
// Billing UI renders. Tests and render harnesses only; never imported by
// shipped code.

import type { BillingConfig, BillingInvoice, BillingMe, BillingPlan } from './billingBackend';

const PLAN: BillingPlan = { id: 'pro', name: 'Nexus Pro', priceCents: 999, currency: 'usd', interval: 'month' };

export const BILLING_CONFIG: BillingConfig = {
  enabled: true,
  termsVersion: '2026-12-01',
  plans: [{ ...PLAN, features: ['wingman_cloud'], trialDays: 0 }],
};

export const BILLING_CONFIG_TRIAL: BillingConfig = {
  ...BILLING_CONFIG,
  plans: [{ ...PLAN, features: ['wingman_cloud'], trialDays: 7 }],
};

export const BILLING_CONFIG_DISABLED: BillingConfig = { enabled: false, termsVersion: '', plans: [] };

export const BILLING_ME_NONE: BillingMe = {
  enabled: true,
  access: 'none',
  features: [],
  plan: null,
  subscription: null,
  complimentary: null,
  wingmanCloud: null,
  canSubscribe: true,
  withdrawal: null,
};

export const BILLING_ME_COMPLIMENTARY: BillingMe = {
  ...BILLING_ME_NONE,
  access: 'complimentary',
  features: ['wingman_cloud'],
  plan: PLAN,
  complimentary: { endsAt: '2027-03-01T00:00:00Z' },
  wingmanCloud: { usedPercent: 12, resetsAt: '2027-01-09T00:00:00Z', exhausted: false },
};

export const BILLING_ME_ACTIVE: BillingMe = {
  enabled: true,
  access: 'subscription',
  features: ['wingman_cloud'],
  plan: PLAN,
  subscription: {
    status: 'active',
    currentPeriodEnd: '2027-01-10T00:00:00Z',
    cancelAtPeriodEnd: false,
    trialEnd: null,
    nextCharge: { amountCents: 999, currency: 'usd', at: '2027-01-10T00:00:00Z' },
    paymentMethod: { brand: 'visa', last4: '4242' },
  },
  complimentary: null,
  wingmanCloud: { usedPercent: 42, resetsAt: '2027-01-10T00:00:00Z', exhausted: false },
  canSubscribe: false,
  withdrawal: null,
};

const ACTIVE_SUBSCRIPTION = BILLING_ME_ACTIVE.subscription!;

export const BILLING_ME_TRIALING: BillingMe = {
  ...BILLING_ME_ACTIVE,
  subscription: { ...ACTIVE_SUBSCRIPTION, status: 'trialing', trialEnd: '2026-12-17T00:00:00Z', currentPeriodEnd: '2026-12-17T00:00:00Z', nextCharge: { amountCents: 999, currency: 'usd', at: '2026-12-17T00:00:00Z' } },
};

export const BILLING_ME_PAST_DUE: BillingMe = {
  ...BILLING_ME_ACTIVE,
  subscription: { ...ACTIVE_SUBSCRIPTION, status: 'past_due' },
};

export const BILLING_ME_CANCELING: BillingMe = {
  ...BILLING_ME_ACTIVE,
  subscription: { ...ACTIVE_SUBSCRIPTION, cancelAtPeriodEnd: true, nextCharge: null },
};

export const BILLING_ME_WITHDRAWABLE: BillingMe = {
  ...BILLING_ME_ACTIVE,
  withdrawal: { deadline: '2026-12-24T00:00:00Z' },
};

export const BILLING_ME_EXHAUSTED: BillingMe = {
  ...BILLING_ME_ACTIVE,
  wingmanCloud: { usedPercent: 100, resetsAt: '2027-01-10T00:00:00Z', exhausted: true },
};

/** Subscribed while a complimentary period still runs: the paid subscription decides the access, and the first charge waits for the period's end. */
export const BILLING_ME_COMPLIMENTARY_SUBSCRIBED: BillingMe = {
  ...BILLING_ME_COMPLIMENTARY,
  access: 'subscription',
  canSubscribe: false,
  subscription: {
    ...ACTIVE_SUBSCRIPTION,
    status: 'trialing',
    trialEnd: '2027-03-01T00:00:00Z',
    currentPeriodEnd: '2027-03-01T00:00:00Z',
    nextCharge: { amountCents: 999, currency: 'usd', at: '2027-03-01T00:00:00Z' },
  },
};

export const BILLING_ME_CANCELED: BillingMe = {
  ...BILLING_ME_NONE,
  plan: PLAN,
  subscription: { ...ACTIVE_SUBSCRIPTION, status: 'canceled', nextCharge: null },
};

export const BILLING_INVOICES: BillingInvoice[] = [
  { id: 'in_2', number: 'NX-0002', createdAt: '2026-12-10T00:00:00Z', totalCents: 999, currency: 'usd', status: 'paid', hostedUrl: 'https://invoice.stripe.com/i/in_2', pdfUrl: 'https://pay.stripe.com/invoice/in_2/pdf' },
  { id: 'in_1', number: null, createdAt: '2026-11-10T00:00:00Z', totalCents: 999, currency: 'usd', status: 'open', hostedUrl: 'https://invoice.stripe.com/i/in_1', pdfUrl: null },
];
