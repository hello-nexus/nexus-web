// Strict binary wire codecs for Nexus Assist v3 initial handshake (Spec Section 3.5),
// resumption handshake (Spec Section 4.1), ADa parser (Spec Section 3.2), and sealed
// rid_rest JSON control/REST frames (Spec Sections 3.5, 4.1, 5.3, 7.1, 7.2).
//
// Byte-for-byte compatible with nexus-service/src/Assist/Session/AssistHandshakeWire.cs
// and AssistControlMessages.cs. Never imports relayHttp.ts, relayChannel.ts, or relayCrypto.ts.

import {
  ASSIST_PROTOCOL_VERSION,
  ascii,
  concatBytes,
  copyBytes,
  lv16,
  u16be,
  u32be,
  u8,
  utf8,
} from '../crypto';
import { bytesToBase64Url } from '../shared/encoding';
import { ECDSA_P256_SIG_BYTES, parseStrictJsonBytes } from '../shared/envelope';

export const HandshakeMessageType = {
  ClientInit: 0x01,
  ServerCPace: 0x02,
  ClientCPace: 0x03,
  ServerFinish: 0x04,
  ResumptionInit: 0x11,
  ResumptionResponse: 0x12,
  ResumptionFinish: 0x13,
  HandshakeAbort: 0xff,
} as const;

export type HandshakeMessageTypeValue =
  (typeof HandshakeMessageType)[keyof typeof HandshakeMessageType];

export const HandshakeAbortCode = {
  ProtocolVersionUnsupported: 0x01,
  CredentialOrLeaseInvalid: 0x02,
  AuthenticationOrKeyConfirmationFailed: 0x03,
  OfferExpiredOrBurned: 0x04,
  InvalidPeerShareOrCryptoAbort: 0x05,
  ResumptionRejected: 0x07,
} as const;

export type HandshakeAbortCodeValue =
  (typeof HandshakeAbortCode)[keyof typeof HandshakeAbortCode];

const NONCE_BYTES = 16;
const SHARE_BYTES = 32;
const TAG_BYTES = 32;
const HASH_BYTES = 32;
const LABEL_ADA = ascii('nexus-assist-ada-v3');

const strictUtf8Decoder = new TextDecoder('utf-8', { fatal: true });

export interface ServerCPaceMessage {
  sNonce: Uint8Array<ArrayBuffer>;
  ya: Uint8Array<ArrayBuffer>;
  adA: Uint8Array<ArrayBuffer>;
  serverInitSig: Uint8Array<ArrayBuffer>;
}

export interface ServerFinishMessage {
  kcA: Uint8Array<ArrayBuffer>;
  devSig: Uint8Array<ArrayBuffer>;
}

export interface ResumptionResponseMessage {
  sNonce: Uint8Array<ArrayBuffer>;
  eS: Uint8Array<ArrayBuffer>;
  kcAN: Uint8Array<ArrayBuffer>;
}

export interface ParsedInitiatorAd {
  protocolVersion: number;
  sessionId: string;
  brandId: string;
  deviceKeyFp: Uint8Array<ArrayBuffer>;
  deviceKeySpkiDer: Uint8Array<ArrayBuffer>;
  consoleKeyFp: Uint8Array<ArrayBuffer>;
  serviceVersion: string;
  webCommit: string;
  repCredHash: Uint8Array<ArrayBuffer>;
  leaseHash: Uint8Array<ArrayBuffer>;
}

function readU16Be(buf: Uint8Array, offset: number): number {
  return ((buf[offset] << 8) | buf[offset + 1]) >>> 0;
}

function readLv16(
  buf: Uint8Array,
  state: { offset: number },
  fieldName: string,
): Uint8Array<ArrayBuffer> {
  if (buf.length - state.offset < 2) {
    throw new Error(`${fieldName}: truncated length prefix`);
  }
  const len = readU16Be(buf, state.offset);
  state.offset += 2;
  if (buf.length - state.offset < len) {
    throw new Error(`${fieldName}: truncated payload`);
  }
  const out = copyBytes(buf.subarray(state.offset, state.offset + len));
  state.offset += len;
  return out;
}

function readFixed(
  buf: Uint8Array,
  state: { offset: number },
  len: number,
  fieldName: string,
): Uint8Array<ArrayBuffer> {
  if (buf.length - state.offset < len) {
    throw new Error(`${fieldName}: truncated fixed field`);
  }
  const out = copyBytes(buf.subarray(state.offset, state.offset + len));
  state.offset += len;
  return out;
}

function readLv16Utf8(
  buf: Uint8Array,
  state: { offset: number },
  fieldName: string,
): string {
  const bytes = readLv16(buf, state, fieldName);
  let text: string;
  try {
    text = strictUtf8Decoder.decode(bytes);
  } catch {
    throw new Error(`${fieldName}: invalid UTF-8`);
  }
  if (text.includes('\0') || text.startsWith('\uFEFF')) {
    throw new Error(`${fieldName}: contains NUL or BOM`);
  }
  return text;
}

