// Nexus Assist v3 CPace input builders, transcript hashes, and signing/MAC preimages.
// Spec: Nexus Assist Handshake & Lease Spec v3 Sections 3.2, 3.4, 3.5, 3.6, 4.1.

import {
  ASSIST_PROTOCOL_VERSION,
  ascii,
  bytesToHex,
  concatBytes,
  copyBytes,
  lv16,
  sha256,
  u16be,
  u32be,
  utf8,
} from './encoding.ts';
import { AssistCryptoError } from './errors.ts';

const LABEL_CI = ascii('nexus-assist-cpace-v3');
const LABEL_ADA = ascii('nexus-assist-ada-v3');
const LABEL_ADB = ascii('nexus-assist-adb-v3');
const LABEL_ROLE_PC = ascii('pc');
const LABEL_ROLE_CONSOLE = ascii('console');
const LABEL_INIT_TRANSCRIPT = ascii('nexus-assist-init-transcript-v3');
const LABEL_TRANSCRIPT = ascii('nexus-assist-transcript-v3');
const LABEL_RESUME_TRANSCRIPT = ascii('nexus-assist-resume-v3');
const LABEL_CLIENT_INIT_SIG = ascii('nexus-assist-client-init-v3');
const LABEL_SERVER_CPACE_SIG = ascii('nexus-assist-server-cpace-v3');
const LABEL_CONSOLE_SIG = ascii('nexus-assist-console-sig-v3');
const LABEL_DEVICE_SIG = ascii('nexus-assist-device-sig-v3');
const LABEL_RESUME_INIT_MAC = ascii('nexus-assist-resume-init-v3');
const LABEL_TAB_CODE = ascii('nexus-assist-tab-code-v3');

const VERSION_U16 = u16be(ASSIST_PROTOCOL_VERSION);

function assertLength(name: string, bytes: Uint8Array, expected: number): void {
  if (bytes.length !== expected) {
    throw new AssistCryptoError('INVALID_INPUT', `${name} must be ${expected} bytes, got ${bytes.length}`);
  }
}

export interface ChannelIdParams {
  brandId: string;
  locator4: string;
  deviceKeyFp: Uint8Array;
  consoleKeyFp: Uint8Array;
}

export function buildChannelId(params: ChannelIdParams): Uint8Array<ArrayBuffer> {
  if (!params.brandId) {
    throw new AssistCryptoError('INVALID_INPUT', 'brandId must be non-empty');
  }
  if (!/^[0-9]{4}$/.test(params.locator4)) {
    throw new AssistCryptoError('INVALID_INPUT', 'locator4 must be 4 ASCII decimal digits');
  }
  assertLength('deviceKeyFp', params.deviceKeyFp, 32);
  assertLength('consoleKeyFp', params.consoleKeyFp, 32);

  return concatBytes(
    LABEL_CI,
    lv16(VERSION_U16),
    lv16(utf8(params.brandId)),
    lv16(ascii(params.locator4)),
    lv16(params.deviceKeyFp),
    lv16(params.consoleKeyFp),
    lv16(LABEL_ROLE_PC),
    lv16(LABEL_ROLE_CONSOLE),
  );
}

export interface InitiatorAdParams {
  sessionId: string;
  brandId: string;
  deviceKeyFp: Uint8Array;
  deviceKeySpkiDer: Uint8Array;
  consoleKeyFp: Uint8Array;
  serviceVersion: string;
  webCommit: string;
  repCredHash: Uint8Array;
  leaseHash: Uint8Array;
}

export function buildInitiatorAd(params: InitiatorAdParams): Uint8Array<ArrayBuffer> {
  if (!params.sessionId) {
    throw new AssistCryptoError('INVALID_INPUT', 'sessionId must be non-empty');
  }
  if (!params.brandId) {
    throw new AssistCryptoError('INVALID_INPUT', 'brandId must be non-empty');
  }
  if (!params.serviceVersion) {
    throw new AssistCryptoError('INVALID_INPUT', 'serviceVersion must be non-empty');
  }
  if (!params.webCommit) {
    throw new AssistCryptoError('INVALID_INPUT', 'webCommit must be non-empty');
  }
  assertLength('deviceKeyFp', params.deviceKeyFp, 32);
  assertLength('consoleKeyFp', params.consoleKeyFp, 32);
  assertLength('repCredHash', params.repCredHash, 32);
  assertLength('leaseHash', params.leaseHash, 32);
  if (params.deviceKeySpkiDer.length === 0) {
    throw new AssistCryptoError('INVALID_INPUT', 'deviceKeySpkiDer must be non-empty');
  }

  return concatBytes(
    LABEL_ADA,
    VERSION_U16,
    lv16(utf8(params.sessionId)),
    lv16(utf8(params.brandId)),
    params.deviceKeyFp,
    lv16(params.deviceKeySpkiDer),
    params.consoleKeyFp,
    lv16(utf8(params.serviceVersion)),
    lv16(utf8(params.webCommit)),
    params.repCredHash,
    params.leaseHash,
  );
}

