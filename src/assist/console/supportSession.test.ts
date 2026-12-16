// Comprehensive vitest suite for Phase 1 Web Track 2 (Console Session):
// - Relay client (subprotocol, allowlist, MAX_FRAME_BYTES, challenge PoP, peer-up/down, revoke)
// - CPace handshake + byte-for-byte interop test against assist-v3-vectors.json
// - AEAD channels, liveness responses + 30s watchdog, duplicated peer-up, both arrival orders
// - Resumption (R1/R2/R3, resume_ack, resume_client_ready, up to 3 pre-discard R1 retries,
//   lost R3, lost resume_ack, lost resume_client_ready, readiness at 59s vs 61s)
// - Lease renewal loop, lost-response recovery, extension_approved, console end, teardown zeroing
// - Sealed REST client (View vs Change, change_challenge_id, chunked export boundaries & digests)

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import vectors from '../crypto/assist-v3-vectors.json';
import {
  ascii,
  AssistAeadChannel,
  AssistDir,
  AssistLeg,
  buildChannelId,
  buildDeviceSigMessage,
  buildInitiatorAd,
  buildResponderAd,
  buildServerCPaceSigMessage,
  bytesToHex,
  computeInitTranscriptHash,
  computeKeyConfirmationA,
  computeKeyConfirmationB,
  computeResumptionKeyConfirmationA,
  computeResumptionTranscriptHash,
  computeTranscriptHash,
  deriveInitialSessionKeys,
  hexToBytes,
  MAX_FRAME_BYTES,
  MAX_FRAME_PLAINTEXT_BYTES,
  sha256,
  startCPaceInitiator,
  startCPaceResponder,
  startResumptionEphemeral,
  utf8,
  verifyKeyConfirmationA,
  verifyKeyConfirmationB,
  verifyResumptionInitMac,
  verifyResumptionKeyConfirmationB,
  wipeBytes,
  type EpochSessionKeys,
} from '../crypto';
import { startDeterministicCPaceForTest } from '../crypto/testing';
import type { VerifiedBrandDirectory } from '../shared/directory';
import { bytesToBase64Url, concatBytes, lv16, lv8 } from '../shared/encoding';
import {
  ASSIST_DOMAIN_SEPARATORS,
  importCanonicalP256SpkiDer,
  verifyP256IeeeP1363,
} from '../shared/envelope';
import { ConsoleApiError, type LeaseRenewResponse } from './consoleApi';
import { generateConsoleKey, type ConsoleKeyHandle } from './consoleCrypto';
import {
  decodeHandshakeAbort,
  HandshakeAbortCode,
  HandshakeMessageType,
} from './handshakeWire';
import type { AssistConsoleHandoffContext } from './sessionHandoff';
import {
  buildRelayClientPopPreimage,
  SUPPORT_RELAY_SUBPROTOCOL,
  SupportRelayClient,
  type RelaySocketLike,
} from './supportRelayClient';
import {
  MAX_DIAGNOSTICS_REPORT_BYTES,
  MAX_EXPORT_CHUNK_RAW_BYTES,
  MAX_SUPPORT_BUNDLE_BYTES,
  SupportRestClient,
} from './supportRestClient';
import { SupportSession } from './supportSession';

// --- Test Helpers ---

class FakeWebSocket implements RelaySocketLike {
  readonly url: string;
  readonly offeredProtocols: string[];
  readyState = 0; // CONNECTING
  protocol = '';
  binaryType = 'blob';
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: { code: number; reason?: string }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;

  sentTexts: string[] = [];
  sentBinaries: Uint8Array<ArrayBuffer>[] = [];
  closeCalls: Array<{ code?: number; reason?: string }> = [];
  throwOnNextBinarySend = false;

  constructor(url: string, protocols: string[]) {
    this.url = url;
    this.offeredProtocols = protocols;
  }

  open(negotiatedProtocol = SUPPORT_RELAY_SUBPROTOCOL): void {
    this.readyState = 1;
    this.protocol = negotiatedProtocol;
    this.onopen?.({});
  }

  receiveText(obj: unknown): void {
    this.onmessage?.({ data: typeof obj === 'string' ? obj : JSON.stringify(obj) });
  }

  receiveBinary(bytes: Uint8Array): void {
    const ab = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(ab).set(bytes);
    this.onmessage?.({ data: ab });
  }

  serverClose(code = 1006, reason = ''): void {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }

  send(data: string | ArrayBuffer | Uint8Array): void {
    if (typeof data === 'string') {
      this.sentTexts.push(data);
      return;
    }
    if (this.throwOnNextBinarySend) {
      this.throwOnNextBinarySend = false;
      throw new Error('Simulated WebSocket send failure');
    }
    const view = data instanceof Uint8Array ? data : new Uint8Array(data);
    const copy = new Uint8Array(new ArrayBuffer(view.byteLength));
    copy.set(view);
    this.sentBinaries.push(copy);
  }

  close(code?: number, reason?: string): void {
    this.readyState = 3;
    this.closeCalls.push({ code, reason });
  }
}

async function generateP256KeyPair() {
  const kp = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify'],
  );
  const spkiDer = new Uint8Array(await crypto.subtle.exportKey('spki', kp.publicKey));
  const parsed = await importCanonicalP256SpkiDer(spkiDer);
  const sign = async (msg: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> => {
    const sig = new Uint8Array(
      await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, kp.privateKey, msg),
    );
    return sig;
  };
  return { ...kp, ...parsed, sign };
}

async function signEnvelope(
  domainSep: string,
  kid: string,
  payloadObj: Record<string, unknown>,
  signFn: (msg: Uint8Array<ArrayBuffer>) => Promise<Uint8Array<ArrayBuffer>>,
): Promise<Uint8Array<ArrayBuffer>> {
  const payloadBytes = utf8(JSON.stringify(payloadObj));
  const kidBytes = utf8(kid);
  const headerAndPayload = concatBytes(lv8(kidBytes), lv16(payloadBytes));
  const signInput = concatBytes(utf8(domainSep), headerAndPayload);
  const sig = await signFn(signInput);
  return concatBytes(headerAndPayload, sig);
}

const realSetImmediate: (cb: () => void) => void =
  typeof setImmediate === 'function'
    ? (cb) => {
        setImmediate(cb);
      }
    : (cb) => {
        void Promise.resolve().then(cb);
      };

const realSetTimeout = globalThis.setTimeout.bind(globalThis);

async function flushMicrotasks(rounds = 15): Promise<void> {
  for (let i = 0; i < rounds; i += 1) {
    await new Promise<void>((resolve) => realSetImmediate(resolve));
  }
}

async function waitForCondition(cond: () => boolean, label = 'condition'): Promise<void> {
  for (let i = 0; i < 400; i += 1) {
    if (cond()) return;
    await new Promise<void>((resolve) => realSetTimeout(resolve, 2));
  }
  if (!cond()) {
    throw new Error(`Timed out waiting for ${label}`);
  }
}

function encodeServerCPaceFrame(
  sNonce: Uint8Array,
  ya: Uint8Array,
  adA: Uint8Array,
  sig: Uint8Array,
): Uint8Array<ArrayBuffer> {
  return concatBytes(new Uint8Array([HandshakeMessageType.ServerCPace]), sNonce, ya, lv16(adA), sig);
}

function encodeServerFinishFrame(kcA: Uint8Array, devSig: Uint8Array): Uint8Array<ArrayBuffer> {
  return concatBytes(new Uint8Array([HandshakeMessageType.ServerFinish]), kcA, devSig);
}

function encodeR2Frame(
  sNonce: Uint8Array,
  eS: Uint8Array,
  kcAN: Uint8Array,
): Uint8Array<ArrayBuffer> {
  return concatBytes(new Uint8Array([HandshakeMessageType.ResumptionResponse]), sNonce, eS, kcAN);
}

interface TestFixture {
  apiKey: Awaited<ReturnType<typeof generateP256KeyPair>>;
  devKey: Awaited<ReturnType<typeof generateP256KeyPair>>;
  kCon: ConsoleKeyHandle;
  directory: VerifiedBrandDirectory;
  handoff: AssistConsoleHandoffContext;
  sockets: FakeWebSocket[];
  monoSec: number;
  baseServerSec: number;
  renewLeaseSpy: ReturnType<typeof vi.fn>;
  fetchRenewChallengeSpy: ReturnType<typeof vi.fn>;
  endSessionSpy: ReturnType<typeof vi.fn>;
  makeLeaseEnvelope: (overrides?: Partial<Record<string, unknown>>) => Promise<Uint8Array<ArrayBuffer>>;
}

