// Typed API client for assist.hellonexus.com (AssistController).
// Uses the rep's Nexus account Bearer JWT + HttpOnly nexus_assist_session cookie
// (credentials: 'include') + X-Nexus-Assist: 1 CSRF header on mutations.

import { getDirectAccessToken } from '../../api/directApiBackend';
import { computeTabCode } from '../crypto/transcript';
import { hexToBytes, isCanonicalHex64, isLocator4 } from '../shared/encoding';

const DEFAULT_API = 'https://api.hellonexus.com';

export function getAssistApiBase(): string {
  return (import.meta.env.VITE_API_URL as string | undefined) ?? DEFAULT_API;
}

export const ASSIST_CSRF_HEADER = 'X-Nexus-Assist';
export const ASSIST_CSRF_HEADER_VALUE = '1';

export type AssistRepRole = 'owner' | 'admin' | 'supervisor' | 'specialist' | 'auditor';
export type AssistRepStatus = 'invited' | 'approved' | 'suspended';
export type AssistDeviceEnrollmentStatus =
  | 'active'
  | 'pending_conflict_approval'
  | 'blocked'
  | 'rejected'
  | 'superseded'
  | 'retired';

export interface AssistBrand {
  id: string;
  displayName: string;
  status: 'active' | 'suspended';
  allowedEmailDomains: string[];
  createdAt: string;
  updatedAt: string;
}

export interface AssistMe {
  accountId: string;
  brandId: string;
  brandName: string;
  role: AssistRepRole;
  isBrandAdmin: boolean;
}

export interface AssistRepMembership {
  id: string;
  accountId: string;
  brandId: string;
  role: AssistRepRole;
  status: AssistRepStatus;
  invitedByAccountId: string | null;
  approvedByAccountId: string | null;
  approvedAt: string | null;
  suspendedAt: string | null;
  suspendedReason: string | null;
  claimLockedUntil: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InviteRepResult {
  membership: AssistRepMembership;
  enrollmentToken: string;
  enrollmentExpiresAt: string;
}

export interface EnrollmentLinkResult {
  membershipId: string;
  enrollmentToken: string;
  enrollmentExpiresAt: string;
}

export interface AssistDevice {
  id: string;
  brandId: string;
  deviceKeyFp: string;
  bindingGeneration: number;
  proofLevel: number;
  smbiosManufacturer: string;
  smbiosModel: string;
  smbiosSerial: string | null;
  serialProof: 'self_reported' | 'attested';
  enrollmentStatus: AssistDeviceEnrollmentStatus;
  conflictWithDeviceId: string | null;
  approvedByAccountId: string | null;
  approvedAt: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface AssistAuditEvent {
  id: string;
  brandId: string;
  seq: string;
  eventType: string;
  actorAccountId: string | null;
  targetId: string | null;
  payload: Record<string, unknown>;
  prevHash: string;
  entryHash: string;
  createdAt: string;
}

export interface AuditChainVerification {
  valid: boolean;
  checkedCount: number;
  headSeq: string | null;
  headHash: string | null;
  brokenAtSeq?: string;
  reason?: string;
}

export interface BeginClaimChallengeResponse {
  challenge_id: string;
  locator_4: string;
  brand_name: string;
  console_key_fp: string;
  tab_code: string;
}

export interface VerifyClaimAssertionResponse {
  status: 'claimed';
  session_id: string;
  locator_4: string;
  brand_id: string;
  expires_at: number;
}

export class RepApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'RepApiError';
    this.status = status;
    this.code = code;
  }
}

export interface RepApiClientDeps {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  getToken?: () => Promise<string | null>;
}