export interface ResponderAdParams {
  sessionId: string;
  brandId: string;
  deviceKeyFp: Uint8Array;
  consoleKeyFp: Uint8Array;
  webCommit: string;
  repCredHash: Uint8Array;
  leaseHash: Uint8Array;
}

export function buildResponderAd(params: ResponderAdParams): Uint8Array<ArrayBuffer> {
  if (!params.sessionId) {
    throw new AssistCryptoError('INVALID_INPUT', 'sessionId must be non-empty');
  }
  if (!params.brandId) {
    throw new AssistCryptoError('INVALID_INPUT', 'brandId must be non-empty');
  }
  if (!params.webCommit) {
    throw new AssistCryptoError('INVALID_INPUT', 'webCommit must be non-empty');
  }
  assertLength('deviceKeyFp', params.deviceKeyFp, 32);
  assertLength('consoleKeyFp', params.consoleKeyFp, 32);
  assertLength('repCredHash', params.repCredHash, 32);
  assertLength('leaseHash', params.leaseHash, 32);

  return concatBytes(
    LABEL_ADB,
    VERSION_U16,
    lv16(utf8(params.sessionId)),
    lv16(utf8(params.brandId)),
    params.deviceKeyFp,
    params.consoleKeyFp,
    lv16(utf8(params.webCommit)),
    params.repCredHash,
    params.leaseHash,
  );
}

export interface InitTranscriptParams {
  ci: Uint8Array;
  sid: Uint8Array;
  ya: Uint8Array;
  adA: Uint8Array;
  clientInitBytes?: Uint8Array;
  clientInitHash?: Uint8Array;
}

export async function computeInitTranscriptHash(
  params: InitTranscriptParams,
): Promise<Uint8Array<ArrayBuffer>> {
  if (params.ci.length === 0) {
    throw new AssistCryptoError('INVALID_INPUT', 'ci must be non-empty');
  }
  if (params.adA.length === 0) {
    throw new AssistCryptoError('INVALID_INPUT', 'adA must be non-empty');
  }
  assertLength('sid', params.sid, 32);
  assertLength('ya', params.ya, 32);

  // Synchronously snapshot all mutable inputs before any await.
  const ciCopy = copyBytes(params.ci);
  const sidCopy = copyBytes(params.sid);
  const yaCopy = copyBytes(params.ya);
  const adACopy = copyBytes(params.adA);

  let clientInitDigest: Uint8Array<ArrayBuffer>;
  if (params.clientInitHash) {
    assertLength('clientInitHash', params.clientInitHash, 32);
    clientInitDigest = copyBytes(params.clientInitHash);
  } else if (params.clientInitBytes) {
    if (params.clientInitBytes.length === 0) {
      throw new AssistCryptoError('INVALID_INPUT', 'clientInitBytes must be non-empty');
    }
    clientInitDigest = await sha256(copyBytes(params.clientInitBytes));
  } else {
    throw new AssistCryptoError('INVALID_INPUT', 'Either clientInitBytes or clientInitHash is required');
  }

  const preimage = concatBytes(
    LABEL_INIT_TRANSCRIPT,
    lv16(ciCopy),
    lv16(sidCopy),
    lv16(yaCopy),
    lv16(adACopy),
    clientInitDigest,
  );
  return sha256(preimage);
}

export interface TranscriptParams {
  ci: Uint8Array;
  sid: Uint8Array;
  ya: Uint8Array;
  adA: Uint8Array;
  yb: Uint8Array;
  adB: Uint8Array;
}

export async function computeTranscriptHash(
  params: TranscriptParams,
): Promise<Uint8Array<ArrayBuffer>> {
  if (params.ci.length === 0) {
    throw new AssistCryptoError('INVALID_INPUT', 'ci must be non-empty');
  }
  if (params.adA.length === 0) {
    throw new AssistCryptoError('INVALID_INPUT', 'adA must be non-empty');
  }
  if (params.adB.length === 0) {
    throw new AssistCryptoError('INVALID_INPUT', 'adB must be non-empty');
  }
  assertLength('sid', params.sid, 32);
  assertLength('ya', params.ya, 32);
  assertLength('yb', params.yb, 32);

  const preimage = concatBytes(
    LABEL_TRANSCRIPT,
    lv16(params.ci),
    lv16(params.sid),
    lv16(params.ya),
    lv16(params.adA),
    lv16(params.yb),
    lv16(params.adB),
  );
  return sha256(preimage);
}

export interface ResumptionTranscriptParams {
  sessionId: string;
  epoch: number;
  tHash: Uint8Array;
  cNonce: Uint8Array;
  sNonce: Uint8Array;
  clientEphemeralPub: Uint8Array;
  serverEphemeralPub: Uint8Array;
  leaseHash: Uint8Array;
}

