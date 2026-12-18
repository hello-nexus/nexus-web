// Typed API client for assist.hellonexus.com. Every call carries the rep's Nexus account token and no cookies.

import { getDirectAccessToken } from '../../api/directApiBackend';
import type { ClaimGrant } from '../console/consoleApi';

const DEFAULT_API = 'https://api.hellonexus.com';

export function getAssistApiBase(): string {
  return (import.meta.env.VITE_API_URL as string | undefined) ?? DEFAULT_API;
}

export interface AssistMe {
  accountId: string;
  brandId: string;
  brandName: string;
  /** Off: the account sees only its own sessions. */
  seeAllSessions: boolean;
}

export interface AssistAuditEvent {
  seq: string;
  brandId: string;
  eventType: string;
  actorAccountId: string | null;
  targetId: string | null;
  createdAt: string;
}

export type AssistSessionHistoryStatus = 'claimed' | 'active' | 'ended';

export type AssistSessionHistoryEndReason =
  | 'customer_ended'
  | 'rep_ended'
  | 'idle'
  | 'expired'
  | 'replaced_by_new_session'
  | 'revoked';

/** Narrows endReason; older APIs omit it and newer ones may add values, so unknown values are ignored. */
export type AssistSessionHistoryEndDetail = 'declined' | 'connection_lost';

export interface AssistSessionHistoryItem {
  sessionId: string;
  brandId: string;
  status: AssistSessionHistoryStatus;
  startedAt: string;
  activatedAt: string | null;
  endedAt: string | null;
  durationSec: number;
  repAccountId: string | null;
  repDisplayName: string;
  customerPc: string;
  endReason: AssistSessionHistoryEndReason | null;
  endDetail?: AssistSessionHistoryEndDetail | null;
  auditUrl: string;
}

export interface AssistSessionHistoryPage {
  items: AssistSessionHistoryItem[];
  limit: number;
  offset: number;
  total: number;
  hasMore: boolean;
}

export interface AssistSessionAuditEntry {
  seq: string;
  eventType: string;
  actorAccountId: string | null;
  targetId: string | null;
  createdAt: string;
  details: Record<string, string | number | boolean>;
}

export interface AssistSessionAuditPage {
  sessionId: string;
  items: AssistSessionAuditEntry[];
  limit: number;
  offset: number;
  total: number;
  hasMore: boolean;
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
    method: 'GET' | 'POST',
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
    if (opts?.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    const res = await fetchImpl(`${baseUrl}${path}`, {
      method,
      headers,
      credentials: 'omit',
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

    return (await res.json()) as T;
  }

  return {
    claim(locator4: string, consoleKeySpkiDer: string): Promise<ClaimGrant> {
      return request('POST', '/assist/claims', {
        body: { locator_4: locator4, console_key_spki_der: consoleKeySpkiDer },
      });
    },

    cancelClaimedSession(sessionId: string): Promise<{ status: 'ended' }> {
      return request('POST', `/assist/sessions/${encodeURIComponent(sessionId)}/cancel`, {
        body: {},
      });
    },

    getMe(): Promise<AssistMe> {
      return request('GET', '/assist/me');
    },

    listAudit(limit = 50, beforeSeq?: string): Promise<AssistAuditEvent[]> {
      const qs = new URLSearchParams({ limit: String(limit) });
      if (beforeSeq) qs.set('beforeSeq', beforeSeq);
      return request('GET', `/assist/audit?${qs.toString()}`);
    },

    listSessionHistory(limit = 20, offset = 0): Promise<AssistSessionHistoryPage> {
      const qs = new URLSearchParams({ limit: String(limit), offset: String(offset) });
      return request('GET', `/assist/sessions/history?${qs.toString()}`);
    },

    listSessionAudit(
      sessionIdOrAuditUrl: string,
      limit = 50,
      offset = 0,
    ): Promise<AssistSessionAuditPage> {
      const safePath = /^\/assist\/sessions\/[0-9a-fA-F-]+\/audit$/.test(sessionIdOrAuditUrl)
        ? sessionIdOrAuditUrl
        : `/assist/sessions/${encodeURIComponent(sessionIdOrAuditUrl)}/audit`;
      const qs = new URLSearchParams({ limit: String(limit), offset: String(offset) });
      return request('GET', `${safePath}?${qs.toString()}`);
    },
  };
}

export type RepApiClient = ReturnType<typeof createRepApiClient>;
