// BillingBackend for the in-app dashboard: the desktop service's
// /cloud/billing/* passthrough carries nexus-api's /billing/* subpaths and
// bodies unchanged. nexus-service holds the account tokens.

import { authFetchWithStatus } from './service';
import { openExternalUrl } from '../sandbox/ui/openExternal';
import { billingEpoch, noteBillingMe } from '../lib/proAccess';
import {
  billingErrorCode,
  type BillingBackend, type BillingConfig, type BillingInvoice, type BillingMe, type BillingResult, type BillingUrl,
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

// Every account state that comes back is recorded for the sidebar's PRO badge, unless the account signed out
// or switched while the call was in flight.
async function callMe(path: string, method: 'GET' | 'POST', body?: unknown, timeoutMs?: number): Promise<BillingResult<BillingMe>> {
  const startedIn = billingEpoch();
  const res = await call<BillingMe>(path, method, body, timeoutMs);
  if (res.ok) noteBillingMe(res.data, startedIn);
  return res;
}

const SURFACE = 'app';

export const localBillingBackend: BillingBackend = {
  surface: SURFACE,

  getConfig: async () => {
    const res = await call<BillingConfig>('/config', 'GET');
    return res.ok ? res.data : null;
  },

  getMe: options => callMe('/me', 'GET', undefined, options?.timeoutMs),

  checkout: (planId, acceptedTermsVersion) =>
    call<BillingUrl>('/checkout', 'POST', { planId, surface: SURFACE, acceptedTermsVersion }),

  cancel: () => callMe('/cancel', 'POST'),

  resume: () => callMe('/resume', 'POST'),

  withdraw: () => callMe('/withdraw', 'POST', { confirm: true }),

  paymentMethod: () => call<BillingUrl>('/payment-method', 'POST', { surface: SURFACE }),

  listInvoices: async () => {
    const res = await call<{ invoices: BillingInvoice[] }>('/invoices', 'GET');
    return res.ok ? res.data.invoices ?? [] : null;
  },

  openHosted: (url) => { void openExternalUrl(url); },

  openDocument: (url) => { void openExternalUrl(url); },
};