export async function computeResumptionTranscriptHash(
  params: ResumptionTranscriptParams,
): Promise<Uint8Array<ArrayBuffer>> {
  if (!params.sessionId) {
    throw new AssistCryptoError('INVALID_INPUT', 'sessionId must be non-empty');
  }
  if (!Number.isInteger(params.epoch) || params.epoch < 1) {
    throw new AssistCryptoError('INVALID_INPUT', `Resumption epoch must be >= 1, got ${params.epoch}`);
  }
  assertLength('tHash', params.tHash, 32);
  assertLength('cNonce', params.cNonce, 16);
  assertLength('sNonce', params.sNonce, 16);
  assertLength('clientEphemeralPub', params.clientEphemeralPub, 32);
  assertLength('serverEphemeralPub', params.serverEphemeralPub, 32);
  assertLength('leaseHash', params.leaseHash, 32);

  const preimage = concatBytes(
    LABEL_RESUME_TRANSCRIPT,
    VERSION_U16,
    lv16(utf8(params.sessionId)),
    u32be(params.epoch),
    params.tHash,
    params.cNonce,
    params.sNonce,
    params.clientEphemeralPub,
    params.serverEphemeralPub,
    params.leaseHash,
  );
  return sha256(preimage);
}

export function buildClientInitSigMessage(
  cNonce: Uint8Array,
  repCredHash: Uint8Array,
  leaseHash: Uint8Array,
): Uint8Array<ArrayBuffer> {
  assertLength('cNonce', cNonce, 16);
  assertLength('repCredHash', repCredHash, 32);
  assertLength('leaseHash', leaseHash, 32);
  return concatBytes(LABEL_CLIENT_INIT_SIG, VERSION_U16, cNonce, repCredHash, leaseHash);
}

export function buildServerCPaceSigMessage(tInitHash: Uint8Array): Uint8Array<ArrayBuffer> {
  assertLength('tInitHash', tInitHash, 32);
  return concatBytes(LABEL_SERVER_CPACE_SIG, tInitHash);
}

export function buildConsoleSigMessage(
  tHash: Uint8Array,
  kcB: Uint8Array,
): Uint8Array<ArrayBuffer> {
  assertLength('tHash', tHash, 32);
  assertLength('kcB', kcB, 32);
  return concatBytes(LABEL_CONSOLE_SIG, tHash, kcB);
}

export function buildDeviceSigMessage(tHash: Uint8Array): Uint8Array<ArrayBuffer> {
  assertLength('tHash', tHash, 32);
  return concatBytes(LABEL_DEVICE_SIG, tHash);
}

export interface ResumptionInitMacParams {
  sessionId: string;
  epoch: number;
  cNonce: Uint8Array;
  clientEphemeralPub: Uint8Array;
  leaseHash: Uint8Array;
}

export function buildResumptionInitMacMessage(
  params: ResumptionInitMacParams,
): Uint8Array<ArrayBuffer> {
  if (!params.sessionId) {
    throw new AssistCryptoError('INVALID_INPUT', 'sessionId must be non-empty');
  }
  if (!Number.isInteger(params.epoch) || params.epoch < 1) {
    throw new AssistCryptoError('INVALID_INPUT', `Resumption epoch must be >= 1, got ${params.epoch}`);
  }
  assertLength('cNonce', params.cNonce, 16);
  assertLength('clientEphemeralPub', params.clientEphemeralPub, 32);
  assertLength('leaseHash', params.leaseHash, 32);

  return concatBytes(
    LABEL_RESUME_INIT_MAC,
    VERSION_U16,
    lv16(utf8(params.sessionId)),
    u32be(params.epoch),
    params.cNonce,
    params.clientEphemeralPub,
    params.leaseHash,
  );
}

export async function computeResumptionInitMac(
  resumeAuthKey: CryptoKey,
  params: ResumptionInitMacParams,
): Promise<Uint8Array<ArrayBuffer>> {
  const msg = buildResumptionInitMacMessage(params);
  const sig = await crypto.subtle.sign('HMAC', resumeAuthKey, msg);
  return new Uint8Array(sig);
}

export async function verifyResumptionInitMac(
  resumeAuthKey: CryptoKey,
  mac: Uint8Array,
  params: ResumptionInitMacParams,
): Promise<boolean> {
  if (mac.length !== 32) {
    return false;
  }
  const macCopy = copyBytes(mac);
  const msg = buildResumptionInitMacMessage(params);
  return crypto.subtle.verify('HMAC', resumeAuthKey, macCopy, msg);
}

/**
 * Computes the cross-screen tab confirmation code (Spec Section 3.4):
 * SHA-256("nexus-assist-tab-code-v3" || lv16(utf8(bind_id)) || console_key_fp)[0..4]
 * formatted as uppercase "XXXX-XXXX".
 */
export async function computeTabCode(
  bindId: string,
  consoleKeyFp: Uint8Array,
): Promise<string> {
  if (!bindId) {
    throw new AssistCryptoError('INVALID_INPUT', 'bindId must be non-empty');
  }
  assertLength('consoleKeyFp', consoleKeyFp, 32);
  const preimage = concatBytes(LABEL_TAB_CODE, lv16(utf8(bindId)), consoleKeyFp);
  const digest = await sha256(preimage);
  const hex = bytesToHex(digest.subarray(0, 4)).toUpperCase();
  return `${hex.slice(0, 4)}-${hex.slice(4, 8)}`;
}
