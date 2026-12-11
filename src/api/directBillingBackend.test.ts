import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BILLING_CONFIG, BILLING_INVOICES, BILLING_ME_ACTIVE } from './billingMock';
import type { BillingBackend } from './billingBackend';

const BASE = 'https://api.hellonexus.com';
const REFRESH_KEY = 'nexus_direct_refresh_token';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const SESSION = {
  accessToken: 'access-1',
  refreshToken: 'refresh-2',
  account: { id: 'acct-1', email: 'a@example.com', emailVerified: true, username: 'alpha', isPrivate: false, avatar: null, createdAt: '2026-01-01T00:00:00.000Z' },
};

// A fresh module per test: the access token lives in module scope.
async function freshBackend(): Promise<BillingBackend> {
  vi.resetModules();
  return (await import('./directApiBackend')).directBillingBackend;
}

const fetchMock = vi.fn();

/** Answers the token refresh, then hands every other request to `handler`. */
function route(handler: (url: string, init: RequestInit) => Response) {
  fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
    if (url === `${BASE}/auth/refresh`) return json(200, SESSION);
    return handler(url, init);
  });
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(REFRESH_KEY, 'refresh-1');
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => { vi.unstubAllGlobals(); });

describe('directBillingBackend', () => {
  it('reads the config without a session', async () => {
    localStorage.clear();
    fetchMock.mockResolvedValueOnce(json(200, BILLING_CONFIG));
    const backend = await freshBackend();

    expect(await backend.getConfig()).toEqual(BILLING_CONFIG);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(`${BASE}/billing/config`);
  });

  it('reads the config as the signed-in account when there is a session', async () => {
    const seen: Array<string | undefined> = [];
    route((url, init) => {
      if (url.endsWith('/billing/config')) seen.push((init.headers as Record<string, string> | undefined)?.Authorization);
      return json(200, BILLING_CONFIG);
    });
    const backend = await freshBackend();

    expect(await backend.getConfig()).toEqual(BILLING_CONFIG);
    expect(seen).toEqual(['Bearer access-1']);
  });

  it('reads the account state with the bearer token', async () => {
    const seen: Array<{ url: string; auth: string | undefined }> = [];
    route((url, init) => {
      seen.push({ url, auth: (init.headers as Record<string, string>).Authorization });
      return json(200, BILLING_ME_ACTIVE);
    });
    const backend = await freshBackend();

    expect(await backend.getMe()).toEqual({ ok: true, data: BILLING_ME_ACTIVE });
    expect(seen).toEqual([{ url: `${BASE}/billing/me`, auth: 'Bearer access-1' }]);
  });

  it('sends the contract bodies with the web surface', async () => {
    const bodies: Record<string, unknown> = {};
    route((url, init) => {
      bodies[`${init.method} ${url.slice(BASE.length)}`] = init.body ? JSON.parse(init.body as string) : null;
      return json(200, url.endsWith('/checkout') || url.endsWith('/payment-method') ? { url: 'https://checkout.stripe.com/x' } : BILLING_ME_ACTIVE);
    });
    const backend = await freshBackend();

    await backend.checkout('pro', '2026-12-01');
    await backend.paymentMethod();
    await backend.cancel();
    await backend.resume();
    await backend.withdraw();

    expect(bodies).toEqual({
      'POST /billing/checkout': { planId: 'pro', surface: 'web', acceptedTermsVersion: '2026-12-01' },
      'POST /billing/payment-method': { surface: 'web' },
      'POST /billing/cancel': null,
      'POST /billing/resume': null,
      'POST /billing/withdraw': { confirm: true },
    });
  });

  it('asks for the in-page form with the same bodies plus the embedded mode', async () => {
    const embed = { clientSecret: 'cs_test_secret', embedUrl: `${BASE}/billing/embed` };
    const bodies: Record<string, unknown> = {};
    route((url, init) => {
      bodies[`${init.method} ${url.slice(BASE.length)}`] = init.body ? JSON.parse(init.body as string) : null;
      return json(200, embed);
    });
    const backend = await freshBackend();

    expect(await backend.checkoutEmbedded('pro', '2026-12-01')).toEqual({ ok: true, data: embed });
    expect(await backend.paymentMethodEmbedded()).toEqual({ ok: true, data: embed });
    expect(bodies).toEqual({
      'POST /billing/checkout': { planId: 'pro', surface: 'web', acceptedTermsVersion: '2026-12-01', ui: 'embedded' },
      'POST /billing/payment-method': { surface: 'web', ui: 'embedded' },
    });
  });

  it('frames a form only from the api it is configured for', async () => {
    const backend = await freshBackend();
    expect(backend.allowsEmbedOrigin(new URL(BASE).origin)).toBe(true);
    for (const origin of ['https://evil.example', `${new URL(BASE).origin}.evil.example`, 'http://localhost:3000', 'http://127.0.0.1:3000']) {
      expect(backend.allowsEmbedOrigin(origin)).toBe(new URL(BASE).origin === origin);
    }
  });

  it('keeps the api machine code of a refusal', async () => {
    route(() => json(409, { code: 'already_subscribed', message: 'Already subscribed' }));
    const backend = await freshBackend();
    expect(await backend.checkout('pro', 'v1')).toEqual({ ok: false, status: 409, code: 'already_subscribed' });
  });

  it('answers a failure with no code when there is no session', async () => {
    localStorage.clear();
    const backend = await freshBackend();
    expect(await backend.getMe()).toEqual({ ok: false, status: 0, code: null });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('lists invoices, null when the read fails', async () => {
    route(() => json(200, { invoices: BILLING_INVOICES }));
    expect(await (await freshBackend()).listInvoices()).toEqual(BILLING_INVOICES);
    route(() => json(500, { message: 'boom' }));
    expect(await (await freshBackend()).listInvoices()).toBeNull();
  });
});
