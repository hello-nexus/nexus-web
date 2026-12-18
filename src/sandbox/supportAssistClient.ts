// Typed desktop REST client for the host-owned `ui-support-assist` element.
// Calls the local service's `/assist/*` customer routes with the normal desktop
// credential (`authFetchWithStatus`). Never
// imports assist console, crypto, or capability-table code.

import { authFetchWithStatus } from '../api/service';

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
/** `error` of a refused offer when nexus-api still holds an older code of this PC or refuses more codes for now. */
export const ASSIST_TRY_LATER_ERROR = 'assist_try_later';
/** `error` of a refused offer when nexus-api has no Remote Assist brand for the app. */
export const ASSIST_NOT_OFFERED_ERROR = 'assist_not_offered';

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

/** One past session on this PC, as the customer saw it. */
export interface AssistPastSession {
  startedAtUtcMs: number;
  durationSeconds: number;
  repDisplayName: string;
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

export async function startSupportAssistOffer(appId: string): Promise<AssistStartOfferResult> {
  const { response } = await authFetchWithStatus('/assist/offers', {
    method: 'POST',
    body: { appId },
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

export async function fetchSupportAssistHistory(signal?: AbortSignal): Promise<AssistPastSession[] | null> {
  const { response } = await authFetchWithStatus('/assist/history', { signal });
  if (!response || !response.ok) return null;
  const data = await readJson<{ sessions?: AssistPastSession[] }>(response);
  return Array.isArray(data?.sessions) ? data.sessions : null;
}
