// Cookieless Rep Console API client (assist-console.hellonexus.com).
// Every fetch uses credentials: 'omit' and cache: 'no-store' (Spec Section 5.1).

import {
  base64UrlToBytes,
  isCanonicalHex40,
  isCanonicalHex64,
  isCanonicalUuid,
  isLocator4,
  sanitizeDisplayText,
} from '../shared/encoding';
import { parseEnvelope, requireNonEmptyString, requireSafeInt } from '../shared/envelope';
import {
  buildConsoleEndSigMessage,
  buildLeaseRenewSigMessage,
  type ConsoleKeyHandle,
} from './consoleCrypto';

const DEFAULT_API = 'https://api.hellonexus.com';
const MAX_CLAIM_RTT_SEC = 15;
const MAX_LEASE_LIFETIME_SEC = 180;
const MAX_CLOCK_SKEW_SEC = 30;
/** Longest session the PC, the relay and the API allow. */
export const HARD_SESSION_CAP_SEC = 7200;

export function getConsoleApiBase(): string {
  return (import.meta.env.VITE_API_URL as string | undefined) ?? DEFAULT_API;
}

/** nexus-api's answer to the rep page's claim, handed to the console frame. */
export interface ClaimGrant {
  rep_credential: string;
  lease: string;
  session_id: string;
  brand_id: string;
  locator_4: string;
  device_key_fp: string;
  console_key_fp: string;
  rid_rest: string;
  rid_live: string;
  relay_url: string;
  web_commit: string;
  reported_model: string;
  server_time: number;
  next_renew_challenge: string;
}

export interface VerifiedRepCredentialPayload {
  v: 3;
  session_id: string;
  brand_id: string;
  brand_name: string;
  rep_id: string;
  rep_display_name: string;
  device_key_fp: string;
  console_key_fp: string;
  web_commit: string;
  auth_method: 'webauthn_passkey';
  auth_time: number;
  iat: number;
  exp: number;
}

export interface VerifiedLeasePayload {
  v: 3;
  session_id: string;
  brand_id: string;
  rep_id: string;
  device_key_fp: string;
  console_key_fp: string;
  rid_rest: string;
  rid_live: string;
  max_bytes: number;
  seq: number;
  iat: number;
  exp: number;
  max_session_exp: number;
}

export interface VerifiedClaimGrant {
  response: ClaimGrant;
  repCredentialEnvelope: Uint8Array<ArrayBuffer>;
  leaseEnvelope: Uint8Array<ArrayBuffer>;
  repCredential: VerifiedRepCredentialPayload;
  lease: VerifiedLeasePayload;
  brandName: string;
  reportedModelSanitized: string;
  estimatedServerNowSec: number;
  monoReqStartSec: number;
}

export interface LeaseRenewChallengeResponse {
  renew_challenge: string;
  lease_seq: number;
  expires_at: number;
}

export interface LeaseRenewResponse {
  lease: string;
  seq: number;
  iat: number;
  exp: number;
  max_session_exp: number;
  server_time: number;
  next_renew_challenge: string;
}

export type ConsoleEndReason = 'rep_end' | 'console_error';

export class ConsoleApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ConsoleApiError';
    this.status = status;
  }
}

export interface ConsoleApiClientDeps {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

export function nowMonoSec(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now() / 1000;
  }
  return Date.now() / 1000;
}