export function encodeClientInit(input: {
  cNonce: Uint8Array;
  repCredentialEnvelope: Uint8Array;
  leaseEnvelope: Uint8Array;
  consoleKeySpkiDer: Uint8Array;
  initSig: Uint8Array;
  protocolVersion?: number;
}): Uint8Array<ArrayBuffer> {
  if (input.cNonce.length !== NONCE_BYTES) {
    throw new Error('ClientInit c_nonce must be 16 bytes');
  }
  if (input.initSig.length !== ECDSA_P256_SIG_BYTES) {
    throw new Error('ClientInit init_sig must be 64 bytes');
  }
  return concatBytes(
    u8(HandshakeMessageType.ClientInit),
    u16be(input.protocolVersion ?? ASSIST_PROTOCOL_VERSION),
    input.cNonce,
    lv16(input.repCredentialEnvelope),
    lv16(input.leaseEnvelope),
    lv16(input.consoleKeySpkiDer),
    input.initSig,
  );
}

export function decodeServerCPace(frame: Uint8Array): ServerCPaceMessage {
  const minLen = 1 + NONCE_BYTES + SHARE_BYTES + 2 + ECDSA_P256_SIG_BYTES;
  if (frame.length < minLen) {
    throw new Error('ServerCPace frame is truncated');
  }
  if (frame[0] !== HandshakeMessageType.ServerCPace) {
    throw new Error(`Unexpected message type 0x${frame[0].toString(16)} for ServerCPace`);
  }
  const state = { offset: 1 };
  const sNonce = readFixed(frame, state, NONCE_BYTES, 'ServerCPace.s_nonce');
  const ya = readFixed(frame, state, SHARE_BYTES, 'ServerCPace.Ya');
  const adA = readLv16(frame, state, 'ServerCPace.ADa');
  if (adA.length === 0) {
    throw new Error('ServerCPace ADa is empty');
  }
  if (frame.length - state.offset !== ECDSA_P256_SIG_BYTES) {
    throw new Error('ServerCPace signature length mismatch or trailing bytes');
  }
  const serverInitSig = readFixed(
    frame,
    state,
    ECDSA_P256_SIG_BYTES,
    'ServerCPace.server_init_sig',
  );
  return { sNonce, ya, adA, serverInitSig };
}

export function encodeClientCPace(input: {
  yb: Uint8Array;
  adB: Uint8Array;
  kcB: Uint8Array;
  consoleSig: Uint8Array;
}): Uint8Array<ArrayBuffer> {
  if (input.yb.length !== SHARE_BYTES) {
    throw new Error('ClientCPace Yb must be 32 bytes');
  }
  if (input.kcB.length !== TAG_BYTES) {
    throw new Error('ClientCPace KC_B must be 32 bytes');
  }
  if (input.consoleSig.length !== ECDSA_P256_SIG_BYTES) {
    throw new Error('ClientCPace console_sig must be 64 bytes');
  }
  return concatBytes(
    u8(HandshakeMessageType.ClientCPace),
    input.yb,
    lv16(input.adB),
    input.kcB,
    input.consoleSig,
  );
}

export function decodeServerFinish(frame: Uint8Array): ServerFinishMessage {
  const expected = 1 + TAG_BYTES + ECDSA_P256_SIG_BYTES;
  if (frame.length !== expected) {
    throw new Error(`ServerFinish frame length must be ${expected} bytes`);
  }
  if (frame[0] !== HandshakeMessageType.ServerFinish) {
    throw new Error(`Unexpected message type 0x${frame[0].toString(16)} for ServerFinish`);
  }
  const state = { offset: 1 };
  const kcA = readFixed(frame, state, TAG_BYTES, 'ServerFinish.KC_A');
  const devSig = readFixed(frame, state, ECDSA_P256_SIG_BYTES, 'ServerFinish.dev_sig');
  return { kcA, devSig };
}

export function encodeResumptionInit(input: {
  sessionId: string;
  epoch: number;
  cNonce: Uint8Array;
  eC: Uint8Array;
  leaseEnvelope: Uint8Array;
  macR1: Uint8Array;
  protocolVersion?: number;
}): Uint8Array<ArrayBuffer> {
  if (input.cNonce.length !== NONCE_BYTES) {
    throw new Error('ResumptionInit c_nonce must be 16 bytes');
  }
  if (input.eC.length !== SHARE_BYTES) {
    throw new Error('ResumptionInit E_c must be 32 bytes');
  }
  if (input.macR1.length !== TAG_BYTES) {
    throw new Error('ResumptionInit MAC_R1 must be 32 bytes');
  }
  return concatBytes(
    u8(HandshakeMessageType.ResumptionInit),
    u16be(input.protocolVersion ?? ASSIST_PROTOCOL_VERSION),
    lv16(utf8(input.sessionId)),
    u32be(input.epoch),
    input.cNonce,
    input.eC,
    lv16(input.leaseEnvelope),
    input.macR1,
  );
}

