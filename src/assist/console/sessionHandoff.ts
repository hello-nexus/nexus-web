// Typed handoff between the console bootstrap (claim, directory verification,
// secret entry) and the session (CPace handshake with the PC and the lease
// renewal loop).
//
// Secrets (6-digit PRS, K_con_priv) stay in tab memory only and are never
// serialized to URLs, localStorage, sessionStorage, or telemetry.

import {
  ascii,
  buildChannelId,
  buildResponderAd,
  hexToBytes,
  sha256,
  startCPaceResponder,
  wipeBytes,
  type CPaceSession,
} from '../crypto';
import { isSecret6 } from '../shared/encoding';
import type { VerifiedBrandDirectory } from '../shared/directory';
import type {
  ConsoleApiClient,
  ConsoleEndReason,
  LeaseRenewChallengeResponse,
  LeaseRenewResponse,
  PreparedConsoleEnd,
  VerifiedRedemption,
} from './consoleApi';
import type { ConsoleKeyHandle } from './consoleCrypto';

export interface AssistConsoleHandoffContext {
  readonly sessionId: string;
  readonly brandId: string;
  readonly brandName: string;
  readonly locator4: string;
  readonly deviceKeyFpHex: string;
  readonly consoleKeyFpHex: string;
  readonly consoleKeySpkiDer: Uint8Array<ArrayBuffer>;
  readonly ridRest: string;
  readonly ridLive: string;
  readonly relayUrl: string;
  readonly webCommit: string;
  readonly bundleIntegrityDigest: string;
  readonly reportedManufacturer: string;
  readonly reportedModel: string;
  readonly proofLevel: number;
  readonly repCredentialEnvelope: Uint8Array<ArrayBuffer>;
  readonly leaseEnvelope: Uint8Array<ArrayBuffer>;
  readonly repId: string;
  readonly initialLeaseSeq: number;
  readonly initialLeaseIat?: number;
  readonly initialLeaseExp: number;
  readonly initialLeaseMaxBytes: number;
  readonly maxSessionExp: number;
  readonly initialRenewChallenge: string;
  readonly estimatedServerNowSec: number;
  readonly serverTimeSec?: number;
  readonly monoReqStartSec?: number;
  readonly directory: VerifiedBrandDirectory;
  /** Signs arbitrary handshake/relay preimages with non-extractable K_con_priv. */
  readonly signWithConsoleKey: (
    message: Uint8Array<ArrayBuffer>,
  ) => Promise<Uint8Array<ArrayBuffer>>;
  /** Renews the active session lease using K_con PoP (Spec Section 5.1). */
  readonly renewLease: (nextSeq: number, renewChallenge: string) => Promise<LeaseRenewResponse>;
  /** Fetches a fresh renew_challenge and current server lease_seq after a lost response. */
  readonly fetchLeaseRenewChallenge?: () => Promise<LeaseRenewChallengeResponse>;
  /** Ends the session from the console using K_con PoP (Spec Section 5.1). */
  readonly endSession: (reason: ConsoleEndReason) => Promise<{ status: 'ended' }>;
  /** Signs an end request ahead of time so a closing tab can still end the session server-side. */
  readonly prepareEnd?: (reason: ConsoleEndReason) => Promise<PreparedConsoleEnd>;
  /**
   * Starts a fresh CPace-X25519-SHA512 responder session from the 6 secret digits
   * and server/client session nonce `sid` (32 bytes), wiping the PRS byte buffer
   * immediately in a finally block.
   */
  readonly startCPaceHandshake: (
    secretDigits6: string,
    sid: Uint8Array,
  ) => Promise<CPaceSession>;
}

/**
 * Track 2 plug-in callback invoked once the rep enters the 6 secret digits
 * after claim redemption and K_dir verification succeed.
 */
export type AssistTunnelStarter = (
  handoff: AssistConsoleHandoffContext,
  secretDigits6: string,
) => Promise<void> | void;

export function buildConsoleHandoffContext(params: {
  verified: VerifiedRedemption;
  kCon: ConsoleKeyHandle;
  directory: VerifiedBrandDirectory;
  api: ConsoleApiClient;
}): AssistConsoleHandoffContext {
  const { verified, kCon, directory, api } = params;
  const { response: resp, repCredential, lease } = verified;

  return {
    sessionId: resp.session_id,
    brandId: resp.brand_id,
    brandName: verified.brandName,
    locator4: resp.locator_4,
    deviceKeyFpHex: resp.device_key_fp,
    consoleKeyFpHex: kCon.fpHex,
    consoleKeySpkiDer: kCon.spkiDer,
    ridRest: resp.rid_rest,
    ridLive: resp.rid_live,
    relayUrl: resp.relay_url,
    webCommit: resp.web_commit,
    bundleIntegrityDigest: verified.bundleIntegrityDigest,
    reportedManufacturer: verified.reportedManufacturerSanitized,
    reportedModel: verified.reportedModelSanitized,
    proofLevel: resp.proof_level,
    repCredentialEnvelope: verified.repCredentialEnvelope,
    leaseEnvelope: verified.leaseEnvelope,
    repId: repCredential.rep_id,
    initialLeaseSeq: lease.seq,
    initialLeaseIat: lease.iat,
    initialLeaseExp: lease.exp,
    initialLeaseMaxBytes: lease.max_bytes,
    maxSessionExp: lease.max_session_exp,
    initialRenewChallenge: resp.next_renew_challenge,
    estimatedServerNowSec: verified.estimatedServerNowSec,
    serverTimeSec: resp.server_time,
    monoReqStartSec: verified.monoReqStartSec,
    directory,
    signWithConsoleKey: (msg) => kCon.sign(msg),
    renewLease: (nextSeq, renewChallenge) =>
      api.renewLease(kCon, resp.session_id, nextSeq, renewChallenge),
    fetchLeaseRenewChallenge: () => api.fetchLeaseRenewChallenge(resp.session_id),
    endSession: (reason) => api.endSession(kCon, resp.session_id, reason),
    prepareEnd: (reason) => api.prepareEnd(kCon, resp.session_id, reason),
    async startCPaceHandshake(secretDigits6: string, sid: Uint8Array): Promise<CPaceSession> {
      const normalized = secretDigits6.replace(/\s+/g, '');
      if (!isSecret6(normalized)) {
        throw new Error('Secret code must be exactly 6 digits');
      }
      const prsBytes = ascii(normalized);
      try {
        const deviceKeyFp = hexToBytes(resp.device_key_fp);
        const ci = buildChannelId({
          brandId: resp.brand_id,
          locator4: resp.locator_4,
          deviceKeyFp,
          consoleKeyFp: kCon.fpBytes,
        });
        const [repCredHash, leaseHash] = await Promise.all([
          sha256(verified.repCredentialEnvelope),
          sha256(verified.leaseEnvelope),
        ]);
        const adB = buildResponderAd({
          sessionId: resp.session_id,
          brandId: resp.brand_id,
          deviceKeyFp,
          consoleKeyFp: kCon.fpBytes,
          webCommit: resp.web_commit,
          repCredHash,
          leaseHash,
        });
        return await startCPaceResponder({
          prs: prsBytes,
          ci,
          sid,
          ad: adB,
        });
      } finally {
        wipeBytes(prsBytes);
      }
    },
  };
}
