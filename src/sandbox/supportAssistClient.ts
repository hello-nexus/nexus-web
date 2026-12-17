// Typed desktop REST client for the host-owned `ui-support-assist` element.
// Calls the local service's `/assist/*` customer routes with the normal desktop
// credential (`authFetchWithStatus` / `fetchServiceBlobWithHeaders`). Never
// imports assist console, crypto, or capability-table code.

import { authFetchWithStatus, fetchServiceBlobWithHeaders } from '../api/service';

/** Version identifier for the PLAN 4.8 consent text sent with offers so receipts can record it. */
export const SUPPORT_ASSIST_CONSENT_VERSION = '2026-12-16-v1';

/**
 * Per-app eligibility and approval snapshot from `GET /assist/apps/{appId}/status`.
 */
export interface AssistAppEligibility {
  appId: string;
  /** Installed from Marketplace with a valid StoreSignature and matching manifest SHA-256. */
  marketplaceVerified: boolean;
  /** Signed manifest declares `capabilities["support.assist"] === true`. */
  declaresSupportAssist: boolean;
  /** User has explicitly approved `support.assist` for this app. */
  approved: boolean;
  /** nexus-api's answer for this app; `unknown` until the user approves it, because Nexus does not ask before. */
  availability: 'available' | 'not_offered' | 'unavailable' | 'unknown';
  /** Whether this PC passes the brand's proof check (SMBIOS manufacturer match at launch). */
  pcEligible?: boolean | null;
  brandId?: string | null;
  brandName?: string | null;
}

/** Fired after any call that can change the host status, so the shared status poll re-reads it now. */
export const ASSIST_STATUS_CHANGED_EVENT = 'nexus:assist-status-changed';

function notifyStatusChanged(): void {
  window.dispatchEvent(new Event(ASSIST_STATUS_CHANGED_EVENT));
}

/** `error` of a refused offer when nexus-api cannot be reached or has Remote Assist switched off. */
export const ASSIST_UNAVAILABLE_ERROR = 'assist_unavailable';

export interface AssistActionResult {
  ok: boolean;
  error?: string;
}

export interface AssistStartOfferResult {
  ok: boolean;
  localSessionId?: string;
  sessionId?: string;
  brandId?: string;
  brandName?: string;
  locator4?: string;
  displayCode?: string;
  offerTtlSeconds?: number;
  offerRemainingSeconds?: number;
  error?: string;
}

export interface AssistExtendResult {
  ok: boolean;
  pending?: boolean;
  newMaxSessionExpUnixSeconds?: number;
  remainingSessionSeconds?: number;
  error?: string;
}

export interface AssistExportActivity {
  exportId: string;
  kind: string;
  status: string;
  totalBytes: number;
  sha256Digest: string;
  startedAtUtcMs: number;
  completedAtUtcMs?: number | null;
}

export type AssistSessionState =
  | 'off'
  | 'offer_open'
  | 'awaiting_identity_approval'
  | 'active_connected'
  | 'frozen_for_resumption'
  | 'ended';

export interface AssistStatus {
  state: AssistSessionState;
  localSessionId?: string | null;
  sessionId?: string | null;
  brandId?: string | null;
  brandName?: string | null;
  displayCode?: string | null;
  offerRemainingSeconds: number;
  repDisplayName?: string | null;
  repId?: string | null;
  elapsedSeconds: number;
  remainingSessionSeconds: number;
  mode: string;
  canExtend: boolean;
  extended: boolean;
  /** Forward-compatible: whether a native extension prompt is waiting. */
  extensionPending?: boolean;
  activeExport?: AssistExportActivity | null;
  completedExports?: AssistExportActivity[] | null;
  /** The connection or extension waiting for the customer's Allow or Deny. */
  pendingApproval?: AssistPendingApproval | null;
  /** Dashboard path the rep has open, e.g. `/system/monitoring`. */
  viewingPath?: string | null;
  /** Bumps whenever either side navigates; `viewingOrigin` says which. */
  viewingSeq?: number;
  /** Bumps when the rep changes mirrored UI state; `ui` holds every key the rep changed, null meaning removed. */
  uiSeq?: number;
  ui?: Record<string, string | null>;
  viewingOrigin?: string | null;
  /** The rep's latest ping (under 4 s old): element target and offset inside it, 0..1. */
  ping?: { seq: number; target: string; x: number; y: number } | null;
}

export interface AssistPendingApproval {
  kind: 'identity' | 'extension';
  approvalId: string;
  brandName: string;
  repDisplayName: string;
  repId: string;
  extensionMinutes: number;
}

export interface AssistReceiptSummary {
  localSessionId: string;
  sessionId: string;
  isClosed: boolean;
  startedAtUtcMs: number;
  endedAtUtcMs?: number | null;
  entryCount: number;
  checkpointCount: number;
  endReason?: string | null;
  /** Forward-compatible fields (listed as service gaps). */
  repDisplayName?: string | null;
  brandName?: string | null;
  consentVersion?: string | null;
  exports?: AssistExportActivity[] | null;
}