export function decodeResumptionResponse(frame: Uint8Array): ResumptionResponseMessage {
  const expected = 1 + NONCE_BYTES + SHARE_BYTES + TAG_BYTES;
  if (frame.length !== expected) {
    throw new Error(`ResumptionResponse frame length must be ${expected} bytes`);
  }
  if (frame[0] !== HandshakeMessageType.ResumptionResponse) {
    throw new Error(
      `Unexpected message type 0x${frame[0].toString(16)} for ResumptionResponse`,
    );
  }
  const state = { offset: 1 };
  const sNonce = readFixed(frame, state, NONCE_BYTES, 'ResumptionResponse.s_nonce');
  const eS = readFixed(frame, state, SHARE_BYTES, 'ResumptionResponse.E_s');
  const kcAN = readFixed(frame, state, TAG_BYTES, 'ResumptionResponse.KC_A_N');
  return { sNonce, eS, kcAN };
}

export function encodeResumptionFinish(kcBN: Uint8Array): Uint8Array<ArrayBuffer> {
  if (kcBN.length !== TAG_BYTES) {
    throw new Error('ResumptionFinish KC_B_N must be 32 bytes');
  }
  return concatBytes(u8(HandshakeMessageType.ResumptionFinish), kcBN);
}

export function encodeHandshakeAbort(code: HandshakeAbortCodeValue): Uint8Array<ArrayBuffer> {
  return concatBytes(u8(HandshakeMessageType.HandshakeAbort), u8(code));
}

export function decodeHandshakeAbort(frame: Uint8Array): HandshakeAbortCodeValue | null {
  if (frame.length !== 2 || frame[0] !== HandshakeMessageType.HandshakeAbort) {
    return null;
  }
  return frame[1] as HandshakeAbortCodeValue;
}

export function parseInitiatorAd(adA: Uint8Array): ParsedInitiatorAd {
  if (adA.length < LABEL_ADA.length + 2) {
    throw new Error('ADa is truncated');
  }
  for (let i = 0; i < LABEL_ADA.length; i += 1) {
    if (adA[i] !== LABEL_ADA[i]) {
      throw new Error('ADa domain prefix mismatch');
    }
  }
  const state = { offset: LABEL_ADA.length };
  const protocolVersion = readU16Be(adA, state.offset);
  state.offset += 2;
  const sessionId = readLv16Utf8(adA, state, 'ADa.session_id');
  const brandId = readLv16Utf8(adA, state, 'ADa.brand_id');
  const deviceKeyFp = readFixed(adA, state, HASH_BYTES, 'ADa.device_key_fp');
  const deviceKeySpkiDer = readLv16(adA, state, 'ADa.device_key_spki_der');
  const consoleKeyFp = readFixed(adA, state, HASH_BYTES, 'ADa.console_key_fp');
  const serviceVersion = readLv16Utf8(adA, state, 'ADa.service_version');
  const webCommit = readLv16Utf8(adA, state, 'ADa.web_commit');
  const repCredHash = readFixed(adA, state, HASH_BYTES, 'ADa.rep_cred_hash');
  const leaseHash = readFixed(adA, state, HASH_BYTES, 'ADa.lease_hash');

  if (state.offset !== adA.length) {
    throw new Error('ADa has trailing bytes');
  }
  return {
    protocolVersion,
    sessionId,
    brandId,
    deviceKeyFp,
    deviceKeySpkiDer,
    consoleKeyFp,
    serviceVersion,
    webCommit,
    repCredHash,
    leaseHash,
  };
}

// --- Sealed rid_rest JSON control message builders ---

export function serializeClientReady(epoch: number): Uint8Array<ArrayBuffer> {
  return utf8(JSON.stringify({ t: 'client_ready', epoch }));
}

export function serializeResumeClientReady(epoch: number): Uint8Array<ArrayBuffer> {
  return utf8(JSON.stringify({ t: 'resume_client_ready', epoch }));
}

export function serializeLivenessResponse(
  epoch: number,
  challengeId: string,
  nonce: string,
): Uint8Array<ArrayBuffer> {
  return utf8(
    JSON.stringify({
      t: 'liveness_response',
      epoch,
      challenge_id: challengeId,
      nonce,
    }),
  );
}

export function serializeLeaseUpdate(leaseEnvelope: Uint8Array): Uint8Array<ArrayBuffer> {
  return utf8(
    JSON.stringify({
      t: 'lease_update',
      lease: bytesToBase64Url(leaseEnvelope),
    }),
  );
}

export function serializeRekeyRequired(reason = 'key_limit'): Uint8Array<ArrayBuffer> {
  return utf8(JSON.stringify({ t: 'rekey_required', reason }));
}

export function serializeSessionEnd(reason: string): Uint8Array<ArrayBuffer> {
  return utf8(JSON.stringify({ t: 'session_end', reason }));
}

export function serializeWriteGrantRequest(reason?: string): Uint8Array<ArrayBuffer> {
  const payload: Record<string, string> = { t: 'write_grant_request' };
  if (reason !== undefined && reason.length > 0) {
    payload.reason = reason;
  }
  return utf8(JSON.stringify(payload));
}

export function parseStrictJsonObject(bytes: Uint8Array): Record<string, unknown> {
  const parsed = parseStrictJsonBytes(bytes);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Expected JSON object');
  }
  return parsed as Record<string, unknown>;
}
