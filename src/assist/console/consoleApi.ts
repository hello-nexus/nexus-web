// Cookieless Rep Console API client (console.assist.hellonexus.com).
// Every fetch uses credentials: 'omit' and cache: 'no-store' (Spec Sections 1.1, 3.4, 5.1).

import { computeTabCode } from '../crypto/transcript';
import {
  base64UrlToBytes,
  isCanonicalHex40,
  isCanonicalHex64,
  isCanonicalUuid,
  isLocator4,
  sanitizeDisplayText,
} from '../shared/encoding';
import {
  ASSIST_DOMAIN_SEPARATORS,
  parseAndVerifyEnvelope,
  requireNonEmptyString,
  requireSafeInt,
} from '../shared/envelope';
import {
  checkDirectoryFreshness,
  isRelayUrlAllowed,
  resolveActiveApiKey,
  verifyAllowedConsoleBundle,
  type VerifiedBrandDirectory,
} from '../shared/directory';
import {
  buildBindPollSigMessage,
  buildClaimRedeemSigMessage,
  buildConsoleBindSigMessage,
  buildConsoleEndSigMessage,
  buildLeaseRenewSigMessage,
  type ConsoleKeyHandle,
} from './consoleCrypto';

const DEFAULT_API = 'https://api.hellonexus.com';
const MAX_REDEMPTION_RTT_SEC = 15;
const MAX_LEASE_LIFETIME_SEC = 180;
const MAX_CLOCK_SKEW_SEC = 30;

export function getConsoleApiBase(): string {
  return (import.meta.env.VITE_API_URL as string | undefined) ?? DEFAULT_API;
}

export interface ConsoleBindRegistration {
  bind_id: string;
  console_key_fp: string;
  tab_code: string;
  poll_challenge: string;
  expires_at: number;
}

export type ConsoleBindPollResponse =
  | { status: 'pending'; next_poll_challenge: string }
  | { status: 'ready'; claim_redeem_code: string; redeem_challenge: string };

export interface ConsoleRedeemResponse {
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
  reported_manufacturer?: string;
  reported_model: string;
  proof_level: number;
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

export interface VerifiedRedemption {
  response: ConsoleRedeemResponse;
  repCredentialEnvelope: Uint8Array<ArrayBuffer>;
  leaseEnvelope: Uint8Array<ArrayBuffer>;
  repCredential: VerifiedRepCredentialPayload;
  lease: VerifiedLeasePayload;
  brandName: string;
  reportedManufacturerSanitized: string;
  reportedModelSanitized: string;
  bundleIntegrityDigest: string;
  estimatedServerNowSec: number;
  monoReqStartSec: number;
  monoReqEndSec: number;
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

/** A signed end request that can be fired synchronously, for the moment the page unloads. */
export interface PreparedConsoleEnd {
  send(): boolean;
}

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
  nowMonoSec?: () => number;
}

function defaultNowMonoSec(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now() / 1000;
  }
  return Date.now() / 1000;
}