export function createConsoleApiClient(deps: ConsoleApiClientDeps = {}) {
  const baseUrl = (deps.baseUrl ?? getConsoleApiBase()).replace(/\/+$/, '');
  const fetchImpl = deps.fetchImpl ?? fetch;

  async function postJson<T>(path: string, body?: unknown): Promise<T> {
    const res = await fetchImpl(`${baseUrl}${path}`, {
      method: 'POST',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      credentials: 'omit',
      cache: 'no-store',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      let msg = `Console API error (HTTP ${res.status})`;
      try {
        const errBody = (await res.json()) as { message?: string | string[] };
        const raw = Array.isArray(errBody.message) ? errBody.message[0] : errBody.message;
        if (typeof raw === 'string' && raw.length > 0) msg = raw;
      } catch {
        // Ignore non-JSON error body.
      }
      throw new ConsoleApiError(res.status, msg);
    }
    return (await res.json()) as T;
  }

  return {
    async fetchLeaseRenewChallenge(sessionId: string): Promise<LeaseRenewChallengeResponse> {
      return postJson(`/assist/sessions/${encodeURIComponent(sessionId)}/lease/challenge`);
    },

    async renewLease(
      kCon: ConsoleKeyHandle,
      sessionId: string,
      nextSeq: number,
      renewChallenge: string,
    ): Promise<LeaseRenewResponse> {
      if (!Number.isSafeInteger(nextSeq) || nextSeq < 2) {
        throw new Error('next_seq must be a safe integer >= 2');
      }
      const challengeBytes = base64UrlToBytes(renewChallenge, 'renew_challenge');
      const sigMsg = buildLeaseRenewSigMessage({
        sessionId,
        nextSeq,
        renewChallenge: challengeBytes,
      });
      const renewSig = await kCon.signBase64Url(sigMsg);
      return postJson<LeaseRenewResponse>(
        `/assist/sessions/${encodeURIComponent(sessionId)}/lease/renew`,
        {
          next_seq: nextSeq,
          renew_challenge: renewChallenge,
          renew_sig: renewSig,
        },
      );
    },

    async fetchConsoleEndChallenge(
      sessionId: string,
    ): Promise<{ end_challenge: string; expires_at: number }> {
      return postJson(`/assist/sessions/${encodeURIComponent(sessionId)}/end/console/challenge`);
    },

    async endSession(
      kCon: ConsoleKeyHandle,
      sessionId: string,
      endReason: ConsoleEndReason,
    ): Promise<{ status: 'ended' }> {
      const { end_challenge } = await this.fetchConsoleEndChallenge(sessionId);
      const challengeBytes = base64UrlToBytes(end_challenge, 'end_challenge');
      const sigMsg = buildConsoleEndSigMessage({
        sessionId,
        consoleKeyFpBytes: kCon.fpBytes,
        endReason,
        endChallenge: challengeBytes,
      });
      const consoleEndSig = await kCon.signBase64Url(sigMsg);
      return postJson<{ status: 'ended' }>(
        `/assist/sessions/${encodeURIComponent(sessionId)}/end/console`,
        {
          end_reason: endReason,
          end_challenge,
          console_end_sig: consoleEndSig,
        },
      );
    },
  };
}

export type ConsoleApiClient = ReturnType<typeof createConsoleApiClient>;

function parseRepCredPayload(p: Record<string, unknown>): VerifiedRepCredentialPayload {
  const v = requireSafeInt(p.v, 'rep_cred.v');
  if (v !== 3) throw new Error('rep_cred.v must equal 3');
  const sessionId = requireNonEmptyString(p.session_id, 'rep_cred.session_id', 64);
  if (!isCanonicalUuid(sessionId)) throw new Error('rep_cred.session_id must be canonical UUID');
  const brandId = requireNonEmptyString(p.brand_id, 'rep_cred.brand_id', 64);
  const brandName = requireNonEmptyString(p.brand_name, 'rep_cred.brand_name', 64);
  const repId = requireNonEmptyString(p.rep_id, 'rep_cred.rep_id', 64);
  const repDisplayName = requireNonEmptyString(p.rep_display_name, 'rep_cred.rep_display_name', 64);
  const deviceKeyFp = requireNonEmptyString(p.device_key_fp, 'rep_cred.device_key_fp', 64);
  const consoleKeyFp = requireNonEmptyString(p.console_key_fp, 'rep_cred.console_key_fp', 64);
  const webCommit = requireNonEmptyString(p.web_commit, 'rep_cred.web_commit', 40);
  if (!isCanonicalHex64(deviceKeyFp) || !isCanonicalHex64(consoleKeyFp)) {
    throw new Error('rep_cred key fingerprints must be 64-char lowercase hex');
  }
  if (!isCanonicalHex40(webCommit)) {
    throw new Error('rep_cred.web_commit must be 40-char lowercase hex');
  }
  if (p.auth_method !== 'webauthn_passkey') {
    throw new Error('rep_cred.auth_method must equal webauthn_passkey');
  }
  const authTime = requireSafeInt(p.auth_time, 'rep_cred.auth_time');
  const iat = requireSafeInt(p.iat, 'rep_cred.iat');
  const exp = requireSafeInt(p.exp, 'rep_cred.exp');
  const authDelta = iat - authTime;
  if (authDelta < 0 || authDelta > 60) {
    throw new Error('rep_cred.auth_time must satisfy 0 <= iat - auth_time <= 60');
  }
  return {
    v: 3,
    session_id: sessionId,
    brand_id: brandId,
    brand_name: brandName,
    rep_id: repId,
    rep_display_name: repDisplayName,
    device_key_fp: deviceKeyFp,
    console_key_fp: consoleKeyFp,
    web_commit: webCommit,
    auth_method: 'webauthn_passkey',
    auth_time: authTime,
    iat,
    exp,
  };
}

function parseLeasePayload(p: Record<string, unknown>): VerifiedLeasePayload {
  const v = requireSafeInt(p.v, 'lease.v');
  if (v !== 3) throw new Error('lease.v must equal 3');
  const sessionId = requireNonEmptyString(p.session_id, 'lease.session_id', 64);
  if (!isCanonicalUuid(sessionId)) throw new Error('lease.session_id must be canonical UUID');
  const brandId = requireNonEmptyString(p.brand_id, 'lease.brand_id', 64);
  const repId = requireNonEmptyString(p.rep_id, 'lease.rep_id', 64);
  const deviceKeyFp = requireNonEmptyString(p.device_key_fp, 'lease.device_key_fp', 64);
  const consoleKeyFp = requireNonEmptyString(p.console_key_fp, 'lease.console_key_fp', 64);
  if (!isCanonicalHex64(deviceKeyFp) || !isCanonicalHex64(consoleKeyFp)) {
    throw new Error('lease key fingerprints must be 64-char lowercase hex');
  }
  const ridRest = requireNonEmptyString(p.rid_rest, 'lease.rid_rest', 32);
  const ridLive = requireNonEmptyString(p.rid_live, 'lease.rid_live', 32);
  if (base64UrlToBytes(ridRest, 'lease.rid_rest').length !== 16) {
    throw new Error('lease.rid_rest must be canonical 128-bit base64url');
  }
  if (base64UrlToBytes(ridLive, 'lease.rid_live').length !== 16) {
    throw new Error('lease.rid_live must be canonical 128-bit base64url');
  }
  const maxBytes = requireSafeInt(p.max_bytes, 'lease.max_bytes');
  if (maxBytes <= 0) throw new Error('lease.max_bytes must be a positive integer');
  const seq = requireSafeInt(p.seq, 'lease.seq');
  if (seq < 1) throw new Error('lease.seq must be >= 1');
  const iat = requireSafeInt(p.iat, 'lease.iat');
  const exp = requireSafeInt(p.exp, 'lease.exp');
  const maxSessionExp = requireSafeInt(p.max_session_exp, 'lease.max_session_exp');
  return {
    v: 3,
    session_id: sessionId,
    brand_id: brandId,
    rep_id: repId,
    device_key_fp: deviceKeyFp,
    console_key_fp: consoleKeyFp,
    rid_rest: ridRest,
    rid_live: ridLive,
    max_bytes: maxBytes,
    seq,
    iat,
    exp,
    max_session_exp: maxSessionExp,
  };
}

/** True for a wss:// support relay address without credentials, query or fragment. */
export function isSupportRelayUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return (
      u.protocol === 'wss:' &&
      u.pathname === '/ws/support' &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash
    );
  } catch {
    return false;
  }
}

