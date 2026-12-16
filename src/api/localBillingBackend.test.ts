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

const build = vi.hoisted(() => ({ devTools: true, internalAlpha: false }));
vi.mock('../lib/devTools', () => ({ get DEV_TOOLS() { return build.devTools; } }));
vi.mock('../lib/internalAlpha', () => ({ get INTERNAL_ALPHA() { return build.internalAlpha; } }));
vi.mock('../lib/wingmanBuild', () => ({ get WINGMAN_BUILD() { return build.devTools || build.internalAlpha; } }));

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
    expect(authFetchWithStatus).toHaveBeenLastCalledWith('/cloud/billing/config', { method: 'GET', body: undefined, signal: undefined });

    answer(200, BILLING_ME_ACTIVE);
    expect(await localBillingBackend.getMe()).toEqual({ ok: true, data: BILLING_ME_ACTIVE });
    expect(authFetchWithStatus).toHaveBeenLastCalledWith('/cloud/billing/me', { method: 'GET', body: undefined, signal: undefined });
  });

  it('sends the contract bodies with the app surface', async () => {
    answer(200, { url: 'https://checkout.stripe.com/x' });
    await localBillingBackend.checkout('pro', '2026-12-01');
    expect(authFetchWithStatus).toHaveBeenLastCalledWith('/cloud/billing/checkout', {
      method: 'POST', body: { planId: 'pro', surface: 'app', acceptedTermsVersion: '2026-12-01' }, signal: undefined,
    });

    const embed = { clientSecret: 'cs_test_secret', embedUrl: 'https://api.hellonexus.com/billing/embed' };
    answer(200, embed);
    expect(await localBillingBackend.checkoutEmbedded('pro', '2026-12-01')).toEqual({ ok: true, data: embed });
    expect(authFetchWithStatus).toHaveBeenLastCalledWith('/cloud/billing/checkout', {
      method: 'POST', body: { planId: 'pro', surface: 'app', acceptedTermsVersion: '2026-12-01', ui: 'embedded' }, signal: undefined,
    });

    answer(200, embed);
    await localBillingBackend.paymentMethodEmbedded();
    expect(authFetchWithStatus).toHaveBeenLastCalledWith('/cloud/billing/payment-method', { method: 'POST', body: { surface: 'app', ui: 'embedded' }, signal: undefined });

    answer(200, { url: 'https://billing.stripe.com/x' });
    await localBillingBackend.paymentMethod();
    expect(authFetchWithStatus).toHaveBeenLastCalledWith('/cloud/billing/payment-method', { method: 'POST', body: { surface: 'app' }, signal: undefined });

    answer(200, BILLING_ME_ACTIVE);
    await localBillingBackend.withdraw();
    expect(authFetchWithStatus).toHaveBeenLastCalledWith('/cloud/billing/withdraw', { method: 'POST', body: { confirm: true }, signal: undefined });

    answer(200, BILLING_ME_ACTIVE);
    await localBillingBackend.cancel();
    expect(authFetchWithStatus).toHaveBeenLastCalledWith('/cloud/billing/cancel', { method: 'POST', body: undefined, signal: undefined });

    answer(200, BILLING_ME_ACTIVE);
    await localBillingBackend.resume();
    expect(authFetchWithStatus).toHaveBeenLastCalledWith('/cloud/billing/resume', { method: 'POST', body: undefined, signal: undefined });
  });

  it.each([
    ['dev tools', true, false],
    ['the internal alpha flag', false, true],
  ])('asks for the in-page form in a build with %s', async (_name, devTools, internalAlpha) => {
    vi.resetModules();
    build.devTools = devTools;
    build.internalAlpha = internalAlpha;
    const { localBillingBackend: backend } = await import('./localBillingBackend');
    answer(200, { clientSecret: 'cs_test_secret', embedUrl: 'https://api.hellonexus.com/billing/embed' });
    expect((await backend.checkoutEmbedded('pro', 'v1')).ok).toBe(true);
    expect(authFetchWithStatus).toHaveBeenCalledTimes(1);
    build.devTools = true;
    build.internalAlpha = false;
  });

  it('a build with neither never asks for the in-page form: it answers unavailable itself, and the hosted calls still go out', async () => {
    vi.resetModules();
    build.devTools = false;
    build.internalAlpha = false;
    const { localBillingBackend: backend } = await import('./localBillingBackend');
    expect(await backend.checkoutEmbedded('pro', 'v1')).toEqual({ ok: false, status: 0, code: 'embedded_unavailable' });
    expect(await backend.paymentMethodEmbedded()).toEqual({ ok: false, status: 0, code: 'embedded_unavailable' });
    expect(authFetchWithStatus).not.toHaveBeenCalled();

    answer(200, { url: 'https://checkout.stripe.com/x' });
    await backend.checkout('pro', 'v1');
    expect(authFetchWithStatus).toHaveBeenLastCalledWith('/cloud/billing/checkout', {
      method: 'POST', body: { planId: 'pro', surface: 'app', acceptedTermsVersion: 'v1' }, signal: undefined,
    });
    build.devTools = true;
  });

  it('frames a form only from the cloud API, and from this machine only in a dev-tools build', async () => {
    const origins = ['https://api.hellonexus.com', 'http://localhost:3000', 'http://127.0.0.1:3000', 'http://localhost'];
    const allowedIn = async (devTools: boolean, internalAlpha: boolean) => {
      vi.resetModules();
      build.devTools = devTools;
      build.internalAlpha = internalAlpha;
      const { localBillingBackend: backend } = await import('./localBillingBackend');
      return origins.filter(origin => backend.allowsEmbedOrigin(origin));
    };
    expect(await allowedIn(false, true)).toEqual(['https://api.hellonexus.com']);
    expect(await allowedIn(false, false)).toEqual(['https://api.hellonexus.com']);
    expect(await allowedIn(true, false)).toEqual(origins);

    const { localBillingBackend: backend } = await import('./localBillingBackend');
    for (const origin of ['https://evil.example', 'https://api.hellonexus.com.evil.example', 'http://api.hellonexus.com', 'https://localhost:3000', 'http://localhost.evil.example', 'http://localhost:3000.evil.example']) {
      expect(backend.allowsEmbedOrigin(origin)).toBe(false);
    }
  });

  it('keeps the machine code of a refusal, the api\'s or the service\'s own', async () => {
    answer(400, { code: 'terms_outdated', message: 'Terms changed' });
    expect(await localBillingBackend.checkout('pro', 'v1')).toEqual({ ok: false, status: 400, code: 'terms_outdated' });
    answer(502, { code: 'offline', message: 'Could not reach the Nexus cloud.' });
    expect(await localBillingBackend.cancel()).toEqual({ ok: false, status: 502, code: 'offline' });
  });

  it('abandons a read that outlives its timeout', async () => {
    vi.useFakeTimers();
    try {
      authFetchWithStatus.mockImplementationOnce((_path: string, opts: { signal?: AbortSignal }) => new Promise((resolve) => {
        opts.signal?.addEventListener('abort', () => resolve({ response: null, status: 0 }));
      }));
      const pending = localBillingBackend.getMe({ timeoutMs: 5000 });
      await vi.advanceTimersByTimeAsync(5000);
      expect(await pending).toEqual({ ok: false, status: 0, code: null });
    } finally {
      vi.useRealTimers();
    }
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
    answer(502, { code: 'offline', message: 'Could not reach the Nexus cloud.' });
    expect(await localBillingBackend.listInvoices()).toBeNull();
  });

  it('opens Stripe pages and invoices in the system browser', () => {
    localBillingBackend.openHosted('https://checkout.stripe.com/x');
    localBillingBackend.openDocument('https://invoice.stripe.com/y');
    expect(openExternalUrl.mock.calls).toEqual([['https://checkout.stripe.com/x'], ['https://invoice.stripe.com/y']]);
  });
});