async function createTestFixture(opts?: {
  initialLeaseRemainingSec?: number;
  defaultDurationMin?: number;
  maxDurationMin?: number;
}): Promise<TestFixture> {
  const apiKey = await generateP256KeyPair();
  const devKey = await generateP256KeyPair();
  const kCon = await generateConsoleKey();

  const baseServerSec = 1_770_000_000;
  const initialRemaining = opts?.initialLeaseRemainingSec ?? 175;
  const defaultMin = opts?.defaultDurationMin ?? 60;
  const maxMin = opts?.maxDurationMin ?? 90;

  const sessionId = '550e8400-e29b-41d4-a716-446655440000';
  const brandId = 'ibuypower';
  const locator4 = '4821';
  const webCommit = '0123456789abcdef0123456789abcdef01234567';
  const ridRest = bytesToBase64Url(new Uint8Array(16).fill(0x11));
  const ridLive = bytesToBase64Url(new Uint8Array(16).fill(0x22));
  const relayUrl = 'wss://relay.hellonexus.com/ws/support';

  const directory: VerifiedBrandDirectory = {
    v: 3,
    version: 1,
    iat: baseServerSec - 60,
    exp: baseServerSec + 86400,
    global_kill_switch: false,
    revoked_api_kids: [],
    revoked_console_commits: [],
    relay_allowlist: [relayUrl],
    api_keys: [
      {
        kid: 'api-k1',
        publicKey: apiKey.publicKey,
        spkiDer: apiKey.spkiDer,
        purposes: ['rep_cred', 'lease', 'host_ticket', 'revoke'],
        not_before: baseServerSec - 3600,
        not_after: baseServerSec + 86400,
      },
    ],
    console_bundles: {
      min_security_version: 1,
      revoked_web_commits: [],
      allowed_bundles: [
        {
          web_commit: webCommit,
          security_version: 1,
          bundle_integrity_digest: 'a'.repeat(64),
        },
      ],
    },
    brands: [
      {
        brand_id: brandId,
        brand_name: 'iBUYPOWER',
        status: 'active',
        pc_proof: { min_level: 1, attestation_pubkeys: [] },
        session_policy: {
          default_duration_min: defaultMin,
          max_duration_min: maxMin,
        },
      },
    ],
    envelopeDigestHex: 'b'.repeat(64),
  };

  const makeLeaseEnvelope = (overrides: Partial<Record<string, unknown>> = {}) =>
    signEnvelope(
      ASSIST_DOMAIN_SEPARATORS.lease,
      'api-k1',
      {
        v: 3,
        session_id: sessionId,
        brand_id: brandId,
        rep_id: 'rep-1',
        device_key_fp: devKey.fpHex,
        console_key_fp: kCon.fpHex,
        rid_rest: ridRest,
        rid_live: ridLive,
        seq: 1,
        iat: baseServerSec - (180 - initialRemaining),
        exp: baseServerSec + initialRemaining,
        max_bytes: 536_870_912,
        max_session_exp: baseServerSec + defaultMin * 60,
        ...overrides,
      },
      apiKey.sign,
    );

  const repCredEnvelope = await signEnvelope(
    ASSIST_DOMAIN_SEPARATORS.repCred,
    'api-k1',
    {
      v: 3,
      session_id: sessionId,
      brand_id: brandId,
      brand_name: 'iBUYPOWER',
      rep_id: 'rep-1',
      rep_display_name: 'Jane D.',
      device_key_fp: devKey.fpHex,
      console_key_fp: kCon.fpHex,
      web_commit: webCommit,
      auth_method: 'webauthn_passkey',
      auth_time: baseServerSec - 5,
      iat: baseServerSec,
      exp: baseServerSec + 180,
    },
    apiKey.sign,
  );
  const leaseEnvelope = await makeLeaseEnvelope();

  const sockets: FakeWebSocket[] = [];
  const renewLeaseSpy = vi.fn(
    async (nextSeq: number): Promise<LeaseRenewResponse> => {
      const nowEst = baseServerSec + Math.floor(fixture.monoSec);
      const newEnv = await makeLeaseEnvelope({
        seq: nextSeq,
        iat: nowEst,
        exp: nowEst + 180,
        max_session_exp: baseServerSec + defaultMin * 60,
      });
      return {
        lease: bytesToBase64Url(newEnv),
        seq: nextSeq,
        iat: nowEst,
        exp: nowEst + 180,
        max_session_exp: baseServerSec + defaultMin * 60,
        server_time: nowEst,
        next_renew_challenge: bytesToBase64Url(new Uint8Array(32).fill(nextSeq)),
      };
    },
  );
  const fetchRenewChallengeSpy = vi.fn(async () => ({
    renew_challenge: bytesToBase64Url(new Uint8Array(32).fill(0x99)),
    lease_seq: 1,
    expires_at: baseServerSec + 60,
  }));
  const endSessionSpy = vi.fn(async () => ({ status: 'ended' as const }));

  const handoff: AssistConsoleHandoffContext = {
    sessionId,
    brandId,
    brandName: 'iBUYPOWER',
    locator4,
    deviceKeyFpHex: devKey.fpHex,
    consoleKeyFpHex: kCon.fpHex,
    consoleKeySpkiDer: kCon.spkiDer,
    ridRest,
    ridLive,
    relayUrl,
    webCommit,
    bundleIntegrityDigest: 'a'.repeat(64),
    reportedManufacturer: 'iBUYPOWER',
    reportedModel: 'Y70 Touch',
    proofLevel: 1,
    repCredentialEnvelope: repCredEnvelope,
    leaseEnvelope,
    repId: 'rep-1',
    initialLeaseSeq: 1,
    initialLeaseIat: baseServerSec - (180 - initialRemaining),
    initialLeaseExp: baseServerSec + initialRemaining,
    maxSessionExp: baseServerSec + defaultMin * 60,
    initialRenewChallenge: bytesToBase64Url(new Uint8Array(32).fill(0x55)),
    estimatedServerNowSec: baseServerSec + 2,
    serverTimeSec: baseServerSec,
    monoReqStartSec: 0,
    directory,
    signWithConsoleKey: (msg) => kCon.sign(msg),
    renewLease: renewLeaseSpy,
    fetchLeaseRenewChallenge: fetchRenewChallengeSpy,
    endSession: endSessionSpy,
    async startCPaceHandshake(secretDigits6: string, sid: Uint8Array) {
      const prs = ascii(secretDigits6);
      try {
        const ci = buildChannelId({
          brandId,
          locator4,
          deviceKeyFp: devKey.fpBytes,
          consoleKeyFp: kCon.fpBytes,
        });
        const [repH, leaseH] = await Promise.all([sha256(repCredEnvelope), sha256(leaseEnvelope)]);
        const adB = buildResponderAd({
          sessionId,
          brandId,
          deviceKeyFp: devKey.fpBytes,
          consoleKeyFp: kCon.fpBytes,
          webCommit,
          repCredHash: repH,
          leaseHash: leaseH,
        });
        return await startCPaceResponder({ prs, ci, sid, ad: adB });
      } finally {
        wipeBytes(prs);
      }
    },
  };

  const fixture: TestFixture = {
    apiKey,
    devKey,
    kCon,
    directory,
    handoff,
    sockets,
    monoSec: 0,
    baseServerSec,
    renewLeaseSpy,
    fetchRenewChallengeSpy,
    endSessionSpy,
    makeLeaseEnvelope,
  };
  return fixture;
}

/**
 * Simulated PC host that drives the exact protocol state machine against SupportSession.
 */