export function createRepApiClient(deps: RepApiClientDeps = {}) {
  const baseUrl = (deps.baseUrl ?? getAssistApiBase()).replace(/\/+$/, '');
  const fetchImpl = deps.fetchImpl ?? fetch;
  const getToken = deps.getToken ?? getDirectAccessToken;

  async function request<T>(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    opts?: { body?: unknown },
  ): Promise<T> {
    const token = await getToken();
    if (!token) {
      throw new RepApiError(401, 'Not signed in');
    }
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
    };
    if (method !== 'GET') {
      headers[ASSIST_CSRF_HEADER] = ASSIST_CSRF_HEADER_VALUE;
    }
    if (opts?.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    const res = await fetchImpl(`${baseUrl}${path}`, {
      method,
      headers,
      credentials: 'include',
      cache: 'no-store',
      body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });

    if (!res.ok) {
      let msg = `Request failed (HTTP ${res.status})`;
      let code: string | undefined;
      try {
        const errBody = (await res.json()) as { message?: string | string[]; code?: string };
        const rawMsg = Array.isArray(errBody.message) ? errBody.message[0] : errBody.message;
        if (typeof rawMsg === 'string' && rawMsg.length > 0) msg = rawMsg;
        if (typeof errBody.code === 'string') code = errBody.code;
      } catch {
        // Ignore JSON parse failure on non-JSON error body.
      }
      throw new RepApiError(res.status, msg, code);
    }

    if (res.status === 204) {
      return undefined as T;
    }
    return (await res.json()) as T;
  }

  return {
    // --- Claim Ceremony (Spec Section 3.4 step 2) ---
    async beginClaimChallenge(
      locator4: string,
      bindId: string,
    ): Promise<BeginClaimChallengeResponse & { local_tab_code: string }> {
      const cleanLocator = locator4.trim();
      const cleanBindId = bindId.trim();
      if (!isLocator4(cleanLocator)) {
        throw new RepApiError(400, 'Locator must be 4 digits');
      }
      if (!cleanBindId) {
        throw new RepApiError(400, 'bind_id is required');
      }
      const resp = await request<BeginClaimChallengeResponse>(
        'POST',
        '/assist/claims/challenge',
        { body: { locator_4: cleanLocator, bind_id: cleanBindId } },
      );
      if (!isCanonicalHex64(resp.console_key_fp)) {
        throw new RepApiError(502, 'Invalid console_key_fp from server');
      }
      if (resp.locator_4 !== cleanLocator) {
        throw new RepApiError(
          409,
          'locator_4 mismatch between entered value and server response',
          'locator_4_mismatch',
        );
      }
      // Spec Section 3.4 step 2: assist.hellonexus.com MUST recompute tab_code
      // locally from (entered bind_id, returned console_key_fp) and verify it
      // equals server-returned tab_code BEFORE claiming.
      const localTabCode = await computeTabCode(cleanBindId, hexToBytes(resp.console_key_fp));
      if (localTabCode !== resp.tab_code) {
        throw new RepApiError(
          409,
          'tab_code mismatch between local computation and server response',
          'tab_code_mismatch',
        );
      }
      return { ...resp, local_tab_code: localTabCode };
    },

    verifyClaim(challengeId: string): Promise<VerifyClaimAssertionResponse> {
      return request('POST', '/assist/claims/verify', {
        body: { challenge_id: challengeId },
      });
    },

    // The API's rep routes need the assist session cookie; signing in is enough to open it.
    startAssistSession(): Promise<{ kind: 'session'; sessionId: string; expiresAt: string }> {
      return request('POST', '/assist/passkeys/session/start', { body: {} });
    },

    logoutAssistSession(): Promise<{ ok?: boolean }> {
      return request('POST', '/assist/passkeys/session/logout', { body: {} });
    },

    cancelClaimedSession(sessionId: string): Promise<{ status: 'ended' }> {
      return request('POST', `/assist/sessions/${encodeURIComponent(sessionId)}/cancel`, {
        body: {},
      });
    },

    async revokeSession(sessionId: string, reason?: string): Promise<{ status: 'ended' }> {
      const normalizedReason = reason?.trim() || 'supervisor_revoked';
      return request('POST', `/assist/sessions/${encodeURIComponent(sessionId)}/revoke`, {
        body: { reason: normalizedReason },
      });
    },

    // --- Brand & Admin Management ---
    getMe(): Promise<AssistMe> {
      return request('GET', '/assist/me');
    },

    getBrand(): Promise<AssistBrand> {
      return request('GET', '/assist/brand');
    },

    listReps(limit = 50, offset = 0): Promise<AssistRepMembership[]> {
      return request('GET', `/assist/reps?limit=${limit}&offset=${offset}`);
    },

    async inviteRep(accountId: string, role: AssistRepRole): Promise<InviteRepResult> {
      return request('POST', '/assist/reps/invite', {
        body: { accountId, role },
      });
    },

    async issueEnrollmentLink(membershipId: string): Promise<EnrollmentLinkResult> {
      return request('POST', `/assist/reps/${encodeURIComponent(membershipId)}/enrollment-link`, {
        body: {},
      });
    },

    async approveRep(membershipId: string): Promise<AssistRepMembership> {
      return request('POST', `/assist/reps/${encodeURIComponent(membershipId)}/approve`, {
        body: {},
      });
    },

    async suspendRep(membershipId: string, reason?: string): Promise<AssistRepMembership> {
      const trimmedReason = reason?.trim() || null;
      return request('POST', `/assist/reps/${encodeURIComponent(membershipId)}/suspend`, {
        body: trimmedReason ? { reason: trimmedReason } : {},
      });
    },

    listDevices(
      status?: AssistDeviceEnrollmentStatus,
      limit = 50,
      offset = 0,
    ): Promise<AssistDevice[]> {
      const qs = new URLSearchParams({ limit: String(limit), offset: String(offset) });
      if (status) qs.set('status', status);
      return request('GET', `/assist/devices?${qs.toString()}`);
    },

    getDevice(deviceId: string): Promise<AssistDevice> {
      return request('GET', `/assist/devices/${encodeURIComponent(deviceId)}`);
    },

    async approveDeviceConflict(deviceId: string): Promise<AssistDevice> {
      return request('POST', `/assist/devices/${encodeURIComponent(deviceId)}/approve-conflict`, {
        body: {},
      });
    },

    async rejectDeviceConflict(deviceId: string): Promise<AssistDevice> {
      return request('POST', `/assist/devices/${encodeURIComponent(deviceId)}/reject-conflict`, {
        body: {},
      });
    },

    async blockDevice(deviceId: string): Promise<AssistDevice> {
      return request('POST', `/assist/devices/${encodeURIComponent(deviceId)}/block`, {
        body: {},
      });
    },

    listAudit(limit = 50, beforeSeq?: string): Promise<AssistAuditEvent[]> {
      const qs = new URLSearchParams({ limit: String(limit) });
      if (beforeSeq) qs.set('beforeSeq', beforeSeq);
      return request('GET', `/assist/audit?${qs.toString()}`);
    },

    verifyAudit(): Promise<AuditChainVerification> {
      return request('GET', '/assist/audit/verify');
    },
  };
}

export type RepApiClient = ReturnType<typeof createRepApiClient>;
