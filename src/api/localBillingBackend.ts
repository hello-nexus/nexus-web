// BillingBackend for the in-app dashboard: the desktop service's
// /cloud/billing/* passthrough carries nexus-api's /billing/* subpaths and
// bodies unchanged. nexus-service holds the account tokens.

import { authFetchWithStatus } from './service';
import { openExternalUrl } from '../sandbox/ui/openExternal';
import { DEV_TOOLS } from '../lib/devTools';
import { INTERNAL_ALPHA } from '../lib/internalAlpha';
import {
  billingErrorCode,
  type BillingBackend, type BillingConfig, type BillingEmbedSession, type BillingInvoice, type BillingMe, type BillingResult, type BillingUrl,
} from './billingBackend';

async function call<T>(path: string, method: 'GET' | 'POST', body?: unknown, timeoutMs?: number): Promise<BillingResult<T>> {
  const abort = timeoutMs === undefined ? null : new AbortController();
  const timer = abort ? setTimeout(() => abort.abort(), timeoutMs) : undefined;
  try {
    const { response, status } = await authFetchWithStatus(`/cloud/billing${path}`, { method, body, signal: abort?.signal });
    if (!response) return { ok: false, status, code: null };
    let parsed: unknown = null;
    try { parsed = await response.json(); } catch { parsed = null; }
    return response.ok && parsed !== null ? { ok: true, data: parsed as T } : { ok: false, status, code: billingErrorCode(parsed) };
  } finally {
    clearTimeout(timer);
  }
}

const SURFACE = 'app';

// The service's CSP lets the dashboard frame the cloud api only in these builds, so no other build asks for
// the in-page form: it answers itself that the form is unavailable, and billing takes the browser.
const EMBEDDED = DEV_TOOLS || INTERNAL_ALPHA;
const NO_EMBED: BillingResult<never> = { ok: false, status: 0, code: 'embedded_unavailable' };

// The one origin a form is framed from. A dev-tools build may also run against a cloud API on this machine.
const CLOUD_API_ORIGIN = 'https://api.hellonexus.com';
const LOCAL_API_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

export const localBillingBackend: BillingBackend = {
  surface: SURFACE,

  getConfig: async () => {
    const res = await call<BillingConfig>('/config', 'GET');
    return res.ok ? res.data : null;
  },

  getMe: options => call<BillingMe>('/me', 'GET', undefined, options?.timeoutMs),

  checkout: (planId, acceptedTermsVersion) =>
    call<BillingUrl>('/checkout', 'POST', { planId, surface: SURFACE, acceptedTermsVersion }),

  checkoutEmbedded: async (planId, acceptedTermsVersion) => (EMBEDDED
    ? call<BillingEmbedSession>('/checkout', 'POST', { planId, surface: SURFACE, acceptedTermsVersion, ui: 'embedded' })
    : NO_EMBED),

  cancel: () => call<BillingMe>('/cancel', 'POST'),

  resume: () => call<BillingMe>('/resume', 'POST'),

  withdraw: () => call<BillingMe>('/withdraw', 'POST', { confirm: true }),

  paymentMethod: () => call<BillingUrl>('/payment-method', 'POST', { surface: SURFACE }),

  paymentMethodEmbedded: async () => (EMBEDDED
    ? call<BillingEmbedSession>('/payment-method', 'POST', { surface: SURFACE, ui: 'embedded' })
    : NO_EMBED),

  allowsEmbedOrigin: origin => origin === CLOUD_API_ORIGIN || (DEV_TOOLS && LOCAL_API_ORIGIN.test(origin)),

  listInvoices: async () => {
    const res = await call<{ invoices: BillingInvoice[] }>('/invoices', 'GET');
    return res.ok ? res.data.invoices ?? [] : null;
  },

  openHosted: (url) => { void openExternalUrl(url); },

  openDocument: (url) => { void openExternalUrl(url); },
};
