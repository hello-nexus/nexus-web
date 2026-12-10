// BillingBackend for the in-app dashboard: the desktop service's
// /cloud/billing/* passthrough carries nexus-api's /billing/* subpaths and
// bodies unchanged. nexus-service holds the account tokens.

import { authFetchWithStatus } from './service';
import { openExternalUrl } from '../sandbox/ui/openExternal';
import { noteBillingMe } from '../lib/proAccess';
import {
  billingErrorCode,
  type BillingBackend, type BillingConfig, type BillingInvoice, type BillingMe, type BillingResult, type BillingUrl,
} from './billingBackend';

async function call<T>(path: string, method: 'GET' | 'POST', body?: unknown): Promise<BillingResult<T>> {
  const { response, status } = await authFetchWithStatus(`/cloud/billing${path}`, { method, body });
  if (!response) return { ok: false, status, code: null };
  let parsed: unknown = null;
  try { parsed = await response.json(); } catch { parsed = null; }
  // The service can answer its { error: true } envelope at HTTP 200.
  const failed = !response.ok || parsed === null || (parsed as { error?: unknown }).error === true;
  return failed ? { ok: false, status, code: billingErrorCode(parsed) } : { ok: true, data: parsed as T };
}

// Every account state that comes back is recorded for the sidebar's PRO badge.
async function callMe(path: string, method: 'GET' | 'POST', body?: unknown): Promise<BillingResult<BillingMe>> {
  const res = await call<BillingMe>(path, method, body);
  if (res.ok) noteBillingMe(res.data);
  return res;
}

const SURFACE = 'app';

export const localBillingBackend: BillingBackend = {
  surface: SURFACE,

  getConfig: async () => {
    const res = await call<BillingConfig>('/config', 'GET');
    return res.ok ? res.data : null;
  },

  getMe: () => callMe('/me', 'GET'),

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