/**
 * Checks that the grant, its rep credential and its lease describe one session for this console key,
 * within the allowed times (Spec Section 3.4).
 */
export function verifyClaimGrant(input: {
  grant: ClaimGrant;
  kCon: ConsoleKeyHandle;
  monoReqStartSec: number;
  monoReqEndSec: number;
}): VerifiedClaimGrant {
  const { grant, kCon, monoReqStartSec, monoReqEndSec } = input;
  const rttSec = monoReqEndSec - monoReqStartSec;
  if (!Number.isFinite(rttSec) || rttSec < 0 || rttSec > MAX_CLAIM_RTT_SEC) {
    throw new Error(`Claim RTT out of bounds (${rttSec.toFixed(2)}s > ${MAX_CLAIM_RTT_SEC}s)`);
  }
  if (!Number.isSafeInteger(grant.server_time) || grant.server_time <= 0) {
    throw new Error('Invalid server_time in claim grant');
  }
  const estimatedServerNowSec = Math.floor(grant.server_time + rttSec + 2);

  const repCredEnvelope = parseEnvelope(requireNonEmptyString(grant.rep_credential, 'rep_credential'));
  const leaseEnvelope = parseEnvelope(requireNonEmptyString(grant.lease, 'lease'));
  const repCred = parseRepCredPayload(repCredEnvelope.payload);
  const lease = parseLeasePayload(leaseEnvelope.payload);

  if (lease.seq !== 1) {
    throw new Error('Initial lease.seq must equal 1');
  }
  if (!isSupportRelayUrl(grant.relay_url)) {
    throw new Error(`relay_url "${grant.relay_url}" is not a support relay address`);
  }
  const renewChallenge = requireNonEmptyString(grant.next_renew_challenge, 'next_renew_challenge', 64);
  if (base64UrlToBytes(renewChallenge, 'next_renew_challenge').length !== 32) {
    throw new Error('next_renew_challenge must be 32 bytes');
  }

  if (repCred.session_id !== lease.session_id || lease.session_id !== grant.session_id) {
    throw new Error('session_id mismatch across rep_credential, lease, and grant');
  }
  if (repCred.brand_id !== lease.brand_id || lease.brand_id !== grant.brand_id) {
    throw new Error('brand_id mismatch across rep_credential, lease, and grant');
  }
  if (repCred.rep_id !== lease.rep_id) {
    throw new Error('rep_id mismatch between rep_credential and lease');
  }
  if (repCred.device_key_fp !== lease.device_key_fp || lease.device_key_fp !== grant.device_key_fp) {
    throw new Error('device_key_fp mismatch across rep_credential, lease, and grant');
  }
  if (
    repCred.console_key_fp !== lease.console_key_fp ||
    lease.console_key_fp !== grant.console_key_fp ||
    grant.console_key_fp !== kCon.fpHex
  ) {
    throw new Error('console_key_fp mismatch with local K_con');
  }
  if (repCred.web_commit !== grant.web_commit) {
    throw new Error('web_commit mismatch between rep_credential and grant');
  }
  if (
    lease.rid_rest !== grant.rid_rest ||
    lease.rid_live !== grant.rid_live ||
    lease.rid_rest === lease.rid_live
  ) {
    throw new Error('rid_rest / rid_live mismatch or collision');
  }
  if (!isLocator4(grant.locator_4)) {
    throw new Error('locator_4 must be 4 ASCII digits');
  }

  const checkTimeWindow = (iat: number, exp: number, label: string) => {
    const lifetime = exp - iat;
    if (lifetime <= 0 || lifetime > MAX_LEASE_LIFETIME_SEC) {
      throw new Error(`${label} lifetime out of bounds (1..180s)`);
    }
    if (iat > estimatedServerNowSec + MAX_CLOCK_SKEW_SEC) {
      throw new Error(`${label} iat is too far in the future`);
    }
    if (exp <= estimatedServerNowSec) {
      throw new Error(`${label} is already expired`);
    }
  };
  checkTimeWindow(repCred.iat, repCred.exp, 'rep_credential');
  checkTimeWindow(lease.iat, lease.exp, 'lease');

  if (lease.exp > lease.max_session_exp) {
    throw new Error('lease.exp exceeds lease.max_session_exp');
  }
  const sessionDurationSec = lease.max_session_exp - lease.iat;
  if (sessionDurationSec <= 0 || sessionDurationSec > HARD_SESSION_CAP_SEC) {
    throw new Error('lease.max_session_exp exceeds the session cap');
  }

  return {
    response: grant,
    repCredentialEnvelope: repCredEnvelope.envelopeBytes,
    leaseEnvelope: leaseEnvelope.envelopeBytes,
    repCredential: repCred,
    lease,
    brandName: sanitizeDisplayText(repCred.brand_name, 80),
    reportedModelSanitized: sanitizeDisplayText(
      typeof grant.reported_model === 'string' ? grant.reported_model : '',
      120,
    ),
    estimatedServerNowSec,
    monoReqStartSec,
  };
}