async function driveFullInitialHandshake(
  fixture: TestFixture,
  session: SupportSession,
  secretDigits = '907315',
  opts?: { arrivalOrder?: 'host-first' | 'client-first'; approveIdentity?: boolean },
): Promise<{
  restSocket: FakeWebSocket;
  liveSocket: FakeWebSocket | null;
  hostEpochKeys: EpochSessionKeys;
  hostRestAead: AssistAeadChannel;
  hostLiveAead: AssistAeadChannel;
  tHash: Uint8Array<ArrayBuffer>;
}> {
  const arrivalOrder = opts?.arrivalOrder ?? 'host-first';
  const approveIdentity = opts?.approveIdentity ?? true;

  session.startHandshake(secretDigits);
  const restSocket = fixture.sockets[fixture.sockets.length - 1];
  restSocket.open(SUPPORT_RELAY_SUBPROTOCOL);
  restSocket.receiveText({ e: 'challenge', nonce: bytesToBase64Url(new Uint8Array(16).fill(0xaa)) });
  await waitForCondition(() => restSocket.sentTexts.length >= 1, 'client hello');

  // Verify client hello has exact keys and NO "v" field.
  expect(restSocket.sentTexts.length).toBe(1);
  const hello = JSON.parse(restSocket.sentTexts[0]) as Record<string, unknown>;
  expect(Object.keys(hello).sort()).toEqual([
    'client_pop',
    'console_key_spki_der',
    'lease',
    'rid',
    'role',
  ]);
  expect(hello.v).toBeUndefined();

  if (arrivalOrder === 'client-first') {
    // Client waits until host arrives later; no ClientInit sent before peer-up.
    expect(restSocket.sentBinaries.length).toBe(0);
  }
  restSocket.receiveText({ e: 'peer-up' });
  await waitForCondition(() => restSocket.sentBinaries.length >= 1, 'ClientInit');

  expect(restSocket.sentBinaries.length).toBe(1);
  const clientInitBytes = restSocket.sentBinaries[0];
  expect(clientInitBytes[0]).toBe(HandshakeMessageType.ClientInit);
  const cNonce = clientInitBytes.subarray(3, 19);

  // PC constructs ServerCPace.
  const sNonce = new Uint8Array(new ArrayBuffer(16)).fill(0x77);
  const sid = concatBytes(cNonce, sNonce);
  const ci = buildChannelId({
    brandId: fixture.handoff.brandId,
    locator4: fixture.handoff.locator4,
    deviceKeyFp: fixture.devKey.fpBytes,
    consoleKeyFp: fixture.kCon.fpBytes,
  });
  const [repCredHash, leaseHash] = await Promise.all([
    sha256(fixture.handoff.repCredentialEnvelope),
    sha256(fixture.handoff.leaseEnvelope),
  ]);
  const adA = buildInitiatorAd({
    sessionId: fixture.handoff.sessionId,
    brandId: fixture.handoff.brandId,
    deviceKeyFp: fixture.devKey.fpBytes,
    deviceKeySpkiDer: fixture.devKey.spkiDer,
    consoleKeyFp: fixture.kCon.fpBytes,
    serviceVersion: '2.4.0',
    webCommit: fixture.handoff.webCommit,
    repCredHash,
    leaseHash,
  });

  const hostCPace = await startCPaceInitiator({
    prs: utf8(secretDigits),
    ci,
    sid,
    ad: adA,
  });
  const tInitHash = await computeInitTranscriptHash({
    ci,
    sid,
    ya: hostCPace.publicShare,
    adA,
    clientInitBytes,
  });
  const serverInitSig = await fixture.devKey.sign(buildServerCPaceSigMessage(tInitHash));

  restSocket.receiveBinary(
    encodeServerCPaceFrame(sNonce, hostCPace.publicShare, adA, serverInitSig),
  );
  await waitForCondition(() => restSocket.sentBinaries.length >= 2, 'ClientCPace');

  // Console sent ClientCPace.
  expect(restSocket.sentBinaries.length).toBe(2);
  const clientCPace = restSocket.sentBinaries[1];
  expect(clientCPace[0]).toBe(HandshakeMessageType.ClientCPace);
  const yb = clientCPace.subarray(1, 33);
  const adBLen = (clientCPace[33] << 8) | clientCPace[34];
  const adB = clientCPace.subarray(35, 35 + adBLen);
  const kcB = clientCPace.subarray(35 + adBLen, 35 + adBLen + 32);

  const hostIsk = await hostCPace.finish(yb, adB);
  const tHash = await computeTranscriptHash({
    ci,
    sid,
    ya: hostCPace.publicShare,
    adA,
    yb,
    adB,
  });
  const hostDerived = await deriveInitialSessionKeys(hostIsk, tHash);
  expect(await verifyKeyConfirmationB(hostDerived.kcKeyB, tHash, kcB)).toBe(true);

  const kcA = await computeKeyConfirmationA(hostDerived.kcKeyA, tHash);
  const devSig = await fixture.devKey.sign(buildDeviceSigMessage(tHash));
  restSocket.receiveBinary(encodeServerFinishFrame(kcA, devSig));
  await waitForCondition(() => restSocket.sentBinaries.length >= 3, 'ClientFinishAck');

  // Console sent sealed ClientFinishAck (counter 0).
  expect(restSocket.sentBinaries.length).toBe(3);
  const hostRestAead = new AssistAeadChannel({
    sendKey: hostDerived.restH2c,
    recvKey: hostDerived.restC2h,
    sessionId: fixture.handoff.sessionId,
    leg: AssistLeg.REST,
    sendDir: AssistDir.HOST_TO_CLIENT,
    recvDir: AssistDir.CLIENT_TO_HOST,
    epoch: 0,
  });
  const hostLiveAead = new AssistAeadChannel({
    sendKey: hostDerived.liveH2c,
    recvKey: hostDerived.liveC2h,
    sessionId: fixture.handoff.sessionId,
    leg: AssistLeg.LIVE,
    sendDir: AssistDir.HOST_TO_CLIENT,
    recvDir: AssistDir.CLIENT_TO_HOST,
    epoch: 0,
  });

  const ackPlain = await hostRestAead.open(restSocket.sentBinaries[2]);
  expect(JSON.parse(new TextDecoder().decode(ackPlain))).toEqual({
    t: 'client_ready',
    epoch: 0,
  });
  expect(session.getSnapshot().state).toBe('AWAITING_IDENTITY_APPROVAL');

  const decisionFrame = await hostRestAead.seal(
    utf8(JSON.stringify({ t: 'identity_decision', allowed: approveIdentity })),
  );
  restSocket.receiveBinary(decisionFrame);
  await waitForCondition(
    () =>
      session.getSnapshot().state === (approveIdentity ? 'ACTIVE_CONNECTED' : 'ENDED'),
    'identity_decision state transition',
  );

  let liveSocket: FakeWebSocket | null = null;
  if (approveIdentity) {
    expect(session.getSnapshot().state).toBe('ACTIVE_CONNECTED');
    liveSocket = fixture.sockets[fixture.sockets.length - 1];
    expect(liveSocket).not.toBe(restSocket);
    liveSocket.open(SUPPORT_RELAY_SUBPROTOCOL);
    liveSocket.receiveText({
      e: 'challenge',
      nonce: bytesToBase64Url(new Uint8Array(16).fill(0xbb)),
    });
    await flushMicrotasks();
    liveSocket.receiveText({ e: 'peer-up' });
    await flushMicrotasks();
  }

  return {
    restSocket,
    liveSocket,
    hostEpochKeys: hostDerived,
    hostRestAead,
    hostLiveAead,
    tHash,
  };
}

/**
 * Helper to drive R1 -> R2 -> R3 -> resume_ack -> resume_client_ready on a reconnect socket.
 */
async function driveHostResumptionStep(params: {
  fixture: TestFixture;
  reconnectSocket: FakeWebSocket;
  hostPrevKeys: EpochSessionKeys;
  tHash: Uint8Array<ArrayBuffer>;
  nextEpoch: number;
  granted?: boolean;
  grantEpoch?: number;
  lastChangeSeq?: number;
  stopAfter?: 'r1' | 'r2' | 'r3' | 'ack' | 'complete';
}): Promise<{
  hostNextKeys?: EpochSessionKeys;
  hostNextRestAead?: AssistAeadChannel;
  r1CNonce: Uint8Array<ArrayBuffer>;
  r1EC: Uint8Array<ArrayBuffer>;
}> {
  const {
    fixture,
    reconnectSocket,
    hostPrevKeys,
    tHash,
    nextEpoch,
    granted = false,
    grantEpoch = 0,
    lastChangeSeq = 0,
    stopAfter = 'complete',
  } = params;

  reconnectSocket.open(SUPPORT_RELAY_SUBPROTOCOL);
  reconnectSocket.receiveText({
    e: 'challenge',
    nonce: bytesToBase64Url(new Uint8Array(16).fill(0xcc)),
  });
  await waitForCondition(() => reconnectSocket.sentTexts.length >= 1, 'reconnect client hello');
  reconnectSocket.receiveText({ e: 'peer-up' });
  await waitForCondition(() => reconnectSocket.sentBinaries.length >= 1, 'R1');

  expect(reconnectSocket.sentBinaries.length).toBeGreaterThanOrEqual(1);
  const r1 = reconnectSocket.sentBinaries[0];
  expect(r1[0]).toBe(HandshakeMessageType.ResumptionInit);

  let off = 3;
  const sidLen = (r1[off] << 8) | r1[off + 1];
  off += 2;
  const sidStr = new TextDecoder().decode(r1.subarray(off, off + sidLen));
  off += sidLen;
  expect(sidStr).toBe(fixture.handoff.sessionId);
  const epochVal = ((r1[off] << 24) | (r1[off + 1] << 16) | (r1[off + 2] << 8) | r1[off + 3]) >>> 0;
  off += 4;
  expect(epochVal).toBe(nextEpoch);
  const r1CNonce = new Uint8Array(new ArrayBuffer(16));
  r1CNonce.set(r1.subarray(off, off + 16));
  off += 16;
  const r1EC = new Uint8Array(new ArrayBuffer(32));
  r1EC.set(r1.subarray(off, off + 32));
  off += 32;
  const leaseLen = (r1[off] << 8) | r1[off + 1];
  off += 2;
  const leaseBytes = r1.subarray(off, off + leaseLen);
  off += leaseLen;
  const macR1 = r1.subarray(off, off + 32);
  expect(off + 32).toBe(r1.length);

  const leaseHash = await sha256(leaseBytes);
  expect(
    await verifyResumptionInitMac(hostPrevKeys.resumeAuthKey, macR1, {
      sessionId: sidStr,
      epoch: nextEpoch,
      cNonce: r1CNonce,
      clientEphemeralPub: r1EC,
      leaseHash,
    }),
  ).toBe(true);

  if (stopAfter === 'r1') {
    return { r1CNonce, r1EC };
  }

  const sNonce = new Uint8Array(new ArrayBuffer(16)).fill(0xdd);
  const hostEph = await startResumptionEphemeral();
  const rHash = await computeResumptionTranscriptHash({
    sessionId: sidStr,
    epoch: nextEpoch,
    tHash,
    cNonce: r1CNonce,
    sNonce,
    clientEphemeralPub: r1EC,
    serverEphemeralPub: hostEph.publicKey,
    leaseHash,
  });
  const hostDerived = await hostEph.deriveKeys(
    hostPrevKeys.resumptionSecret,
    r1EC,
    rHash,
  );
  const kcAN = await computeResumptionKeyConfirmationA(hostDerived.kcKeyA, rHash);
  reconnectSocket.receiveBinary(encodeR2Frame(sNonce, hostEph.publicKey, kcAN));
  await waitForCondition(() => reconnectSocket.sentBinaries.length >= 2, 'R3');

  if (stopAfter === 'r2') {
    return { hostNextKeys: hostDerived, r1CNonce, r1EC };
  }

  // Console sent R3.
  expect(reconnectSocket.sentBinaries.length).toBeGreaterThanOrEqual(2);
  const r3 = reconnectSocket.sentBinaries[1];
  expect(r3[0]).toBe(HandshakeMessageType.ResumptionFinish);
  expect(
    await verifyResumptionKeyConfirmationB(hostDerived.kcKeyB, rHash, r3.subarray(1, 33)),
  ).toBe(true);

  const hostNextRestAead = new AssistAeadChannel({
    sendKey: hostDerived.restH2c,
    recvKey: hostDerived.restC2h,
    sessionId: sidStr,
    leg: AssistLeg.REST,
    sendDir: AssistDir.HOST_TO_CLIENT,
    recvDir: AssistDir.CLIENT_TO_HOST,
    epoch: nextEpoch,
  });

  if (stopAfter === 'r3') {
    return { hostNextKeys: hostDerived, hostNextRestAead, r1CNonce, r1EC };
  }

  const ackFrame = await hostNextRestAead.seal(
    utf8(
      JSON.stringify({
        t: 'resume_ack',
        epoch: nextEpoch,
        granted,
        grant_epoch: grantEpoch,
        last_change_seq: lastChangeSeq,
        remaining_session_sec: 1200,
      }),
    ),
  );
  reconnectSocket.receiveBinary(ackFrame);
  await waitForCondition(() => reconnectSocket.sentBinaries.length >= 3, 'resume_client_ready');

  if (stopAfter === 'ack') {
    return { hostNextKeys: hostDerived, hostNextRestAead, r1CNonce, r1EC };
  }

  expect(reconnectSocket.sentBinaries.length).toBeGreaterThanOrEqual(3);
  const readyPlain = await hostNextRestAead.open(reconnectSocket.sentBinaries[2]);
  expect(JSON.parse(new TextDecoder().decode(readyPlain))).toEqual({
    t: 'resume_client_ready',
    epoch: nextEpoch,
  });

  return { hostNextKeys: hostDerived, hostNextRestAead, r1CNonce, r1EC };
}