export function createConsoleApiClient(deps: ConsoleApiClientDeps = {}) {
  const baseUrl = (deps.baseUrl ?? getConsoleApiBase()).replace(/\/+$/, '');
  const fetchImpl = deps.fetchImpl ?? fetch;
  const nowMonoSec = deps.nowMonoSec ?? defaultNowMonoSec;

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
    async registerBind(kCon: ConsoleKeyHandle): Promise<ConsoleBindRegistration> {
      const challengeResp = await postJson<{ claim_bind_nonce: string; expires_at: number }>(
        '/assist/console/bind/challenge',
      );
      const nonceBytes = base64UrlToBytes(challengeResp.claim_bind_nonce, 'claim_bind_nonce');
      const sigMsg = buildConsoleBindSigMessage({
        claimBindNonce: nonceBytes,
        consoleKeyFpBytes: kCon.fpBytes,
      });
      const bindSig = await kCon.signBase64Url(sigMsg);

      const bindResp = await postJson<ConsoleBindRegistration>('/assist/console/bind', {
        console_key_spki_der: kCon.spkiDerBase64Url,
        claim_bind_nonce: challengeResp.claim_bind_nonce,
        bind_sig: bindSig,
      });

      if (bindResp.console_key_fp !== kCon.fpHex) {
        throw new Error('Server returned mismatched console_key_fp');
      }
      const localTabCode = await computeTabCode(bindResp.bind_id, kCon.fpBytes);
      if (bindResp.tab_code !== localTabCode) {
        throw new Error('Server returned mismatched tab_code');
      }
      return bindResp;
    },

    async fetchPollChallenge(bindId: string): Promise<{ poll_challenge: string; expires_at: number }> {
      return postJson(`/assist/console/bind/${encodeURIComponent(bindId)}/poll/challenge`);
    },

    async pollBind(
      kCon: ConsoleKeyHandle,
      bindId: string,
      pollChallenge: string,
    ): Promise<ConsoleBindPollResponse> {
      const challengeBytes = base64UrlToBytes(pollChallenge, 'poll_challenge');
      const sigMsg = buildBindPollSigMessage({
        bindId,
        pollChallenge: challengeBytes,
        consoleKeyFpBytes: kCon.fpBytes,
      });
      const pollSig = await kCon.signBase64Url(sigMsg);
      return postJson<ConsoleBindPollResponse>(
        `/assist/console/bind/${encodeURIComponent(bindId)}/poll`,
        {
          poll_challenge: pollChallenge,
          poll_sig: pollSig,
        },
      );
    },

    async redeemClaim(
      kCon: ConsoleKeyHandle,
      bindId: string,
      claimRedeemCode: string,
      redeemChallenge: string,
    ): Promise<{
      response: ConsoleRedeemResponse;
      monoReqStartSec: number;
      monoReqEndSec: number;
    }> {
      const challengeBytes = base64UrlToBytes(redeemChallenge, 'redeem_challenge');
      const sigMsg = buildClaimRedeemSigMessage({
        bindId,
        claimRedeemCode,
        redeemChallenge: challengeBytes,
        consoleKeyFpBytes: kCon.fpBytes,
      });
      const redeemSig = await kCon.signBase64Url(sigMsg);
      const monoReqStartSec = nowMonoSec();
      const response = await postJson<ConsoleRedeemResponse>('/assist/console/claim/redeem', {
        bind_id: bindId,
        claim_redeem_code: claimRedeemCode,
        redeem_challenge: redeemChallenge,
        redeem_sig: redeemSig,
      });
      const monoReqEndSec = nowMonoSec();
      return { response, monoReqStartSec, monoReqEndSec };
    },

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
      return postJson<{ status: 'ended' }>(
        `/assist/sessions/${encodeURIComponent(sessionId)}/end/console`,
        await this.signEnd(kCon, sessionId, endReason),
      );
    },

    /** Fetches and signs an end request now, so a later page unload can send it without any round trip. */
    async prepareEnd(
      kCon: ConsoleKeyHandle,
      sessionId: string,
      endReason: ConsoleEndReason,
    ): Promise<PreparedConsoleEnd> {
      const body = JSON.stringify(await this.signEnd(kCon, sessionId, endReason));
      const url = `${baseUrl}/assist/sessions/${encodeURIComponent(sessionId)}/end/console`;
      return {
        send() {
          try {
            void fetchImpl(url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'omit',
              cache: 'no-store',
              keepalive: true,
              body,
            }).catch(() => undefined);
            return true;
          } catch {
            return false;
          }
        },
      };
    },

    async signEnd(
      kCon: ConsoleKeyHandle,
      sessionId: string,
      endReason: ConsoleEndReason,
    ): Promise<{ end_reason: ConsoleEndReason; end_challenge: string; console_end_sig: string }> {
      const { end_challenge } = await this.fetchConsoleEndChallenge(sessionId);
      const challengeBytes = base64UrlToBytes(end_challenge, 'end_challenge');
      const sigMsg = buildConsoleEndSigMessage({
        sessionId,
        consoleKeyFpBytes: kCon.fpBytes,
        endReason,
        endChallenge: challengeBytes,
      });
      const consoleEndSig = await kCon.signBase64Url(sigMsg);
      return { end_reason: endReason, end_challenge, console_end_sig: consoleEndSig };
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

/**
 * Performs independent field-by-field verification of the redemption response,
 * rep_credential, and lease against K_dir and local K_con (Spec Section 3.4 step 4).
 */
export async function verifyRedemptionResponse(input: {
  response: ConsoleRedeemResponse;
  kCon: ConsoleKeyHandle;
  directory: VerifiedBrandDirectory;
  monoReqStartSec: number;
  monoReqEndSec: number;
  nowMonoSec?: number;
}): Promise<VerifiedRedemption> {
  const { response: resp, kCon, directory, monoReqStartSec, monoReqEndSec } = input;
  const rttSec = monoReqEndSec - monoReqStartSec;
  if (!Number.isFinite(rttSec) || rttSec < 0 || rttSec > MAX_REDEMPTION_RTT_SEC) {
    throw new Error(`Redemption RTT out of bounds (${rttSec.toFixed(2)}s > ${MAX_REDEMPTION_RTT_SEC}s)`);
  }
  if (!Number.isSafeInteger(resp.server_time) || resp.server_time <= 0) {
    throw new Error('Invalid server_time in redemption response');
  }

  const monoNow = input.nowMonoSec ?? defaultNowMonoSec();
  const estimatedServerNowSec = Math.floor(resp.server_time + Math.max(0, monoNow - monoReqStartSec) + 2);

  // Re-verify K_dir freshness against estimated_server_now.
  checkDirectoryFreshness(directory, estimatedServerNowSec);

  // Verify brand exists and is active in K_dir.
  const dirBrand = directory.brands.find((b) => b.brand_id === resp.brand_id);
  if (!dirBrand || dirBrand.status !== 'active') {
    throw new Error(`Brand "${resp.brand_id}" is not active in verified directory`);
  }

  // Verify rep_credential and lease signatures against active, non-revoked,
  // purpose-matched K_api keys from K_dir.
  const verifiedRepCred = await parseAndVerifyEnvelope(
    resp.rep_credential,
    ASSIST_DOMAIN_SEPARATORS.repCred,
    (kid) => resolveActiveApiKey(directory, kid, 'rep_cred', estimatedServerNowSec),
  );
  const verifiedLease = await parseAndVerifyEnvelope(
    resp.lease,
    ASSIST_DOMAIN_SEPARATORS.lease,
    (kid) => resolveActiveApiKey(directory, kid, 'lease', estimatedServerNowSec),
  );

  const repCred = parseRepCredPayload(verifiedRepCred.payload);
  const lease = parseLeasePayload(verifiedLease.payload);

  // Spec Section 5.2 / 5.3: initial redemption lease must have seq === 1.
  if (lease.seq !== 1) {
    throw new Error('Initial redemption lease.seq must equal 1');
  }

  // Validate API-supplied proof_level meets the verified brand directory minimum.
  if (!Number.isSafeInteger(resp.proof_level) || resp.proof_level < dirBrand.pc_proof.min_level) {
    throw new Error(
      `proof_level ${String(resp.proof_level)} is below brand min_level ${dirBrand.pc_proof.min_level}`,
    );
  }

  // Verify web_commit against K_dir console_bundles allowlist and revocation list.
  const allowedBundle = verifyAllowedConsoleBundle(directory, resp.web_commit);

  // Verify relay_url against K_dir relay_allowlist.
  if (!isRelayUrlAllowed(directory, resp.relay_url)) {
    throw new Error(`relay_url "${resp.relay_url}" is not in verified relay_allowlist`);
  }

  // Exact field-by-field equality across rep_credential, lease, and redemption response.
  if (repCred.session_id !== lease.session_id || lease.session_id !== resp.session_id) {
    throw new Error('session_id mismatch across rep_credential, lease, and response');
  }
  if (repCred.brand_id !== lease.brand_id || lease.brand_id !== resp.brand_id) {
    throw new Error('brand_id mismatch across rep_credential, lease, and response');
  }
  if (repCred.rep_id !== lease.rep_id) {
    throw new Error('rep_id mismatch between rep_credential and lease');
  }
  if (
    repCred.device_key_fp !== lease.device_key_fp ||
    lease.device_key_fp !== resp.device_key_fp
  ) {
    throw new Error('device_key_fp mismatch across rep_credential, lease, and response');
  }
  if (
    repCred.console_key_fp !== lease.console_key_fp ||
    lease.console_key_fp !== resp.console_key_fp ||
    resp.console_key_fp !== kCon.fpHex
  ) {
    throw new Error('console_key_fp mismatch with local K_con');
  }
  if (repCred.web_commit !== resp.web_commit) {
    throw new Error('web_commit mismatch between rep_credential and response');
  }
  if (
    lease.rid_rest !== resp.rid_rest ||
    lease.rid_live !== resp.rid_live ||
    lease.rid_rest === lease.rid_live
  ) {
    throw new Error('rid_rest / rid_live mismatch or collision');
  }
  if (!isLocator4(resp.locator_4)) {
    throw new Error('locator_4 must be 4 ASCII digits');
  }

  // Validate timestamps and bounds against K_dir brand policy.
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
  const maxAllowedInitialDurationSec = dirBrand.session_policy.default_duration_min * 60;
  const sessionCeilingDuration = lease.max_session_exp - lease.iat;
  if (sessionCeilingDuration <= 0 || sessionCeilingDuration > maxAllowedInitialDurationSec) {
    throw new Error('lease.max_session_exp exceeds verified brand default_duration_min');
  }

  return {
    response: resp,
    repCredentialEnvelope: verifiedRepCred.envelopeBytes,
    leaseEnvelope: verifiedLease.envelopeBytes,
    repCredential: repCred,
    lease,
    brandName: sanitizeDisplayText(dirBrand.brand_name, 80),
    reportedManufacturerSanitized: sanitizeDisplayText(
      typeof resp.reported_manufacturer === 'string' ? resp.reported_manufacturer : '',
      120,
    ),
    reportedModelSanitized: sanitizeDisplayText(resp.reported_model || '', 120),
    bundleIntegrityDigest: allowedBundle.bundle_integrity_digest,
    estimatedServerNowSec,
    monoReqStartSec,
    monoReqEndSec,
  };
}
