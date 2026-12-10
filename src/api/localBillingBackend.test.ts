import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BILLING_CONFIG, BILLING_INVOICES, BILLING_ME_ACTIVE } from './billingMock';

const authFetchWithStatus = vi.fn();
vi.mock('./service', () => ({
  authFetchWithStatus: (...args: unknown[]) => authFetchWithStatus(...args),
}));
const openExternalUrl = vi.fn();
vi.mock('../sandbox/ui/openExternal', () => ({
  openExternalUrl: (...args: unknown[]) => openExternalUrl(...args),
}));

const noteBillingMe = vi.fn();
vi.mock('../lib/proAccess', () => ({ noteBillingMe: (...args: unknown[]) => noteBillingMe(...args) }));

import { localBillingBackend } from './localBillingBackend';

function answer(status: number, body: unknown) {
  const response = new Response(body === undefined ? null : JSON.stringify(body), { status });
  authFetchWithStatus.mockResolvedValueOnce({ response, status });
}

beforeEach(() => { vi.clearAllMocks(); });

describe('localBillingBackend', () => {
  it('reads the config and the account through the service passthrough', async () => {
    answer(200, BILLING_CONFIG);
    expect(await localBillingBackend.getConfig()).toEqual(BILLING_CONFIG);
    expect(authFetchWithStatus).toHaveBeenLastCalledWith('/cloud/billing/config', { method: 'GET', body: undefined });

    answer(200, BILLING_ME_ACTIVE);
    expect(await localBillingBackend.getMe()).toEqual({ ok: true, data: BILLING_ME_ACTIVE });
    expect(authFetchWithStatus).toHaveBeenLastCalledWith('/cloud/billing/me', { method: 'GET', body: undefined });
  });

  it('sends the contract bodies with the app surface', async () => {
    answer(200, { url: 'https://checkout.stripe.com/x' });
    await localBillingBackend.checkout('pro', '2026-12-01');
    expect(authFetchWithStatus).toHaveBeenLastCalledWith('/cloud/billing/checkout', {
      method: 'POST', body: { planId: 'pro', surface: 'app', acceptedTermsVersion: '2026-12-01' },
    });

    answer(200, { url: 'https://billing.stripe.com/x' });
    await localBillingBackend.paymentMethod();
    expect(authFetchWithStatus).toHaveBeenLastCalledWith('/cloud/billing/payment-method', { method: 'POST', body: { surface: 'app' } });

    answer(200, BILLING_ME_ACTIVE);
    await localBillingBackend.withdraw();
    expect(authFetchWithStatus).toHaveBeenLastCalledWith('/cloud/billing/withdraw', { method: 'POST', body: { confirm: true } });

    answer(200, BILLING_ME_ACTIVE);
    await localBillingBackend.cancel();
    expect(authFetchWithStatus).toHaveBeenLastCalledWith('/cloud/billing/cancel', { method: 'POST', body: undefined });

    answer(200, BILLING_ME_ACTIVE);
    await localBillingBackend.resume();
    expect(authFetchWithStatus).toHaveBeenLastCalledWith('/cloud/billing/resume', { method: 'POST', body: undefined });
  });

  it('records every account state it reads or changes, and nothing from a failed call', async () => {
    answer(200, BILLING_ME_ACTIVE);
    await localBillingBackend.getMe();
    expect(noteBillingMe).toHaveBeenLastCalledWith(BILLING_ME_ACTIVE);

    for (const change of [localBillingBackend.cancel, localBillingBackend.resume, localBillingBackend.withdraw]) {
      noteBillingMe.mockClear();
      answer(200, BILLING_ME_ACTIVE);
      await change();
      expect(noteBillingMe).toHaveBeenCalledExactlyOnceWith(BILLING_ME_ACTIVE);
    }

    noteBillingMe.mockClear();
    answer(401, { code: 'no_session', message: 'Not logged in.' });
    expect(await localBillingBackend.getMe()).toEqual({ ok: false, status: 401, code: 'no_session' });
    answer(200, { url: 'https://checkout.stripe.com/x' });
    await localBillingBackend.checkout('pro', 'v1');
    expect(noteBillingMe).not.toHaveBeenCalled();
  });

  it('keeps the machine code the service relays as msg', async () => {
    answer(409, { error: true, msg: 'already_subscribed' });
    expect(await localBillingBackend.checkout('pro', 'v1')).toEqual({ ok: false, status: 409, code: 'already_subscribed' });
  });

  it('keeps the machine code of an api error relayed verbatim', async () => {
    answer(400, { code: 'terms_outdated', message: 'Terms changed' });
    expect(await localBillingBackend.checkout('pro', 'v1')).toEqual({ ok: false, status: 400, code: 'terms_outdated' });
  });

  it('treats an error envelope at HTTP 200 as a failure', async () => {
    answer(200, { error: true, msg: 'no_subscription' });
    expect(await localBillingBackend.cancel()).toEqual({ ok: false, status: 200, code: 'no_subscription' });
  });

  it('reports a transport failure and an unreadable body without a code', async () => {
    authFetchWithStatus.mockResolvedValueOnce({ response: null, status: 0 });
    expect(await localBillingBackend.getMe()).toEqual({ ok: false, status: 0, code: null });

    answer(200, undefined);
    expect(await localBillingBackend.getMe()).toEqual({ ok: false, status: 200, code: null });
    authFetchWithStatus.mockResolvedValueOnce({ response: null, status: 0 });
    expect(await localBillingBackend.getConfig()).toBeNull();
  });

  it('lists invoices, and tells a failed read from an empty list', async () => {
    answer(200, { invoices: BILLING_INVOICES });
    expect(await localBillingBackend.listInvoices()).toEqual(BILLING_INVOICES);
    answer(200, { invoices: [] });
    expect(await localBillingBackend.listInvoices()).toEqual([]);
    answer(502, { error: true, msg: 'Could not reach the Nexus cloud.' });
    expect(await localBillingBackend.listInvoices()).toBeNull();
  });

  it('opens Stripe pages and invoices in the system browser', () => {
    localBillingBackend.openHosted('https://checkout.stripe.com/x');
    localBillingBackend.openDocument('https://invoice.stripe.com/y');
    expect(openExternalUrl.mock.calls).toEqual([['https://checkout.stripe.com/x'], ['https://invoice.stripe.com/y']]);
  });
});