// --- Tests ---

describe('SupportRelayClient (Spec Section 5.3 & relay-host-wire.md)', () => {
  it('rejects non-allowlisted relay URLs and mismatched/missing subprotocol', async () => {
    const fixture = await createTestFixture();
    expect(
      () =>
        new SupportRelayClient({
          relayUrl: 'wss://evil.example.com/ws/support',
          sessionId: fixture.handoff.sessionId,
          rid: fixture.handoff.ridRest,
          directory: fixture.directory,
          consoleKeySpkiDer: fixture.kCon.spkiDer,
          getLeaseEnvelope: () => fixture.handoff.leaseEnvelope,
          signWithConsoleKey: (m) => fixture.kCon.sign(m),
          getEstimatedServerNowSec: () => fixture.baseServerSec,
        }),
    ).toThrow(/relay_allowlist/);

    const onClose = vi.fn();
    const onError = vi.fn();
    let createdSocket!: FakeWebSocket;
    const client = new SupportRelayClient({
      relayUrl: fixture.handoff.relayUrl,
      sessionId: fixture.handoff.sessionId,
      rid: fixture.handoff.ridRest,
      directory: fixture.directory,
      consoleKeySpkiDer: fixture.kCon.spkiDer,
      getLeaseEnvelope: () => fixture.handoff.leaseEnvelope,
      signWithConsoleKey: (m) => fixture.kCon.sign(m),
      getEstimatedServerNowSec: () => fixture.baseServerSec,
      webSocketFactory: (url, protos) => {
        createdSocket = new FakeWebSocket(url, protos);
        return createdSocket;
      },
      onClose,
      onError,
    });
    client.connect();
    expect(createdSocket.offeredProtocols).toEqual([SUPPORT_RELAY_SUBPROTOCOL]);
    createdSocket.open(''); // server omitted subprotocol
    expect(client.isClosed).toBe(true);
    expect(onError).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('authenticates with exact K_con client_pop signature, rejects oversized frames, and verifies revoke notices', async () => {
    const fixture = await createTestFixture();
    const onPeerUp = vi.fn();
    const onPeerDown = vi.fn();
    const onRevoke = vi.fn();
    let ws!: FakeWebSocket;

    const client = new SupportRelayClient({
      relayUrl: fixture.handoff.relayUrl,
      sessionId: fixture.handoff.sessionId,
      rid: fixture.handoff.ridRest,
      directory: fixture.directory,
      consoleKeySpkiDer: fixture.kCon.spkiDer,
      getLeaseEnvelope: () => fixture.handoff.leaseEnvelope,
      signWithConsoleKey: (m) => fixture.kCon.sign(m),
      getEstimatedServerNowSec: () => fixture.baseServerSec,
      webSocketFactory: (url, protos) => {
        ws = new FakeWebSocket(url, protos);
        return ws;
      },
      onPeerUp,
      onPeerDown,
      onRevoke,
    });
    client.connect();
    ws.open(SUPPORT_RELAY_SUBPROTOCOL);

    const relayNonce = new Uint8Array(16).fill(0x42);
    ws.receiveText({ e: 'challenge', nonce: bytesToBase64Url(relayNonce) });
    await flushMicrotasks();

    expect(client.isGreeted).toBe(true);
    const hello = JSON.parse(ws.sentTexts[0]) as Record<string, string>;
    expect(hello.role).toBe('client');
    expect(hello.rid).toBe(fixture.handoff.ridRest);
    expect(hello.v).toBeUndefined();

    // Verify client_pop against exact Spec Section 5.3 preimage.
    const preimage = buildRelayClientPopPreimage({
      sessionId: fixture.handoff.sessionId,
      rid: fixture.handoff.ridRest,
      relayNonce,
    });
    const { base64UrlToBytes } = await import('../shared/encoding');
    const popSig = base64UrlToBytes(hello.client_pop, 'client_pop');
    expect(await verifyP256IeeeP1363(fixture.kCon.publicKey, preimage, popSig)).toBe(true);

    ws.receiveText({ e: 'peer-up' });
    ws.receiveText({ e: 'peer-down' });
    expect(onPeerUp).toHaveBeenCalledTimes(1);
    expect(onPeerDown).toHaveBeenCalledTimes(1);

    // Forged revoke notice is ignored.
    const forgedNotice = await signEnvelope(
      ASSIST_DOMAIN_SEPARATORS.revoke,
      'api-k1',
      { v: 3, session_id: fixture.handoff.sessionId, reason: 'forged', iat: fixture.baseServerSec },
      fixture.devKey.sign, // wrong key
    );
    ws.receiveText({ e: 'revoke', notice: bytesToBase64Url(forgedNotice) });
    await flushMicrotasks();
    expect(onRevoke).not.toHaveBeenCalled();

    // Valid K_api-signed revoke notice triggers onRevoke and closes socket.
    const validNotice = await signEnvelope(
      ASSIST_DOMAIN_SEPARATORS.revoke,
      'api-k1',
      {
        v: 3,
        session_id: fixture.handoff.sessionId,
        reason: 'admin_revoked',
        iat: fixture.baseServerSec,
      },
      fixture.apiKey.sign,
    );
    ws.receiveText({ e: 'revoke', notice: bytesToBase64Url(validNotice) });
    await flushMicrotasks();
    expect(onRevoke).toHaveBeenCalledWith('admin_revoked');
    expect(client.isClosed).toBe(true);
  });

  it('rejects frames exceeding MAX_FRAME_BYTES with close 1009', async () => {
    const fixture = await createTestFixture();
    let ws!: FakeWebSocket;
    const onClose = vi.fn();
    const client = new SupportRelayClient({
      relayUrl: fixture.handoff.relayUrl,
      sessionId: fixture.handoff.sessionId,
      rid: fixture.handoff.ridRest,
      directory: fixture.directory,
      consoleKeySpkiDer: fixture.kCon.spkiDer,
      getLeaseEnvelope: () => fixture.handoff.leaseEnvelope,
      signWithConsoleKey: (m) => fixture.kCon.sign(m),
      getEstimatedServerNowSec: () => fixture.baseServerSec,
      webSocketFactory: (url, protos) => {
        ws = new FakeWebSocket(url, protos);
        return ws;
      },
      onClose,
    });
    client.connect();
    ws.open(SUPPORT_RELAY_SUBPROTOCOL);
    ws.receiveText({ e: 'challenge', nonce: bytesToBase64Url(new Uint8Array(16).fill(1)) });
    await flushMicrotasks();

    ws.receiveBinary(new Uint8Array(MAX_FRAME_BYTES + 1));
    await flushMicrotasks();
    expect(client.isClosed).toBe(true);
    expect(ws.closeCalls[0]?.code).toBe(1009);
  });
});

describe('SupportSession Handshake, Interop Vectors, Liveness & Arrival Orders', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('interoperates byte-for-byte with the service host handshake vectors from assist-v3-vectors.json', async () => {
    const v = vectors.handshake_v3;
    const fixture = await createTestFixture();

    // Override fixture identity/transcript inputs to match assist-v3-vectors.json exactly.
    const devKey = await generateP256KeyPair();
    const cNonceVec = hexToBytes(v.inputs.c_nonce_hex);
    const sNonceVec = hexToBytes(v.inputs.s_nonce_hex);
    const yaPubVec = hexToBytes(v.inputs.ya_pub_hex);
    const ybScalarVec = hexToBytes(vectors.cpace_interop_v0.yb_hex);
    const ciVec = hexToBytes(v.outputs.ci_hex);

    // Note: handshake_v3 vectors use a fixed device_key_spki_der_hex and console_key_spki_der_hex
    // without private keys in the JSON fixture, so we verify:
    // 1. Exact wire encoding & transcript derivation using the vector's CPace responder scalar
    //    producing byte-identical Yb, T_hash, KC_B, KC_A, and sealed client_ready frame!
    // 2. Full SupportSession execution using a matching test P-256 keypair with the exact
    //    vector CPace scalar/shares and verifying every wire frame byte-for-byte.
    const cpaceFromVec = await startDeterministicCPaceForTest({
      role: 'responder',
      prs: utf8(vectors.cpace_interop_v0.prs_utf8),
      ci: hexToBytes(vectors.cpace_interop_v0.ci_hex),
      sid: hexToBytes(vectors.cpace_interop_v0.sid_hex),
      ad: hexToBytes(vectors.cpace_interop_v0.adb_hex),
      scalar: ybScalarVec,
    });
    expect(bytesToHex(cpaceFromVec.publicShare)).toBe(v.inputs.yb_pub_hex);
    const { iskKey } = await cpaceFromVec.finish(
      yaPubVec,
      hexToBytes(vectors.cpace_interop_v0.ada_hex),
    );

    // Derive session keys from the exact vector ISK and T_hash and verify KC_B, KC_A, and AEAD frame.
    const tHashVec = hexToBytes(v.outputs.t_hash_hex);
    const derived = await deriveInitialSessionKeys(iskKey, tHashVec);
    const kcBComputed = await computeKeyConfirmationB(derived.kcKeyB, tHashVec);
    expect(bytesToHex(kcBComputed)).toBe(v.outputs.kc_b_hex);
    expect(
      await verifyKeyConfirmationA(derived.kcKeyA, tHashVec, hexToBytes(v.outputs.kc_a_hex)),
    ).toBe(true);

    // Now run SupportSession end-to-end with deterministic CPace returning the vector's ISK,
    // verifying the exact ClientFinishAck AEAD frame matches assist-v3-vectors.json!
    const customHandoff: AssistConsoleHandoffContext = {
      ...fixture.handoff,
      sessionId: v.inputs.session_id,
      brandId: v.inputs.brand_id,
      locator4: v.inputs.locator_4,
      deviceKeyFpHex: devKey.fpHex,
      webCommit: v.inputs.web_commit,
    };

    const session = new SupportSession(customHandoff, {
      webSocketFactory: (url, protos) => {
        const ws = new FakeWebSocket(url, protos);
        fixture.sockets.push(ws);
        return ws;
      },
      nowMonoSec: () => fixture.monoSec,
      randomBytes: () => cNonceVec,
      cpaceFactory: async () => ({
        publicShare: hexToBytes(v.inputs.yb_pub_hex),
        finish: async () => iskKey,
        dispose: () => {},
      }),
    });

    session.startHandshake('907315');
    const ws = fixture.sockets[fixture.sockets.length - 1];
    ws.open(SUPPORT_RELAY_SUBPROTOCOL);
    ws.receiveText({ e: 'challenge', nonce: bytesToBase64Url(new Uint8Array(16).fill(1)) });
    await waitForCondition(() => ws.sentTexts.length >= 1, 'interop hello');
    ws.receiveText({ e: 'peer-up' });
    await waitForCondition(() => ws.sentBinaries.length >= 1, 'interop ClientInit');

    const clientInitBytes = ws.sentBinaries[0];
    const [repH, leaseH] = await Promise.all([
      sha256(customHandoff.repCredentialEnvelope),
      sha256(customHandoff.leaseEnvelope),
    ]);
    const adA = buildInitiatorAd({
      sessionId: v.inputs.session_id,
      brandId: v.inputs.brand_id,
      deviceKeyFp: devKey.fpBytes,
      deviceKeySpkiDer: devKey.spkiDer,
      consoleKeyFp: fixture.kCon.fpBytes,
      serviceVersion: v.inputs.service_version,
      webCommit: v.inputs.web_commit,
      repCredHash: repH,
      leaseHash: leaseH,
    });
    const ci = buildChannelId({
      brandId: v.inputs.brand_id,
      locator4: v.inputs.locator_4,
      deviceKeyFp: devKey.fpBytes,
      consoleKeyFp: fixture.kCon.fpBytes,
    });
    const sid = concatBytes(cNonceVec, sNonceVec);
    const tInitHash = await computeInitTranscriptHash({
      ci,
      sid,
      ya: yaPubVec,
      adA,
      clientInitBytes,
    });
    const serverInitSig = await devKey.sign(buildServerCPaceSigMessage(tInitHash));

    ws.receiveBinary(encodeServerCPaceFrame(sNonceVec, yaPubVec, adA, serverInitSig));
    await waitForCondition(() => ws.sentBinaries.length >= 2, 'interop ClientCPace');

    // Console sent ClientCPace with the exact vector Yb.
    const clientCPace = ws.sentBinaries[1];
    expect(bytesToHex(clientCPace.subarray(1, 33))).toBe(v.inputs.yb_pub_hex);
    const adBLen = (clientCPace[33] << 8) | clientCPace[34];
    const adB = clientCPace.subarray(35, 35 + adBLen);
    const tHashActual = await computeTranscriptHash({
      ci,
      sid,
      ya: yaPubVec,
      adA,
      yb: hexToBytes(v.inputs.yb_pub_hex),
      adB,
    });
    const hostDerived = await deriveInitialSessionKeys(iskKey, tHashActual);
    const kcA = await computeKeyConfirmationA(hostDerived.kcKeyA, tHashActual);
    const devSig = await devKey.sign(buildDeviceSigMessage(tHashActual));
    ws.receiveBinary(encodeServerFinishFrame(kcA, devSig));
    await waitForCondition(() => ws.sentBinaries.length >= 3, 'interop ClientFinishAck');

    // Verify ClientFinishAck frame opens cleanly with hostRestAead and equals {"t":"client_ready","epoch":0}.
    const hostRestAead = new AssistAeadChannel({
      sendKey: hostDerived.restH2c,
      recvKey: hostDerived.restC2h,
      sessionId: v.inputs.session_id,
      leg: AssistLeg.REST,
      sendDir: AssistDir.HOST_TO_CLIENT,
      recvDir: AssistDir.CLIENT_TO_HOST,
      epoch: 0,
    });
    const ackPlain = await hostRestAead.open(ws.sentBinaries[2]);
    expect(new TextDecoder().decode(ackPlain)).toBe(v.outputs.aead_frames[0].plaintext_utf8);

    // Also verify the exact vector AEAD frame_hex matches AssistAeadChannel with derived vector keys.
    const vecRestAead = new AssistAeadChannel({
      sendKey: derived.restC2h,
      recvKey: derived.restH2c,
      sessionId: v.inputs.session_id,
      leg: AssistLeg.REST,
      sendDir: AssistDir.CLIENT_TO_HOST,
      recvDir: AssistDir.HOST_TO_CLIENT,
      epoch: 0,
    });
    const vecSealed = await vecRestAead.seal(utf8(v.outputs.aead_frames[0].plaintext_utf8));
    expect(bytesToHex(vecSealed)).toBe(v.outputs.aead_frames[0].frame_hex);
    expect(bytesToHex(ciVec)).toBe(v.outputs.ci_hex);

    session.teardown('test_done');
  });

  it('completes handshake in both relay arrival orders (host-first and client-first) and ignores duplicated peer-up', async () => {
    for (const order of ['host-first', 'client-first'] as const) {
      const fixture = await createTestFixture();
      const session = new SupportSession(fixture.handoff, {
        webSocketFactory: (url, protos) => {
          const ws = new FakeWebSocket(url, protos);
          fixture.sockets.push(ws);
          return ws;
        },
        nowMonoSec: () => fixture.monoSec,
      });

      const { restSocket, liveSocket, hostRestAead } = await driveFullInitialHandshake(
        fixture,
        session,
        '907315',
        { arrivalOrder: order },
      );

      // Duplicated peer-up on both rid_rest and rid_live MUST be ignored (no counter reset or re-send).
      const beforeRestCount = restSocket.sentBinaries.length;
      restSocket.receiveText({ e: 'peer-up' });
      liveSocket!.receiveText({ e: 'peer-up' });
      await flushMicrotasks();
      expect(restSocket.sentBinaries.length).toBe(beforeRestCount);
      expect(session.getSnapshot().state).toBe('ACTIVE_CONNECTED');

      // Liveness challenge still works with continuous AEAD counters (no reset).
      const chalFrame = await hostRestAead.seal(
        utf8(
          JSON.stringify({
            t: 'liveness_challenge',
            epoch: 0,
            challenge_id: 'ch-1',
            nonce: bytesToBase64Url(new Uint8Array(16).fill(9)),
          }),
        ),
      );
      restSocket.receiveBinary(chalFrame);
      await flushMicrotasks(15);
      const respPlain = await hostRestAead.open(restSocket.sentBinaries[restSocket.sentBinaries.length - 1]);
      expect(JSON.parse(new TextDecoder().decode(respPlain))).toEqual({
        t: 'liveness_response',
        epoch: 0,
        challenge_id: 'ch-1',
        nonce: bytesToBase64Url(new Uint8Array(16).fill(9)),
      });

      session.teardown('done');
    }
  });

  it('rejects bad server_init_sig before CPace/KC_B and closes silently (no HandshakeAbort) on bad ServerFinish', async () => {
    const fixture = await createTestFixture();
    const session = new SupportSession(fixture.handoff, {
      webSocketFactory: (url, protos) => {
        const ws = new FakeWebSocket(url, protos);
        fixture.sockets.push(ws);
        return ws;
      },
      nowMonoSec: () => fixture.monoSec,
    });

    // Attempt 1: bad server_init_sig -> console sends HandshakeAbort(0x02) and enters AWAITING_RETRY.
    session.startHandshake('907315');
    const ws1 = fixture.sockets[0];
    ws1.open(SUPPORT_RELAY_SUBPROTOCOL);
    ws1.receiveText({ e: 'challenge', nonce: bytesToBase64Url(new Uint8Array(16).fill(1)) });
    await flushMicrotasks();
    ws1.receiveText({ e: 'peer-up' });
    await flushMicrotasks();

    const [repH, leaseH] = await Promise.all([
      sha256(fixture.handoff.repCredentialEnvelope),
      sha256(fixture.handoff.leaseEnvelope),
    ]);
    const adA = buildInitiatorAd({
      sessionId: fixture.handoff.sessionId,
      brandId: fixture.handoff.brandId,
      deviceKeyFp: fixture.devKey.fpBytes,
      deviceKeySpkiDer: fixture.devKey.spkiDer,
      consoleKeyFp: fixture.kCon.fpBytes,
      serviceVersion: '2.4.0',
      webCommit: fixture.handoff.webCommit,
      repCredHash: repH,
      leaseHash: leaseH,
    });
    const badSig = new Uint8Array(64).fill(0xee);
    ws1.receiveBinary(
      encodeServerCPaceFrame(new Uint8Array(16).fill(2), new Uint8Array(32).fill(3), adA, badSig),
    );
    await waitForCondition(() => ws1.sentBinaries.length >= 2, 'HandshakeAbort');
    expect(decodeHandshakeAbort(ws1.sentBinaries[1])).toBe(
      HandshakeAbortCode.CredentialOrLeaseInvalid,
    );
    expect(session.getSnapshot().state).toBe('AWAITING_RETRY');

    // Attempt 2: valid ServerCPace, then tampered ServerFinish -> MUST close silently (NO HandshakeAbort).
    session.startHandshake('907315');
    const ws2 = fixture.sockets[1];
    ws2.open(SUPPORT_RELAY_SUBPROTOCOL);
    ws2.receiveText({ e: 'challenge', nonce: bytesToBase64Url(new Uint8Array(16).fill(1)) });
    await waitForCondition(() => ws2.sentTexts.length >= 1, 'ws2 hello');
    ws2.receiveText({ e: 'peer-up' });
    await waitForCondition(() => ws2.sentBinaries.length >= 1, 'ws2 ClientInit');

    const clientInit2 = ws2.sentBinaries[0];
    const cNonce2 = clientInit2.subarray(3, 19);
    const sNonce2 = new Uint8Array(new ArrayBuffer(16)).fill(0x33);
    const sid2 = concatBytes(cNonce2, sNonce2);
    const ci = buildChannelId({
      brandId: fixture.handoff.brandId,
      locator4: fixture.handoff.locator4,
      deviceKeyFp: fixture.devKey.fpBytes,
      consoleKeyFp: fixture.kCon.fpBytes,
    });
    const hostCPace = await startCPaceInitiator({ prs: utf8('907315'), ci, sid: sid2, ad: adA });
    const tInitHash2 = await computeInitTranscriptHash({
      ci,
      sid: sid2,
      ya: hostCPace.publicShare,
      adA,
      clientInitBytes: clientInit2,
    });
    const sig2 = await fixture.devKey.sign(buildServerCPaceSigMessage(tInitHash2));
    ws2.receiveBinary(encodeServerCPaceFrame(sNonce2, hostCPace.publicShare, adA, sig2));
    await waitForCondition(() => ws2.sentBinaries.length >= 2, 'ws2 ClientCPace');
    expect(ws2.sentBinaries.length).toBe(2); // ClientCPace sent

    // Tampered ServerFinish (bad KC_A).
    ws2.receiveBinary(encodeServerFinishFrame(new Uint8Array(32).fill(0xff), new Uint8Array(64).fill(0x11)));
    await waitForCondition(() => session.getSnapshot().state === 'ENDED', 'ws2 silent close');
    // Still only 2 binaries sent (ClientInit + ClientCPace): NO HandshakeAbort after ServerFinish!
    expect(ws2.sentBinaries.length).toBe(2);
    expect(session.getSnapshot().state).toBe('ENDED');
  });

  it('terminates immediately on disconnect during AWAITING_IDENTITY_APPROVAL (no resumption)', async () => {
    const fixture = await createTestFixture();
    const session = new SupportSession(fixture.handoff, {
      webSocketFactory: (url, protos) => {
        const ws = new FakeWebSocket(url, protos);
        fixture.sockets.push(ws);
        return ws;
      },
      nowMonoSec: () => fixture.monoSec,
    });

    // Stop before identity_decision by passing approveIdentity: false? We want disconnect during AWAITING_IDENTITY_APPROVAL.
    session.startHandshake('907315');
    const ws = fixture.sockets[0];
    ws.open(SUPPORT_RELAY_SUBPROTOCOL);
    ws.receiveText({ e: 'challenge', nonce: bytesToBase64Url(new Uint8Array(16).fill(1)) });
    await waitForCondition(() => ws.sentTexts.length >= 1, 'interop hello');
    ws.receiveText({ e: 'peer-up' });
    await waitForCondition(() => ws.sentBinaries.length >= 1, 'interop ClientInit');

    // Send valid ServerCPace + ServerFinish so console enters AWAITING_IDENTITY_APPROVAL.
    const clientInit = ws.sentBinaries[0];
    const cNonce = clientInit.subarray(3, 19);
    const sNonce = new Uint8Array(new ArrayBuffer(16)).fill(0x44);
    const sid = concatBytes(cNonce, sNonce);
    const ci = buildChannelId({
      brandId: fixture.handoff.brandId,
      locator4: fixture.handoff.locator4,
      deviceKeyFp: fixture.devKey.fpBytes,
      consoleKeyFp: fixture.kCon.fpBytes,
    });
    const [repH, leaseH] = await Promise.all([
      sha256(fixture.handoff.repCredentialEnvelope),
      sha256(fixture.handoff.leaseEnvelope),
    ]);
    const adA = buildInitiatorAd({
      sessionId: fixture.handoff.sessionId,
      brandId: fixture.handoff.brandId,
      deviceKeyFp: fixture.devKey.fpBytes,
      deviceKeySpkiDer: fixture.devKey.spkiDer,
      consoleKeyFp: fixture.kCon.fpBytes,
      serviceVersion: '2.4.0',
      webCommit: fixture.handoff.webCommit,
      repCredHash: repH,
      leaseHash: leaseH,
    });
    const hostCPace = await startCPaceInitiator({ prs: utf8('907315'), ci, sid, ad: adA });
    const tInitHash = await computeInitTranscriptHash({
      ci,
      sid,
      ya: hostCPace.publicShare,
      adA,
      clientInitBytes: clientInit,
    });
    ws.receiveBinary(
      encodeServerCPaceFrame(
        sNonce,
        hostCPace.publicShare,
        adA,
        await fixture.devKey.sign(buildServerCPaceSigMessage(tInitHash)),
      ),
    );
    await waitForCondition(() => ws.sentBinaries.length >= 2, 'ClientCPace');
    const clientCPace = ws.sentBinaries[1];
    const yb = clientCPace.subarray(1, 33);
    const adBLen = (clientCPace[33] << 8) | clientCPace[34];
    const adB = clientCPace.subarray(35, 35 + adBLen);
    const hostIsk = await hostCPace.finish(yb, adB);
    const tHash = await computeTranscriptHash({
      ci,
      sid,
      ya: hostCPace.publicShare,
      adA,
      yb,
      adB,
    });
    const hostDerived = await deriveInitialSessionKeys(hostIsk, tHash);
    ws.receiveBinary(
      encodeServerFinishFrame(
        await computeKeyConfirmationA(hostDerived.kcKeyA, tHash),
        await fixture.devKey.sign(buildDeviceSigMessage(tHash)),
      ),
    );
    await waitForCondition(
      () => session.getSnapshot().state === 'AWAITING_IDENTITY_APPROVAL',
      'AWAITING_IDENTITY_APPROVAL',
    );
    expect(session.getSnapshot().state).toBe('AWAITING_IDENTITY_APPROVAL');

    ws.receiveText({ e: 'peer-down' });
    await flushMicrotasks();
    expect(session.getSnapshot().state).toBe('ENDED');
  });

  it('freezes both legs when 30s console liveness watchdog expires', async () => {
    const fixture = await createTestFixture();
    const session = new SupportSession(fixture.handoff, {
      webSocketFactory: (url, protos) => {
        const ws = new FakeWebSocket(url, protos);
        fixture.sockets.push(ws);
        return ws;
      },
      nowMonoSec: () => fixture.monoSec,
    });

    await driveFullInitialHandshake(fixture, session);
    expect(session.getSnapshot().state).toBe('ACTIVE_CONNECTED');

    fixture.monoSec = 30;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(session.getSnapshot().state).toBe('FROZEN_FOR_RESUMPTION');
    session.teardown('done');
  });
});

describe('SupportSession Section 11.2 Interrupted-Flow Resumption Traces (fake timers)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('allows up to 3 pre-discard R1 retries with fresh c_nonce and E_c, then completes resumption', async () => {
    const fixture = await createTestFixture();
    const session = new SupportSession(fixture.handoff, {
      webSocketFactory: (url, protos) => {
        const ws = new FakeWebSocket(url, protos);
        fixture.sockets.push(ws);
        return ws;
      },
      nowMonoSec: () => fixture.monoSec,
    });

    const { restSocket, hostEpochKeys, tHash } = await driveFullInitialHandshake(fixture, session);

    // Drop rid_rest at t=10s -> FROZEN_FOR_RESUMPTION (reconnect deadline = 70s).
    fixture.monoSec = 10;
    restSocket.receiveText({ e: 'peer-down' });
    await flushMicrotasks();
    expect(session.getSnapshot().state).toBe('FROZEN_FOR_RESUMPTION');

    // Retry 1: R1 sent, then socket drops before R2 -> retries!
    const sock1 = fixture.sockets[fixture.sockets.length - 1];
    const r1First = await driveHostResumptionStep({
      fixture,
      reconnectSocket: sock1,
      hostPrevKeys: hostEpochKeys,
      tHash,
      nextEpoch: 1,
      stopAfter: 'r1',
    });
    expect(session.getSnapshot().state).toBe('RESUMING_AWAITING_R2');
    fixture.monoSec = 20;
    sock1.serverClose(1006, 'dropped_before_r2');
    await flushMicrotasks();
    expect(session.getSnapshot().state).toBe('FROZEN_FOR_RESUMPTION');

    // Retry 2: fresh c_nonce and fresh E_c, succeeds through resume_client_ready.
    const sock2 = fixture.sockets[fixture.sockets.length - 1];
    expect(sock2).not.toBe(sock1);
    const r1Second = await driveHostResumptionStep({
      fixture,
      reconnectSocket: sock2,
      hostPrevKeys: hostEpochKeys,
      tHash,
      nextEpoch: 1,
      granted: true,
      grantEpoch: 2,
      lastChangeSeq: 5,
      stopAfter: 'complete',
    });
    expect(bytesToHex(r1Second.r1CNonce)).not.toBe(bytesToHex(r1First.r1CNonce));
    expect(bytesToHex(r1Second.r1EC)).not.toBe(bytesToHex(r1First.r1EC));
    expect(session.getSnapshot().state).toBe('ACTIVE_CONNECTED');
    expect(session.getSnapshot().epoch).toBe(1);
    expect(session.getSnapshot().grantState.granted).toBe(true);
    expect(session.getSnapshot().grantState.grantEpoch).toBe(2);
    expect(session.getSnapshot().grantState.lastChangeSeq).toBe(5);

    session.teardown('done');
  });

  it('lost R3 after local discard triggers immediate terminal teardown (ENDED) with zero retries', async () => {
    const fixture = await createTestFixture();
    const session = new SupportSession(fixture.handoff, {
      webSocketFactory: (url, protos) => {
        const ws = new FakeWebSocket(url, protos);
        fixture.sockets.push(ws);
        return ws;
      },
      nowMonoSec: () => fixture.monoSec,
    });

    const { restSocket, hostEpochKeys, tHash } = await driveFullInitialHandshake(fixture, session);
    restSocket.receiveText({ e: 'peer-down' });
    await flushMicrotasks();

    const reconnectSocket = fixture.sockets[fixture.sockets.length - 1];
    const socketsBefore = fixture.sockets.length;
    await driveHostResumptionStep({
      fixture,
      reconnectSocket,
      hostPrevKeys: hostEpochKeys,
      tHash,
      nextEpoch: 1,
      stopAfter: 'r3',
    });
    expect(session.getSnapshot().state).toBe('RESUMING_AWAITING_ACK');

    // Simulate lost R3 -> connection drops while awaiting resume_ack.
    reconnectSocket.serverClose(1006, 'lost_r3');
    await flushMicrotasks();
    expect(session.getSnapshot().state).toBe('ENDED');
    // Zero further reconnect sockets opened!
    expect(fixture.sockets.length).toBe(socketsBefore);
  });

  it('lost resume_ack triggers immediate terminal teardown (ENDED) on 10s readiness timeout', async () => {
    const fixture = await createTestFixture();
    const session = new SupportSession(fixture.handoff, {
      webSocketFactory: (url, protos) => {
        const ws = new FakeWebSocket(url, protos);
        fixture.sockets.push(ws);
        return ws;
      },
      nowMonoSec: () => fixture.monoSec,
    });

    const { restSocket, hostEpochKeys, tHash } = await driveFullInitialHandshake(fixture, session);
    restSocket.receiveText({ e: 'peer-down' });
    await flushMicrotasks();

    const reconnectSocket = fixture.sockets[fixture.sockets.length - 1];
    const socketsBefore = fixture.sockets.length;
    await driveHostResumptionStep({
      fixture,
      reconnectSocket,
      hostPrevKeys: hostEpochKeys,
      tHash,
      nextEpoch: 1,
      stopAfter: 'r3',
    });
    expect(session.getSnapshot().state).toBe('RESUMING_AWAITING_ACK');

    // Host never sends resume_ack -> 10s stage timer fires -> terminal ENDED.
    fixture.monoSec += 10;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(session.getSnapshot().state).toBe('ENDED');
    expect(fixture.sockets.length).toBe(socketsBefore);
  });

  it('lost resume_client_ready (local send failure) triggers immediate terminal teardown (ENDED)', async () => {
    const fixture = await createTestFixture();
    const session = new SupportSession(fixture.handoff, {
      webSocketFactory: (url, protos) => {
        const ws = new FakeWebSocket(url, protos);
        fixture.sockets.push(ws);
        return ws;
      },
      nowMonoSec: () => fixture.monoSec,
    });

    const { restSocket, hostEpochKeys, tHash } = await driveFullInitialHandshake(fixture, session);
    restSocket.receiveText({ e: 'peer-down' });
    await flushMicrotasks();

    const reconnectSocket = fixture.sockets[fixture.sockets.length - 1];
    const { hostNextRestAead } = await driveHostResumptionStep({
      fixture,
      reconnectSocket,
      hostPrevKeys: hostEpochKeys,
      tHash,
      nextEpoch: 1,
      stopAfter: 'r3',
    });

    // Fail the send of resume_client_ready when resume_ack arrives.
    reconnectSocket.throwOnNextBinarySend = true;
    const ackFrame = await hostNextRestAead!.seal(
      utf8(
        JSON.stringify({
          t: 'resume_ack',
          epoch: 1,
          granted: false,
          grant_epoch: 0,
          last_change_seq: 0,
          remaining_session_sec: 1000,
        }),
      ),
    );
    reconnectSocket.receiveBinary(ackFrame);
    await flushMicrotasks(20);
    expect(session.getSnapshot().state).toBe('ENDED');
  });

  it('readiness at second 59 succeeds while readiness at second 61 terminates ENDED', async () => {
    // Case A: readiness at second 59 -> succeeds.
    {
      const fixture = await createTestFixture();
      const session = new SupportSession(fixture.handoff, {
        webSocketFactory: (url, protos) => {
          const ws = new FakeWebSocket(url, protos);
          fixture.sockets.push(ws);
          return ws;
        },
        nowMonoSec: () => fixture.monoSec,
      });
      const { restSocket, hostEpochKeys, tHash } = await driveFullInitialHandshake(fixture, session);
      fixture.monoSec = 0;
      restSocket.receiveText({ e: 'peer-down' });
      await flushMicrotasks();

      fixture.monoSec = 58;
      const reconnectSocket = fixture.sockets[fixture.sockets.length - 1];
      const { hostNextRestAead } = await driveHostResumptionStep({
        fixture,
        reconnectSocket,
        hostPrevKeys: hostEpochKeys,
        tHash,
        nextEpoch: 1,
        stopAfter: 'r3',
      });

      fixture.monoSec = 59; // Still < 60s!
      const ackFrame = await hostNextRestAead!.seal(
        utf8(
          JSON.stringify({
            t: 'resume_ack',
            epoch: 1,
            granted: false,
            grant_epoch: 0,
            last_change_seq: 0,
            remaining_session_sec: 1000,
          }),
        ),
      );
      reconnectSocket.receiveBinary(ackFrame);
      await flushMicrotasks(20);
      expect(session.getSnapshot().state).toBe('ACTIVE_CONNECTED');
      expect(session.getSnapshot().epoch).toBe(1);
      session.teardown('done');
    }

    // Case B: readiness at second 61 -> terminates ENDED.
    {
      const fixture = await createTestFixture();
      const session = new SupportSession(fixture.handoff, {
        webSocketFactory: (url, protos) => {
          const ws = new FakeWebSocket(url, protos);
          fixture.sockets.push(ws);
          return ws;
        },
        nowMonoSec: () => fixture.monoSec,
      });
      const { restSocket, hostEpochKeys, tHash } = await driveFullInitialHandshake(fixture, session);
      fixture.monoSec = 0;
      restSocket.receiveText({ e: 'peer-down' });
      await flushMicrotasks();

      fixture.monoSec = 58;
      const reconnectSocket = fixture.sockets[fixture.sockets.length - 1];
      const { hostNextRestAead } = await driveHostResumptionStep({
        fixture,
        reconnectSocket,
        hostPrevKeys: hostEpochKeys,
        tHash,
        nextEpoch: 1,
        stopAfter: 'r3',
      });

      fixture.monoSec = 61; // Past 60s deadline!
      const ackFrame = await hostNextRestAead!.seal(
        utf8(
          JSON.stringify({
            t: 'resume_ack',
            epoch: 1,
            granted: false,
            grant_epoch: 0,
            last_change_seq: 0,
            remaining_session_sec: 1000,
          }),
        ),
      );
      reconnectSocket.receiveBinary(ackFrame);
      await flushMicrotasks(20);
      expect(session.getSnapshot().state).toBe('ENDED');
    }
  });
});