export interface AssistReceiptList {
  receipts: AssistReceiptSummary[];
  integrityCompromised: boolean;
}

export interface AssistReceiptExport {
  blob: Blob;
  filename: string;
}

async function readJson<T>(response: Response | null): Promise<T | null> {
  if (!response) return null;
  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

export async function fetchSupportAssistEligibility(
  appId: string,
  signal?: AbortSignal,
): Promise<AssistAppEligibility | null> {
  const { response } = await authFetchWithStatus(
    `/assist/apps/${encodeURIComponent(appId)}/status`,
    { signal },
  );
  if (!response || !response.ok) return null;
  return readJson<AssistAppEligibility>(response);
}

export async function approveSupportAssistApp(appId: string): Promise<AssistActionResult> {
  const { response } = await authFetchWithStatus(
    `/assist/apps/${encodeURIComponent(appId)}/approve`,
    { method: 'POST' },
  );
  const data = await readJson<AssistActionResult>(response);
  if (response?.ok && data?.ok) return { ok: true };
  return { ok: false, error: data?.error };
}

export async function revokeSupportAssistApp(appId: string): Promise<AssistActionResult> {
  const { response } = await authFetchWithStatus(
    `/assist/apps/${encodeURIComponent(appId)}/approve`,
    { method: 'DELETE' },
  );
  const data = await readJson<AssistActionResult>(response);
  if (response?.ok && data?.ok) return { ok: true };
  return { ok: false, error: data?.error };
}

export async function startSupportAssistOffer(
  appId: string,
  consentVersion: string = SUPPORT_ASSIST_CONSENT_VERSION,
): Promise<AssistStartOfferResult> {
  const { response } = await authFetchWithStatus('/assist/offers', {
    method: 'POST',
    body: { appId, consentVersion },
  });
  const data = await readJson<AssistStartOfferResult>(response);
  if (response?.ok && data?.ok) { notifyStatusChanged(); return data; }
  return { ok: false, error: data?.error };
}

export async function cancelSupportAssistOffer(): Promise<AssistActionResult> {
  const { response } = await authFetchWithStatus('/assist/offers/cancel', {
    method: 'POST',
  });
  const data = await readJson<AssistActionResult>(response);
  if (response?.ok && data?.ok) { notifyStatusChanged(); return { ok: true }; }
  return { ok: false, error: data?.error };
}

export async function fetchSupportAssistStatus(signal?: AbortSignal): Promise<AssistStatus | null> {
  const { response } = await authFetchWithStatus('/assist/status', { signal });
  if (!response || !response.ok) return null;
  return readJson<AssistStatus>(response);
}

export async function decideSupportAssistApproval(approvalId: string, allowed: boolean): Promise<AssistActionResult> {
  const { response } = await authFetchWithStatus('/assist/approval/decide', {
    method: 'POST',
    body: { approvalId, allowed },
  });
  const data = await readJson<AssistActionResult>(response);
  if (response?.ok && data?.ok) { notifyStatusChanged(); return { ok: true }; }
  return { ok: false, error: data?.error };
}

export async function endSupportAssistSession(): Promise<AssistActionResult> {
  const { response } = await authFetchWithStatus('/assist/session/end', {
    method: 'POST',
  });
  const data = await readJson<AssistActionResult>(response);
  if (response?.ok && data?.ok) { notifyStatusChanged(); return { ok: true }; }
  return { ok: false, error: data?.error };
}

export async function extendSupportAssistSession(): Promise<AssistExtendResult> {
  const { response } = await authFetchWithStatus('/assist/session/extend', {
    method: 'POST',
  });
  const data = await readJson<AssistExtendResult>(response);
  if (response?.ok && data?.ok) { notifyStatusChanged(); return data; }
  return { ok: false, pending: false, error: data?.error };
}

export async function fetchSupportAssistReceipts(signal?: AbortSignal): Promise<AssistReceiptList | null> {
  const { response } = await authFetchWithStatus('/assist/receipts', { signal });
  if (!response || !response.ok) return null;
  const data = await readJson<AssistReceiptList>(response);
  if (!data || !Array.isArray(data.receipts)) return null;
  return data;
}

export async function exportSupportAssistReceipt(localSessionId: string): Promise<AssistReceiptExport | null> {
  const res = await fetchServiceBlobWithHeaders(
    `/assist/receipts/${encodeURIComponent(localSessionId)}/export`,
  );
  if (!res) return null;
  const cd = res.headers.get('content-disposition') ?? '';
  const match = /filename="([^"]+)"/i.exec(cd);
  const filename = match?.[1] ?? `assist-receipt-${localSessionId}.json`;
  return { blob: res.blob, filename };
}