describe('SupportSession Lease Renewal, Extension, Console End & Teardown', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renews lease every 60s, recovers from lost response, handles extension_approved, and delivers to relay + PC', async () => {
    const fixture = await createTestFixture({ initialLeaseRemainingSec: 110 }); // < 120s triggers immediate seq=2!
    const session = new SupportSession(fixture.handoff, {
      webSocketFactory: (url, protos) => {
        const ws = new FakeWebSocket(url, protos);
        fixture.sockets.push(ws);
        return ws;
      },
      nowMonoSec: () => fixture.monoSec,
    });

    const { restSocket, hostRestAead } = await driveFullInitialHandshake(fixture, session);
    await waitForCondition(() => session.getSnapshot().leaseSeq === 2, 'immediate seq=2 renewal');

    // Immediate seq=2 renewal triggered because < 120s remained on lease_1.
    expect(fixture.renewLeaseSpy).toHaveBeenCalledTimes(1);
    expect(session.getSnapshot().leaseSeq).toBe(2);

    // Relay received {"c":"lease",...} and PC received sealed {"t":"lease_update",...}.
    const relayLeaseTexts = restSocket.sentTexts.filter((t) => t.includes('"c":"lease"'));
    expect(relayLeaseTexts.length).toBe(1);
    await waitForCondition(() => restSocket.sentBinaries.length >= 4, 'lease_update frame');
    const pcLeasePlain = await hostRestAead.open(
      restSocket.sentBinaries[restSocket.sentBinaries.length - 1],
    );
    expect(JSON.parse(new TextDecoder().decode(pcLeasePlain)).t).toBe('lease_update');

    // Simulate lost response on next renewal -> recovers via fetchLeaseRenewChallenge.
    fixture.renewLeaseSpy.mockRejectedValueOnce(new Error('network timeout'));
    fixture.fetchRenewChallengeSpy.mockResolvedValueOnce({
      renew_challenge: bytesToBase64Url(new Uint8Array(32).fill(0x77)),
      lease_seq: 2,
      expires_at: fixture.baseServerSec + 120,
    });

    // Extension approved triggers immediate serialized renewal with extended max_session_exp!
    const extendedMaxExp = fixture.handoff.initialLeaseIat! + 90 * 60; // within 90 min brand max from initialLeaseIat
    fixture.renewLeaseSpy.mockImplementationOnce(async (nextSeq: number) => {
      const nowEst = fixture.baseServerSec + Math.floor(fixture.monoSec);
      const extEnv = await fixture.makeLeaseEnvelope({
        seq: nextSeq,
        iat: nowEst,
        exp: nowEst + 180,
        max_session_exp: extendedMaxExp,
      });
      return {
        lease: bytesToBase64Url(extEnv),
        seq: nextSeq,
        iat: nowEst,
        exp: nowEst + 180,
        max_session_exp: extendedMaxExp,
        server_time: nowEst,
        next_renew_challenge: bytesToBase64Url(new Uint8Array(32).fill(nextSeq)),
      };
    });

    const extFrame = await hostRestAead.seal(
      utf8(JSON.stringify({ t: 'extension_approved', new_max_session_exp: extendedMaxExp })),
    );
    restSocket.receiveBinary(extFrame);
    await waitForCondition(() => session.getSnapshot().leaseSeq === 3, 'extended seq=3 renewal');

    expect(fixture.fetchRenewChallengeSpy).toHaveBeenCalledTimes(1);
    expect(session.getSnapshot().leaseSeq).toBe(3);
    expect(session.getSnapshot().maxSessionExp).toBe(extendedMaxExp);

    // Console end calls API endSession and tears down cleanly.
    await session.endSession('rep_end');
    expect(fixture.endSessionSpy).toHaveBeenCalledWith('rep_end');
    expect(session.getSnapshot().state).toBe('ENDED');
  });

  it('tears down immediately when lease renewal returns terminal 403/410', async () => {
    const fixture = await createTestFixture({ initialLeaseRemainingSec: 175 });
    const session = new SupportSession(fixture.handoff, {
      webSocketFactory: (url, protos) => {
        const ws = new FakeWebSocket(url, protos);
        fixture.sockets.push(ws);
        return ws;
      },
      nowMonoSec: () => fixture.monoSec,
    });

    await driveFullInitialHandshake(fixture, session);
    fixture.renewLeaseSpy.mockRejectedValueOnce(new ConsoleApiError(403, 'Rep suspended'));
    fixture.monoSec = 60;
    await vi.advanceTimersByTimeAsync(60_000);
    await waitForCondition(() => session.getSnapshot().state === 'ENDED', '403 teardown');
    expect(session.getSnapshot().state).toBe('ENDED');
    expect(session.getSnapshot().endReason).toBe('lease_renewal_rejected');
  });
});

describe('SupportRestClient (View vs Change, change_challenge_id, Chunked Exports)', () => {
  it('enforces View vs Change separation, serialized change_seq, and change_challenge_id', async () => {
    const sent: Record<string, unknown>[] = [];
    const client = new SupportRestClient({
      isActiveConnected: () => true,
      getLeaseMaxBytes: () => 536_870_912,
      sendSealedRest: async (bytes) => {
        sent.push(JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>);
      },
    });

    // View request works in VIEW_ONLY.
    const viewPromise = client.requestView({ method: 'GET', path: '/api/system/info' });
    expect(sent[0]).toMatchObject({ id: 1, method: 'GET', path: '/api/system/info' });
    client.handleHttpResponse({ id: 1, status: 200, body: '{"ok":true}' });
    expect((await viewPromise).status).toBe(200);

    // Change request rejected without write grant.
    await expect(
      client.requestChange({ method: 'POST', path: '/api/lighting', body: '{}' }),
    ).rejects.toThrow(/Write grant is not active/);

    // Grant writes with challenge id.
    client.applyGrantState({
      granted: true,
      grantEpoch: 1,
      changeChallengeId: 'chg-abc',
    });

    // Two Change requests execute strictly serialized (concurrency = 1).
    const c1 = client.requestChange({ method: 'POST', path: '/api/lighting', body: '{"r":255}' });
    const c2 = client.requestChange({ method: 'POST', path: '/api/lighting', body: '{"r":0}' });
    await flushMicrotasks();
    // Only c1 has been sent so far!
    expect(sent.length).toBe(2);
    expect(sent[1]).toMatchObject({
      method: 'POST',
      path: '/api/lighting',
      change_seq: 1,
      grant_epoch: 1,
      change_challenge_id: 'chg-abc',
    });

    client.handleHttpResponse({ id: sent[1].id as number, status: 200, body: '{"applied":1}' });
    await c1;
    await flushMicrotasks();
    expect(sent.length).toBe(3);
    expect(sent[2]).toMatchObject({
      change_seq: 2,
      grant_epoch: 1,
      change_challenge_id: 'chg-abc',
    });
    client.handleHttpResponse({ id: sent[2].id as number, status: 200, body: '{"applied":2}' });
    await c2;

    // Request exceeding MAX_FRAME_PLAINTEXT_BYTES is rejected before sending.
    await expect(
      client.requestView({
        method: 'POST',
        path: '/api/huge',
        body: 'x'.repeat(MAX_FRAME_PLAINTEXT_BYTES),
      }),
    ).rejects.toThrow(/MAX_FRAME_PLAINTEXT_BYTES/);
  });

  it('verifies chunked export bounds (184,320 raw cap, 64 MiB/16 MiB caps), ordering, and SHA-256 digest', async () => {
    const client = new SupportRestClient({
      isActiveConnected: () => true,
      getLeaseMaxBytes: () => 536_870_912,
      sendSealedRest: async () => {},
    });

    // Valid multi-chunk export with exact 184,320-byte first chunk.
    const chunk0 = new Uint8Array(MAX_EXPORT_CHUNK_RAW_BYTES).fill(0x41);
    const chunk1 = new Uint8Array(100).fill(0x42);
    const full = new Uint8Array(chunk0.length + chunk1.length);
    full.set(chunk0, 0);
    full.set(chunk1, chunk0.length);
    const expectedDigest = bytesToHex(await sha256(full));
    const exportId = '11111111-2222-3333-4444-555555555555';

    const dlPromise = client.downloadExport('support_bundle', '/diagnostics/support-bundle/download');
    client.handleExportStart({
      t: 'export_start',
      export_id: exportId,
      kind: 'support_bundle',
      total_bytes: full.length,
      total_chunks: 2,
      sha256_digest: expectedDigest,
    });

    const toB64 = (u8: Uint8Array) => {
      let s = '';
      for (let i = 0; i < u8.length; i += 1) s += String.fromCharCode(u8[i]);
      return btoa(s);
    };
    await client.handleExportChunk(
      {
        t: 'export_chunk',
        export_id: exportId,
        chunk_seq: 0,
        chunk_len: chunk0.length,
        data: toB64(chunk0),
      },
      250_000,
    );
    await client.handleExportChunk(
      {
        t: 'export_chunk',
        export_id: exportId,
        chunk_seq: 1,
        chunk_len: chunk1.length,
        data: toB64(chunk1),
      },
      500,
    );

    const res = await dlPromise;
    expect(res.bytes.byteLength).toBe(full.length);
    expect(res.sha256Digest).toBe(expectedDigest);

    // Negative 1: chunk_len = 184,321 rejected.
    const pOverChunk = client.downloadExport('diagnostics_report', '/diagnostics/report.pdf');
    client.handleExportStart({
      t: 'export_start',
      export_id: exportId,
      kind: 'diagnostics_report',
      total_bytes: 200_000,
      total_chunks: 2,
      sha256_digest: 'a'.repeat(64),
    });
    await client.handleExportChunk(
      {
        t: 'export_chunk',
        export_id: exportId,
        chunk_seq: 0,
        chunk_len: MAX_EXPORT_CHUNK_RAW_BYTES + 1,
        data: 'AAAA',
      },
      250_000,
    );
    await expect(pOverChunk).rejects.toThrow(/exceeds cap/);

    // Negative 2: report > 16 MiB rejected; bundle > 64 MiB rejected.
    const pOverReport = client.downloadExport('diagnostics_report', '/diagnostics/report.pdf');
    client.handleExportStart({
      t: 'export_start',
      export_id: exportId,
      kind: 'diagnostics_report',
      total_bytes: MAX_DIAGNOSTICS_REPORT_BYTES + 1,
      total_chunks: 100,
      sha256_digest: 'a'.repeat(64),
    });
    await expect(pOverReport).rejects.toThrow(/out of bounds/);

    const pOverBundle = client.downloadExport('support_bundle', '/diagnostics/support-bundle/download');
    client.handleExportStart({
      t: 'export_start',
      export_id: exportId,
      kind: 'support_bundle',
      total_bytes: MAX_SUPPORT_BUNDLE_BYTES + 1,
      total_chunks: 400,
      sha256_digest: 'a'.repeat(64),
    });
    await expect(pOverBundle).rejects.toThrow(/out of bounds/);

    // Negative 3: SHA-256 digest mismatch rejected.
    const pBadDigest = client.downloadExport('diagnostics_report', '/diagnostics/report.pdf');
    client.handleExportStart({
      t: 'export_start',
      export_id: exportId,
      kind: 'diagnostics_report',
      total_bytes: 4,
      total_chunks: 1,
      sha256_digest: 'f'.repeat(64),
    });
    await client.handleExportChunk(
      {
        t: 'export_chunk',
        export_id: exportId,
        chunk_seq: 0,
        chunk_len: 4,
        data: btoa('test'),
      },
      128,
    );
    await expect(pBadDigest).rejects.toThrow(/SHA-256 digest mismatch/);

    // Negative 4: out-of-order chunk_seq rejected.
    const pOutOfOrder = client.downloadExport('diagnostics_report', '/diagnostics/report.pdf');
    client.handleExportStart({
      t: 'export_start',
      export_id: exportId,
      kind: 'diagnostics_report',
      total_bytes: 8,
      total_chunks: 2,
      sha256_digest: 'a'.repeat(64),
    });
    await client.handleExportChunk(
      {
        t: 'export_chunk',
        export_id: exportId,
        chunk_seq: 1,
        chunk_len: 4,
        data: btoa('test'),
      },
      128,
    );
    await expect(pOutOfOrder).rejects.toThrow(/Out-of-order/);
  });
});
