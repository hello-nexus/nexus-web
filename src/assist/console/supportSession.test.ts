// Comprehensive vitest suite for Phase 1 Web Track 2 (Console Session):
// - Relay client (subprotocol, relay address, MAX_FRAME_BYTES, challenge PoP, peer-up/down, 4403)
// - CPace handshake + byte-for-byte interop test against assist-v3-vectors.json
// - AEAD channels, liveness responses + 30s watchdog, duplicated peer-up, both arrival orders
// - Resumption (R1/R2/R3, resume_ack, resume_client_ready, up to 3 pre-discard R1 retries,
//   lost R3, lost resume_ack, lost resume_client_ready, readiness at 59s vs 61s)
// - Lease renewal loop, lost-response recovery, extension_approved, console end, teardown zeroing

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
  computeResumptionKeyConfirmationA,
  computeResumptionTranscriptHash,
  computeTranscriptHash,
  deriveInitialSessionKeys,
  hexToBytes,
  MAX_FRAME_BYTES,
  sha256,
  startCPaceInitiator,
  startCPaceResponder,
  startResumptionEphemeral,
  utf8,
  verifyKeyConfirmationB,
  verifyResumptionInitMac,
  verifyResumptionKeyConfirmationB,
  wipeBytes,
  x25519ScalarMultVfy,
  type EpochSessionKeys,
  type ResumptionEphemeral,
} from '../crypto';
import {
  deriveResumptionSessionKeysFromDh,
  importX25519PrivateKeyForTest,
  startDeterministicCPaceForTest,
} from '../crypto/testing';
import { bytesToBase64Url, concatBytes, lv16, lv8 } from '../shared/encoding';
import {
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
import { CONSOLE_LIVENESS_TIMEOUT_SEC, SupportSession, type SessionPageLifecycle } from './supportSession';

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

// WebCrypto settles on the libuv thread pool, so wait on a real deadline kept under the test timeout.
const WAIT_DEADLINE_MS = 4000;

async function waitForCondition(cond: () => boolean, label = 'condition'): Promise<void> {
  const deadline = performance.now() + WAIT_DEADLINE_MS;
  while (performance.now() < deadline) {
    if (cond()) return;
    await new Promise<void>((resolve) => realSetTimeout(resolve, 2));
  }
  if (!cond()) {
    throw new Error(`Timed out waiting for ${label}`);
  }
}

/** Delivers a host frame the session answers, and waits until that answer has been sent. */
async function deliverAndAwaitReply(socket: FakeWebSocket, frame: Uint8Array, label: string): Promise<void> {
  const before = socket.sentBinaries.length;
  socket.receiveBinary(frame);
  await waitForCondition(() => socket.sentBinaries.length > before, label);
  await flushMicrotasks(5);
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
}): Promise<TestFixture> {
  const apiKey = await generateP256KeyPair();
  const devKey = await generateP256KeyPair();
  const kCon = await generateConsoleKey();

  const baseServerSec = 1_770_000_000;
  const initialRemaining = opts?.initialLeaseRemainingSec ?? 175;
  const defaultMin = opts?.defaultDurationMin ?? 60;

  const sessionId = '550e8400-e29b-41d4-a716-446655440000';
  const brandId = 'ibuypower';
  const locator4 = '4821';
  const webCommit = '0123456789abcdef0123456789abcdef01234567';
  const ridRest = bytesToBase64Url(new Uint8Array(16).fill(0x11));
  const ridLive = bytesToBase64Url(new Uint8Array(16).fill(0x22));
  const relayUrl = 'wss://relay.hellonexus.com/ws/support';

  const makeLeaseEnvelope = (overrides: Partial<Record<string, unknown>> = {}) =>
    signEnvelope(
      'nexus-assist-lease-v3',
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
    'nexus-assist-rep-cred-v3',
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
    reportedModel: 'Y70 Touch',
    repCredentialEnvelope: repCredEnvelope,
    leaseEnvelope,
    repId: 'rep-1',
    initialLeaseSeq: 1,
    initialLeaseIat: baseServerSec - (180 - initialRemaining),
    initialLeaseExp: baseServerSec + initialRemaining,
    initialLeaseMaxBytes: 536_870_912,
    maxSessionExp: baseServerSec + defaultMin * 60,
    initialRenewChallenge: bytesToBase64Url(new Uint8Array(32).fill(0x55)),
    estimatedServerNowSec: baseServerSec + 2,
    serverTimeSec: baseServerSec,
    monoReqStartSec: 0,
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
    // Client arrives before host: advance timers while parked and assert zero ClientInit
    // frames are sent until host eventually arrives with peer-up.
    fixture.monoSec += 15;
    await vi.advanceTimersByTimeAsync(15_000);
    await flushMicrotasks();
    expect(session.getSnapshot().state).toBe('CONNECTING_INITIAL');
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

function liveSend(session: SupportSession, bytes: Uint8Array): Promise<void> {
  return (session as unknown as { sendSealedLiveFrame(p: Uint8Array): Promise<void> }).sendSealedLiveFrame(bytes);
}

describe('SupportRelayClient (Spec Section 5.3 & relay-host-wire.md)', () => {
  it('rejects relay URLs that are not a support relay address and mismatched/missing subprotocol', async () => {
    const fixture = await createTestFixture();
    for (const relayUrl of [
      'ws://relay-assist.hellonexus.com/ws/support',
      'https://relay-assist.hellonexus.com/ws/support',
      'wss://relay-assist.hellonexus.com/ws',
      'wss://user:pw@relay-assist.hellonexus.com/ws/support',
      'wss://relay-assist.hellonexus.com/ws/support?x=1',
      'not a url',
    ]) {
      expect(
        () =>
          new SupportRelayClient({
            relayUrl,
            sessionId: fixture.handoff.sessionId,
            rid: fixture.handoff.ridRest,
            consoleKeySpkiDer: fixture.kCon.spkiDer,
            getLeaseEnvelope: () => fixture.handoff.leaseEnvelope,
            signWithConsoleKey: (m) => fixture.kCon.sign(m),
          }),
        relayUrl,
      ).toThrow(/not a support relay address/);
    }

    const onClose = vi.fn();
    const onError = vi.fn();
    let createdSocket!: FakeWebSocket;
    const client = new SupportRelayClient({
      relayUrl: fixture.handoff.relayUrl,
      sessionId: fixture.handoff.sessionId,
      rid: fixture.handoff.ridRest,
      consoleKeySpkiDer: fixture.kCon.spkiDer,
      getLeaseEnvelope: () => fixture.handoff.leaseEnvelope,
      signWithConsoleKey: (m) => fixture.kCon.sign(m),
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

  it('authenticates with exact K_con client_pop signature, and reports a 4403 close', async () => {
    const fixture = await createTestFixture();
    const onPeerUp = vi.fn();
    const onPeerDown = vi.fn();
    const onClose = vi.fn();
    let ws!: FakeWebSocket;

    const client = new SupportRelayClient({
      relayUrl: fixture.handoff.relayUrl,
      sessionId: fixture.handoff.sessionId,
      rid: fixture.handoff.ridRest,
      consoleKeySpkiDer: fixture.kCon.spkiDer,
      getLeaseEnvelope: () => fixture.handoff.leaseEnvelope,
      signWithConsoleKey: (m) => fixture.kCon.sign(m),
      webSocketFactory: (url, protos) => {
        ws = new FakeWebSocket(url, protos);
        return ws;
      },
      onPeerUp,
      onPeerDown,
      onClose,
    });
    client.connect();
    ws.open(SUPPORT_RELAY_SUBPROTOCOL);

    const relayNonce = new Uint8Array(16).fill(0x42);
    ws.receiveText({ e: 'challenge', nonce: bytesToBase64Url(relayNonce) });
    await waitForCondition(() => client.isGreeted, 'greeted');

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
    await flushMicrotasks();
    expect(onPeerUp).toHaveBeenCalledTimes(1);
    expect(onPeerDown).toHaveBeenCalledTimes(1);

    ws.serverClose(4403, 'revoked');
    await flushMicrotasks(20);
    expect(onClose).toHaveBeenCalledWith(4403, 'revoked');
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
      consoleKeySpkiDer: fixture.kCon.spkiDer,
      getLeaseEnvelope: () => fixture.handoff.leaseEnvelope,
      signWithConsoleKey: (m) => fixture.kCon.sign(m),
      webSocketFactory: (url, protos) => {
        ws = new FakeWebSocket(url, protos);
        return ws;
      },
      onClose,
    });
    client.connect();
    ws.open(SUPPORT_RELAY_SUBPROTOCOL);
    ws.receiveText({ e: 'challenge', nonce: bytesToBase64Url(new Uint8Array(16).fill(1)) });
    await waitForCondition(() => client.isGreeted, 'greeted');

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

  it('interoperates byte-for-byte with assist-v3-vectors.json across epoch 0 and resumption epochs 1 and 2', async () => {
    const v = vectors.handshake_v3;
    const fixture = await createTestFixture();

    // 1. Verify our real CPace responder produces the exact vector Yb and ISK.
    const cpaceFromVec = await startDeterministicCPaceForTest({
      role: 'responder',
      prs: utf8(vectors.cpace_interop_v0.prs_utf8),
      ci: hexToBytes(vectors.cpace_interop_v0.ci_hex),
      sid: hexToBytes(vectors.cpace_interop_v0.sid_hex),
      ad: hexToBytes(vectors.cpace_interop_v0.adb_hex),
      scalar: hexToBytes(vectors.cpace_interop_v0.yb_hex),
    });
    expect(bytesToHex(cpaceFromVec.publicShare)).toBe(v.inputs.yb_pub_hex);
    const { iskKey, ISK } = await cpaceFromVec.finish(
      hexToBytes(v.inputs.ya_pub_hex),
      hexToBytes(vectors.cpace_interop_v0.ada_hex),
    );
    expect(bytesToHex(ISK)).toBe(v.inputs.isk_hex);

    // 2. Run real SupportSession with the exact handshake_v3.inputs from assist-v3-vectors.json.
    // The JSON fixture publishes device_key_spki_der_hex and console_key_spki_der_hex without
    // private keys, so we capture the exact signature preimages produced by SupportSession and
    // compare every single preimage and wire frame byte-for-byte against v.outputs.
    const vecRepCredEnv = ascii('nexus-assist-v3-vector-rep-cred-envelope');
    const vecLeaseEnv0 = ascii('nexus-assist-v3-vector-lease-envelope-epoch-0');
    const vecLeaseEnv1 = ascii('nexus-assist-v3-vector-lease-envelope-epoch-1');
    const vecLeaseEnv2 = ascii('nexus-assist-v3-vector-lease-envelope-epoch-2');
    expect(bytesToHex(await sha256(vecRepCredEnv))).toBe(v.inputs.rep_cred_hash_hex);
    expect(bytesToHex(await sha256(vecLeaseEnv0))).toBe(v.inputs.lease_hash_hex);
    expect(bytesToHex(await sha256(vecLeaseEnv1))).toBe(vectors.resumption_epochs[0].inputs.lease_hash_hex);
    expect(bytesToHex(await sha256(vecLeaseEnv2))).toBe(vectors.resumption_epochs[1].inputs.lease_hash_hex);

    const signedConsoleMsgs: string[] = [];
    const verifiedDevMsgs: string[] = [];
    const origVerify = crypto.subtle.verify.bind(crypto.subtle);
    const verifySpy = vi.spyOn(crypto.subtle, 'verify').mockImplementation(
      async (alg, key, sig, data) => {
        const sigBytes = new Uint8Array(
          sig instanceof ArrayBuffer ? sig : (sig as ArrayBufferView).buffer,
        );
        if (sigBytes.length === 64 && sigBytes.every((b) => b === 0xbb)) {
          const dataBytes = new Uint8Array(
            data instanceof ArrayBuffer ? data : (data as ArrayBufferView).buffer,
            data instanceof ArrayBuffer ? 0 : (data as ArrayBufferView).byteOffset,
            data instanceof ArrayBuffer ? data.byteLength : (data as ArrayBufferView).byteLength,
          );
          verifiedDevMsgs.push(bytesToHex(dataBytes));
          return true;
        }
        return origVerify(alg, key, sig, data);
      },
    );

    const noncesQueue: Uint8Array<ArrayBuffer>[] = [
      hexToBytes(v.inputs.c_nonce_hex),
      hexToBytes(vectors.resumption_epochs[0].inputs.c_nonce_hex),
      hexToBytes(vectors.resumption_epochs[1].inputs.c_nonce_hex),
    ];
    const basepoint = new Uint8Array(new ArrayBuffer(32));
    basepoint[0] = 9;
    let resumptionStep = 0;

    try {
      const customHandoff: AssistConsoleHandoffContext = {
        ...fixture.handoff,
        sessionId: v.inputs.session_id,
        brandId: v.inputs.brand_id,
        locator4: v.inputs.locator_4,
        deviceKeyFpHex: v.inputs.device_key_fp_hex,
        consoleKeyFpHex: v.inputs.console_key_fp_hex,
        consoleKeySpkiDer: hexToBytes(v.inputs.console_key_spki_der_hex),
        repCredentialEnvelope: vecRepCredEnv,
        leaseEnvelope: vecLeaseEnv0,
        webCommit: v.inputs.web_commit,
        signWithConsoleKey: async (msg) => {
          signedConsoleMsgs.push(bytesToHex(msg));
          return new Uint8Array(new ArrayBuffer(64)).fill(0xaa);
        },
      };

      let observedCPaceSidHex = '';
      const session = new SupportSession(customHandoff, {
        webSocketFactory: (url, protos) => {
          const ws = new FakeWebSocket(url, protos);
          fixture.sockets.push(ws);
          return ws;
        },
        nowMonoSec: () => fixture.monoSec,
        randomBytes: () => {
          const next = noncesQueue.shift();
          if (!next) throw new Error('Unexpected randomBytes call');
          return next;
        },
        cpaceFactory: async (digits, sid) => {
          expect(digits).toBe(vectors.cpace_interop_v0.prs_utf8);
          observedCPaceSidHex = bytesToHex(sid);
          return {
            publicShare: cpaceFromVec.publicShare,
            finish: async (peerYa, peerAdA) => {
              expect(bytesToHex(peerYa)).toBe(v.inputs.ya_pub_hex);
              expect(bytesToHex(peerAdA)).toBe(v.outputs.ada_hex);
              return iskKey;
            },
            dispose: () => {},
          };
        },
        resumptionEphemeralFactory: async (): Promise<ResumptionEphemeral> => {
          const ep = vectors.resumption_epochs[resumptionStep++];
          const ecPriv = await importX25519PrivateKeyForTest(hexToBytes(ep.inputs.e_c_priv_hex));
          const ecPub = await x25519ScalarMultVfy(ecPriv, basepoint);
          expect(bytesToHex(ecPub)).toBe(ep.inputs.e_c_pub_hex);
          return {
            publicKey: ecPub,
            async deriveKeys(prevResumptionSecret, peerPub, rHash) {
              expect(bytesToHex(peerPub)).toBe(ep.inputs.e_s_pub_hex);
              expect(bytesToHex(rHash)).toBe(ep.outputs.r_hash_hex);
              const dh = await x25519ScalarMultVfy(ecPriv, peerPub);
              expect(bytesToHex(dh)).toBe(ep.outputs.dh_shared_hex);
              return deriveResumptionSessionKeysFromDh(prevResumptionSecret, dh, rHash);
            },
            dispose: () => {},
          };
        },
      });

      session.startHandshake('907315');
      const ws = fixture.sockets[fixture.sockets.length - 1];
      ws.open(SUPPORT_RELAY_SUBPROTOCOL);
      ws.receiveText({ e: 'challenge', nonce: bytesToBase64Url(new Uint8Array(16).fill(1)) });
      await waitForCondition(() => ws.sentTexts.length >= 1, 'interop hello');
      ws.receiveText({ e: 'peer-up' });
      await waitForCondition(() => ws.sentBinaries.length >= 1, 'interop ClientInit');

      // Verify ClientInit wire bytes and init_sig preimage byte-for-byte!
      expect(signedConsoleMsgs[1]).toBe(v.outputs.signature_preimages.init_sig_msg_hex);
      expect(bytesToHex(ws.sentBinaries[0])).toBe(v.inputs.client_init_bytes_hex);

      // Feed vector ServerCPace with exact ADa and Ya.
      const dummyDevSig = new Uint8Array(new ArrayBuffer(64)).fill(0xbb);
      ws.receiveBinary(
        encodeServerCPaceFrame(
          hexToBytes(v.inputs.s_nonce_hex),
          hexToBytes(v.inputs.ya_pub_hex),
          hexToBytes(v.outputs.ada_hex),
          dummyDevSig,
        ),
      );
      await waitForCondition(() => ws.sentBinaries.length >= 2, 'interop ClientCPace');

      // Verify server_init_sig preimage, sid, ClientCPace Yb / ADb / KC_B, and console_sig preimage byte-for-byte!
      expect(verifiedDevMsgs[0]).toBe(v.outputs.signature_preimages.server_init_sig_msg_hex);
      expect(observedCPaceSidHex).toBe(v.inputs.sid_hex);
      const clientCPace = ws.sentBinaries[1];
      expect(clientCPace[0]).toBe(HandshakeMessageType.ClientCPace);
      expect(bytesToHex(clientCPace.subarray(1, 33))).toBe(v.inputs.yb_pub_hex);
      const adBLen = (clientCPace[33] << 8) | clientCPace[34];
      const adB = clientCPace.subarray(35, 35 + adBLen);
      const kcB = clientCPace.subarray(35 + adBLen, 35 + adBLen + 32);
      expect(bytesToHex(adB)).toBe(v.outputs.adb_hex);
      expect(bytesToHex(kcB)).toBe(v.outputs.kc_b_hex);
      expect(signedConsoleMsgs[2]).toBe(v.outputs.signature_preimages.console_sig_msg_hex);

      // Feed vector ServerFinish with exact KC_A.
      ws.receiveBinary(encodeServerFinishFrame(hexToBytes(v.outputs.kc_a_hex), dummyDevSig));
      await waitForCondition(() => ws.sentBinaries.length >= 3, 'interop ClientFinishAck');

      // Verify dev_sig preimage and sealed ClientFinishAck frame_hex byte-for-byte!
      expect(verifiedDevMsgs[1]).toBe(v.outputs.signature_preimages.dev_sig_msg_hex);
      expect(bytesToHex(ws.sentBinaries[2])).toBe(v.outputs.aead_frames[0].frame_hex);

      // Feed vector identity_decision(allowed: true) frame directly into SupportSession!
      ws.receiveBinary(hexToBytes(v.outputs.aead_frames[2].frame_hex));
      await waitForCondition(() => session.getSnapshot().state === 'ACTIVE_CONNECTED', 'active');

      // Open live socket and verify epoch 0 live leg C2H and H2C AEAD frames byte-for-byte!
      const liveWs0 = fixture.sockets[fixture.sockets.length - 1];
      liveWs0.open(SUPPORT_RELAY_SUBPROTOCOL);
      liveWs0.receiveText({ e: 'challenge', nonce: bytesToBase64Url(new Uint8Array(16).fill(2)) });
      await waitForCondition(() => liveWs0.sentTexts.length >= 1, 'live0 hello');
      liveWs0.receiveText({ e: 'peer-up' });

      const liveReceived0: string[] = [];
      session.getTransport().onFrame((pt) => liveReceived0.push(new TextDecoder().decode(pt)));
      await liveSend(session, hexToBytes(v.outputs.aead_frames[3].plaintext_hex));
      expect(bytesToHex(liveWs0.sentBinaries[0])).toBe(v.outputs.aead_frames[3].frame_hex);
      liveWs0.receiveBinary(hexToBytes(v.outputs.aead_frames[4].frame_hex));
      await waitForCondition(() => liveReceived0.length >= 1, 'live0 recv');
      expect(liveReceived0[0]).toBe(v.outputs.aead_frames[4].plaintext_utf8);

      // 3. Chain SupportSession through resumption_epochs[0] (epoch 1) and [1] (epoch 2) byte-for-byte!
      let activeRestWs = ws;
      const epochLeaseEnvs = [vecLeaseEnv1, vecLeaseEnv2];
      for (let i = 0; i < vectors.resumption_epochs.length; i += 1) {
        const ep = vectors.resumption_epochs[i];
        // Update activeLeaseEnvelope to the vector's epoch lease envelope before triggering resumption.
        (session as unknown as { activeLeaseEnvelope: Uint8Array<ArrayBuffer> }).activeLeaseEnvelope =
          new Uint8Array(epochLeaseEnvs[i]);

        activeRestWs.receiveText({ e: 'peer-down' });
        await waitForCondition(
          () => session.getSnapshot().state === 'FROZEN_FOR_RESUMPTION',
          `frozen ep${ep.epoch}`,
        );

        const resumeWs = fixture.sockets[fixture.sockets.length - 1];
        resumeWs.open(SUPPORT_RELAY_SUBPROTOCOL);
        resumeWs.receiveText({ e: 'challenge', nonce: bytesToBase64Url(new Uint8Array(16).fill(3 + i)) });
        await waitForCondition(() => resumeWs.sentTexts.length >= 1, `resume ep${ep.epoch} hello`);
        resumeWs.receiveText({ e: 'peer-up' });
        await waitForCondition(() => resumeWs.sentBinaries.length >= 1, `resume ep${ep.epoch} R1`);

        // Parse R1 and verify E_c and MAC_R1 byte-for-byte against assist-v3-vectors.json!
        const r1 = resumeWs.sentBinaries[0];
        expect(r1[0]).toBe(HandshakeMessageType.ResumptionInit);
        let pos = 3;
        const sidLen = (r1[pos] << 8) | r1[pos + 1];
        pos += 2 + sidLen;
        const r1Epoch =
          ((r1[pos] << 24) | (r1[pos + 1] << 16) | (r1[pos + 2] << 8) | r1[pos + 3]) >>> 0;
        pos += 4;
        const r1CNonce = r1.subarray(pos, pos + 16);
        pos += 16;
        const r1EC = r1.subarray(pos, pos + 32);
        pos += 32;
        const leaseLen = (r1[pos] << 8) | r1[pos + 1];
        pos += 2 + leaseLen;
        const r1Mac = r1.subarray(pos, pos + 32);

        expect(r1Epoch).toBe(ep.epoch);
        expect(bytesToHex(r1CNonce)).toBe(ep.inputs.c_nonce_hex);
        expect(bytesToHex(r1EC)).toBe(ep.inputs.e_c_pub_hex);
        expect(bytesToHex(r1Mac)).toBe(ep.outputs.mac_r1_hex);

        // Feed vector R2 and verify R3 KC_B_N byte-for-byte!
        resumeWs.receiveBinary(
          concatBytes(
            new Uint8Array([HandshakeMessageType.ResumptionResponse]),
            hexToBytes(ep.inputs.s_nonce_hex),
            hexToBytes(ep.inputs.e_s_pub_hex),
            hexToBytes(ep.outputs.kc_a_hex),
          ),
        );
        await waitForCondition(() => resumeWs.sentBinaries.length >= 2, `resume ep${ep.epoch} R3`);
        const r3 = resumeWs.sentBinaries[1];
        expect(r3[0]).toBe(HandshakeMessageType.ResumptionFinish);
        expect(bytesToHex(r3.subarray(1, 33))).toBe(ep.outputs.kc_b_hex);

        // Feed vector resume_ack frame and verify resume_client_ready frame_hex byte-for-byte!
        resumeWs.receiveBinary(hexToBytes(ep.outputs.aead_frames[0].frame_hex));
        await waitForCondition(
          () => session.getSnapshot().state === 'ACTIVE_CONNECTED' && resumeWs.sentBinaries.length >= 3,
          `resume ep${ep.epoch} active`,
        );
        expect(bytesToHex(resumeWs.sentBinaries[2])).toBe(ep.outputs.aead_frames[1].frame_hex);
        expect(session.getSnapshot().epoch).toBe(ep.epoch);

        // Verify resumed live leg H2C and C2H frames byte-for-byte!
        const liveWsN = fixture.sockets[fixture.sockets.length - 1];
        liveWsN.open(SUPPORT_RELAY_SUBPROTOCOL);
        liveWsN.receiveText({ e: 'challenge', nonce: bytesToBase64Url(new Uint8Array(16).fill(10 + i)) });
        await waitForCondition(() => liveWsN.sentTexts.length >= 1, `live ep${ep.epoch} hello`);
        liveWsN.receiveText({ e: 'peer-up' });

        const liveReceivedN: string[] = [];
        const unsub = session
          .getTransport()
          .onFrame((pt) => liveReceivedN.push(new TextDecoder().decode(pt)));
        liveWsN.receiveBinary(hexToBytes(ep.outputs.aead_frames[2].frame_hex));
        await waitForCondition(() => liveReceivedN.length >= 1, `live ep${ep.epoch} recv`);
        expect(liveReceivedN[0]).toBe(ep.outputs.aead_frames[2].plaintext_utf8);
        await liveSend(session, hexToBytes(ep.outputs.aead_frames[3].plaintext_hex));
        expect(bytesToHex(liveWsN.sentBinaries[0])).toBe(ep.outputs.aead_frames[3].frame_hex);
        unsub();

        activeRestWs = resumeWs;
      }

      session.teardown('test_done');
    } finally {
      verifySpy.mockRestore();
    }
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
      await deliverAndAwaitReply(restSocket, chalFrame, 'liveness response ch-1');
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

  it('reports the session clock from the moment the customer allows it, against the signed session limit', async () => {
    const fixture = await createTestFixture();
    const session = new SupportSession(fixture.handoff, {
      webSocketFactory: (url, protos) => {
        const ws = new FakeWebSocket(url, protos);
        fixture.sockets.push(ws);
        return ws;
      },
      nowMonoSec: () => fixture.monoSec,
    });
    expect(session.getTransport().clock()).toBeNull();
    await driveFullInitialHandshake(fixture, session, '907315');
    const start = session.getTransport().clock()!;
    expect(start.elapsedSeconds).toBe(0);
    fixture.monoSec += 75;
    const later = session.getTransport().clock()!;
    expect(later.elapsedSeconds).toBe(75);
    expect(later.remainingSeconds).toBe(start.remainingSeconds - 75);
    session.teardown('done');
  });

  it('rejects bad server_init_sig before CPace/KC_B and closes silently (no HandshakeAbort) on bad ServerFinish', async () => {
    const fixture = await createTestFixture();
    const cpaceSpy = vi.spyOn(fixture.handoff, 'startCPaceHandshake');
    const session = new SupportSession(fixture.handoff, {
      webSocketFactory: (url, protos) => {
        const ws = new FakeWebSocket(url, protos);
        fixture.sockets.push(ws);
        return ws;
      },
      nowMonoSec: () => fixture.monoSec,
    });

    // Attempt 1: bad server_init_sig -> console sends HandshakeAbort(0x02) and enters AWAITING_RETRY
    // WITHOUT ever invoking CPace (Spec Section 3.5).
    session.startHandshake('907315');
    const ws1 = fixture.sockets[0];
    ws1.open(SUPPORT_RELAY_SUBPROTOCOL);
    ws1.receiveText({ e: 'challenge', nonce: bytesToBase64Url(new Uint8Array(16).fill(1)) });
    await waitForCondition(() => ws1.sentTexts.length >= 1, 'ws1 hello');
    ws1.receiveText({ e: 'peer-up' });
    await waitForCondition(() => ws1.sentBinaries.length >= 1, 'ws1 ClientInit');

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
    expect(cpaceSpy).not.toHaveBeenCalled();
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
    expect(cpaceSpy).toHaveBeenCalledTimes(1);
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

  it('allows up to 3 pre-discard R1 retries with fresh c_nonce and E_c, and terminates on 3rd failure', async () => {
    // Part A: 1st and 2nd R1 drop before R2; 3rd R1 succeeds with distinct c_nonce and E_c.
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

      // Drop rid_rest at t=10s -> FROZEN_FOR_RESUMPTION (reconnect deadline = 70s).
      fixture.monoSec = 10;
      restSocket.receiveText({ e: 'peer-down' });
      await flushMicrotasks();
      expect(session.getSnapshot().state).toBe('FROZEN_FOR_RESUMPTION');

      // Attempt 1: R1 sent, then socket drops before R2 -> retries.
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
      fixture.monoSec = 15;
      sock1.serverClose(1006, 'dropped_before_r2_1');
      await flushMicrotasks();
      expect(session.getSnapshot().state).toBe('FROZEN_FOR_RESUMPTION');

      // Attempt 2: R1 sent, then socket drops before R2 -> retries again (3rd allowed).
      const sock2 = fixture.sockets[fixture.sockets.length - 1];
      expect(sock2).not.toBe(sock1);
      const r1Second = await driveHostResumptionStep({
        fixture,
        reconnectSocket: sock2,
        hostPrevKeys: hostEpochKeys,
        tHash,
        nextEpoch: 1,
        stopAfter: 'r1',
      });
      expect(session.getSnapshot().state).toBe('RESUMING_AWAITING_R2');
      fixture.monoSec = 20;
      sock2.serverClose(1006, 'dropped_before_r2_2');
      await flushMicrotasks();
      expect(session.getSnapshot().state).toBe('FROZEN_FOR_RESUMPTION');

      // Attempt 3: fresh c_nonce and fresh E_c, succeeds through resume_client_ready.
      const sock3 = fixture.sockets[fixture.sockets.length - 1];
      expect(sock3).not.toBe(sock2);
      const r1Third = await driveHostResumptionStep({
        fixture,
        reconnectSocket: sock3,
        hostPrevKeys: hostEpochKeys,
        tHash,
        nextEpoch: 1,
        granted: true,
        grantEpoch: 2,
        lastChangeSeq: 5,
        stopAfter: 'complete',
      });
      const cNonces = new Set([
        bytesToHex(r1First.r1CNonce),
        bytesToHex(r1Second.r1CNonce),
        bytesToHex(r1Third.r1CNonce),
      ]);
      const eCs = new Set([
        bytesToHex(r1First.r1EC),
        bytesToHex(r1Second.r1EC),
        bytesToHex(r1Third.r1EC),
      ]);
      expect(cNonces.size).toBe(3);
      expect(eCs.size).toBe(3);
      expect(session.getSnapshot().state).toBe('ACTIVE_CONNECTED');
      expect(session.getSnapshot().epoch).toBe(1);

      session.teardown('done');
    }

    // Part B: all 3 pre-discard R1 attempts drop before R2 -> 4th is rejected and session terminates ENDED.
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
      fixture.monoSec = 5;
      restSocket.receiveText({ e: 'peer-down' });
      await flushMicrotasks();

      for (let attempt = 1; attempt <= 3; attempt += 1) {
        const sock = fixture.sockets[fixture.sockets.length - 1];
        await driveHostResumptionStep({
          fixture,
          reconnectSocket: sock,
          hostPrevKeys: hostEpochKeys,
          tHash,
          nextEpoch: 1,
          stopAfter: 'r1',
        });
        fixture.monoSec += 2;
        sock.serverClose(1006, `drop_${attempt}`);
        await flushMicrotasks();
      }
      expect(session.getSnapshot().state).toBe('ENDED');
      expect(session.getSnapshot().endReason).toBe('resumption_retries_exhausted');
    }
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
    fixture.monoSec += 13;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(session.getSnapshot().state).toBe('ENDED');
    expect(fixture.sockets.length).toBe(socketsBefore);
    expect(session.describeTrail()).toContain('timer_late ack_wait +3000ms');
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
    await waitForCondition(() => session.getSnapshot().state === 'ENDED', 'ENDED after failed resume_client_ready');
  });

  it('readiness at second 59 succeeds while readiness at second 61 terminates ENDED via real 60s timer', async () => {
    // Case A: advance fake timers to 58s, complete R1/R2/R3, advance to 59s -> succeeds.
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
      await vi.advanceTimersByTimeAsync(58_000);
      expect(session.getSnapshot().state).toBe('FROZEN_FOR_RESUMPTION');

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
      await vi.advanceTimersByTimeAsync(1_000);
      expect(session.getSnapshot().state).toBe('RESUMING_AWAITING_ACK');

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
      await waitForCondition(() => session.getSnapshot().state === 'ACTIVE_CONNECTED', 'ACTIVE_CONNECTED after resume_ack');
      expect(session.getSnapshot().epoch).toBe(1);
      const trail = session.describeTrail();
      expect(trail).toContain('resume_r1 sent');
      expect(trail).toMatch(/resume_r2 \d+ms after R1/);
      expect(trail).toMatch(/resume_ack \d+ms after R3/);
      session.teardown('done');
    }

    // Case B: advance fake timers past 60s while awaiting resume_ack -> 60s timer terminates ENDED!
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
      await vi.advanceTimersByTimeAsync(58_000);
      const reconnectSocket = fixture.sockets[fixture.sockets.length - 1];
      await driveHostResumptionStep({
        fixture,
        reconnectSocket,
        hostPrevKeys: hostEpochKeys,
        tHash,
        nextEpoch: 1,
        stopAfter: 'r3',
      });
      expect(session.getSnapshot().state).toBe('RESUMING_AWAITING_ACK');

      // Advance 3s (t=61s): the bounded min(10s, remaining=2s) readiness timer fires -> ENDED.
      fixture.monoSec = 61;
      await vi.advanceTimersByTimeAsync(3_000);
      expect(session.getSnapshot().state).toBe('ENDED');
    }

    // Case C: peer-up never arrives -> 60s reconnect window timer terminates ENDED automatically.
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
      const { restSocket } = await driveFullInitialHandshake(fixture, session);
      fixture.monoSec = 0;
      restSocket.receiveText({ e: 'peer-down' });
      await flushMicrotasks();
      expect(session.getSnapshot().state).toBe('FROZEN_FOR_RESUMPTION');

      fixture.monoSec = 60;
      await vi.advanceTimersByTimeAsync(60_000);
      expect(session.getSnapshot().state).toBe('ENDED');
      expect(session.getSnapshot().endReason).toBe('reconnect_deadline_expired');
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
    const sentBeforeExtension = restSocket.sentBinaries.length;
    restSocket.receiveBinary(extFrame);
    await waitForCondition(
      () => session.getSnapshot().leaseSeq === 3 && restSocket.sentBinaries.length > sentBeforeExtension,
      'extended seq=3 renewal and lease_update',
    );

    expect(fixture.fetchRenewChallengeSpy).toHaveBeenCalledTimes(1);
    expect(session.getSnapshot().leaseSeq).toBe(3);
    expect(session.getSnapshot().maxSessionExp).toBe(extendedMaxExp);

    // Advance the periodic 60s renewal timer twice (verifying scheduleNextRenewalTick reschedules!).
    // Keep max_session_exp equal to extendedMaxExp on subsequent renewals.
    fixture.renewLeaseSpy.mockImplementation(async (nextSeq: number) => {
      const nowEst = fixture.baseServerSec + Math.floor(fixture.monoSec);
      const env = await fixture.makeLeaseEnvelope({
        seq: nextSeq,
        iat: nowEst,
        exp: nowEst + 180,
        max_session_exp: extendedMaxExp,
      });
      return {
        lease: bytesToBase64Url(env),
        seq: nextSeq,
        iat: nowEst,
        exp: nowEst + 180,
        max_session_exp: extendedMaxExp,
        server_time: nowEst,
        next_renew_challenge: bytesToBase64Url(new Uint8Array(32).fill(nextSeq)),
      };
    });

    // A probe at every step keeps the liveness watchdog from freezing the session across each lease interval.
    for (const expectedSeq of [4, 5]) {
      for (let step = 0; step < 3; step += 1) {
        const sentBefore = restSocket.sentBinaries.length;
        fixture.monoSec += 20;
        await vi.advanceTimersByTimeAsync(20_000);
        if (step === 2) {
          // The renewal installs the lease, then sends the sealed lease_update to the PC.
          await waitForCondition(
            () => session.getSnapshot().leaseSeq === expectedSeq && restSocket.sentBinaries.length > sentBefore,
            `periodic seq=${expectedSeq} renewal`,
          );
        }
        const livenessFrame = await hostRestAead.seal(
          utf8(
            JSON.stringify({
              t: 'liveness_challenge',
              epoch: 0,
              challenge_id: `lc-${expectedSeq}-${step}`,
              nonce: bytesToBase64Url(new Uint8Array(16).fill(expectedSeq + step)),
            }),
          ),
        );
        await deliverAndAwaitReply(restSocket, livenessFrame, `liveness response lc-${expectedSeq}-${step}`);
      }
      expect(session.getSnapshot().leaseSeq).toBe(expectedSeq);
    }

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

describe('SupportSession page lifecycle and session trail', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function fakePage() {
    const target = new EventTarget();
    let visibility: DocumentVisibilityState = 'visible';
    const page: SessionPageLifecycle = {
      document: {
        get visibilityState() {
          return visibility;
        },
        addEventListener: target.addEventListener.bind(target),
        removeEventListener: target.removeEventListener.bind(target),
      } as SessionPageLifecycle['document'],
    };
    return {
      page,
      setHidden(hidden: boolean) {
        visibility = hidden ? 'hidden' : 'visible';
        target.dispatchEvent(new Event('visibilitychange'));
      },
      fire(type: 'freeze' | 'resume') {
        target.dispatchEvent(new Event(type));
      },
    };
  }

  async function activeSession(fp: ReturnType<typeof fakePage>) {
    const fixture = await createTestFixture();
    const session = new SupportSession(fixture.handoff, {
      webSocketFactory: (url, protos) => {
        const ws = new FakeWebSocket(url, protos);
        fixture.sockets.push(ws);
        return ws;
      },
      nowMonoSec: () => fixture.monoSec,
      pageLifecycle: fp.page,
    });
    const legs = await driveFullInitialHandshake(fixture, session);
    await flushMicrotasks();
    return { fixture, session, ...legs };
  }

  it('resumes at once when the page wakes from a freeze longer than the liveness timeout', async () => {
    const fp = fakePage();
    const { fixture, session } = await activeSession(fp);

    fp.fire('freeze');
    fixture.monoSec += CONSOLE_LIVENESS_TIMEOUT_SEC + 5;
    fp.fire('resume');
    await flushMicrotasks();

    expect(session.getSnapshot().state).toBe('FROZEN_FOR_RESUMPTION');
    expect(session.getSnapshot().lastError).toBe('page_resumed_after_freeze');
    const trail = session.describeTrail();
    expect(trail).toContain('page_frozen');
    expect(trail).toContain(`page_resumed last probe ${CONSOLE_LIVENESS_TIMEOUT_SEC + 5}s ago`);
    expect(trail).toContain('frozen_for_resumption page_resumed_after_freeze');
    session.teardown('done');
  });

  it('keeps the session running after a freeze shorter than the liveness timeout', async () => {
    const fp = fakePage();
    const { fixture, session } = await activeSession(fp);

    fp.fire('freeze');
    fixture.monoSec += CONSOLE_LIVENESS_TIMEOUT_SEC - 10;
    fp.fire('resume');
    await flushMicrotasks();

    expect(session.getSnapshot().state).toBe('ACTIVE_CONNECTED');
    session.teardown('done');
  });

  async function sendProbe(
    hostRestAead: AssistAeadChannel,
    restSocket: FakeWebSocket,
    id: string,
  ): Promise<void> {
    const frame = await hostRestAead.seal(
      utf8(
        JSON.stringify({
          t: 'liveness_challenge',
          epoch: 0,
          challenge_id: id,
          nonce: bytesToBase64Url(new Uint8Array(16).fill(7)),
        }),
      ),
    );
    await deliverAndAwaitReply(restSocket, frame, `liveness response ${id}`);
  }

  function manualSession(fixture: Awaited<ReturnType<typeof createTestFixture>>, fp: ReturnType<typeof fakePage>) {
    return new SupportSession(fixture.handoff, {
      webSocketFactory: (url, protos) => {
        const ws = new FakeWebSocket(url, protos);
        fixture.sockets.push(ws);
        return ws;
      },
      nowMonoSec: () => fixture.monoSec,
      pageLifecycle: fp.page,
    });
  }

  async function connectToGreeted(fixture: Awaited<ReturnType<typeof createTestFixture>>, session: SupportSession) {
    session.startHandshake('907315');
    const socket = fixture.sockets[fixture.sockets.length - 1];
    fixture.monoSec += 0.12;
    socket.open(SUPPORT_RELAY_SUBPROTOCOL);
    fixture.monoSec += 0.1;
    socket.receiveText({ e: 'challenge', nonce: bytesToBase64Url(new Uint8Array(16).fill(0xaa)) });
    await waitForCondition(() => socket.sentTexts.length >= 1, 'client hello');
    await flushMicrotasks(5);
    return socket;
  }

  it('records the relay leg as one line with exact ms since connect', async () => {
    const fixture = await createTestFixture();
    const session = manualSession(fixture, fakePage());
    const socket = await connectToGreeted(fixture, session);
    fixture.monoSec += 0.07;
    socket.receiveText({ e: 'peer-up' });
    await flushMicrotasks(5);
    expect(session.describeTrail()).toContain('rest_relay connected 120ms greeted 220ms peer_up 290ms');
    session.teardown('done');
  });

  it('records a leg the session closes before peer_up', async () => {
    const fixture = await createTestFixture();
    const session = manualSession(fixture, fakePage());
    await connectToGreeted(fixture, session);
    fixture.monoSec += 5;
    session.teardown('done');
    const trail = session.describeTrail();
    expect(trail).toContain('rest_relay connected 120ms greeted 220ms');
    expect(trail).not.toContain('peer_up');
  });

  it('records a probe line only when hidden or late, with the gap since the previous probe', async () => {
    const fp = fakePage();
    const { fixture, session, hostRestAead, restSocket } = await activeSession(fp);
    await flushMicrotasks(30);

    fixture.monoSec += 15;
    await sendProbe(hostRestAead, restSocket, 'p1');
    expect(session.describeTrail()).not.toContain('UTC probe');

    fp.setHidden(true);
    fixture.monoSec += 15;
    await sendProbe(hostRestAead, restSocket, 'p2');
    expect(session.describeTrail()).toMatch(/UTC probe gap 15\.0s open \d+ms answered \d+ms/);

    fp.setHidden(false);
    fixture.monoSec += 25;
    await sendProbe(hostRestAead, restSocket, 'p3');
    expect(session.describeTrail()).toContain('probe gap 25.0s');
    session.teardown('done');
  });

  it('keeps only the first 3 hidden probes per hide, plus slow or late ones', async () => {
    const fp = fakePage();
    const { fixture, session, hostRestAead, restSocket } = await activeSession(fp);
    await flushMicrotasks(30);

    fp.setHidden(true);
    for (let i = 0; i < 6; i += 1) {
      fixture.monoSec += 15;
      await sendProbe(hostRestAead, restSocket, `h${i}`);
    }
    const count = () => (session.describeTrail().match(/UTC probe /g) ?? []).length;
    expect(count()).toBe(3);

    fixture.monoSec += 25;
    await sendProbe(hostRestAead, restSocket, 'late');
    expect(count()).toBe(4);

    fp.setHidden(false);
    fp.setHidden(true);
    fixture.monoSec += 15;
    await sendProbe(hostRestAead, restSocket, 'again');
    expect(count()).toBe(5);
    session.teardown('done');
  });

  it('records timer_late only when a timer fires more than a second after its due time', async () => {
    const fp = fakePage();
    const { fixture, session } = await activeSession(fp);

    fixture.monoSec += CONSOLE_LIVENESS_TIMEOUT_SEC + 3;
    await vi.advanceTimersByTimeAsync(CONSOLE_LIVENESS_TIMEOUT_SEC * 1000);
    expect(session.describeTrail()).toContain('timer_late liveness +3000ms');
    session.teardown('done');

    const onTime = await activeSession(fakePage());
    onTime.fixture.monoSec += CONSOLE_LIVENESS_TIMEOUT_SEC;
    await vi.advanceTimersByTimeAsync(CONSOLE_LIVENESS_TIMEOUT_SEC * 1000);
    expect(onTime.session.describeTrail()).not.toContain('timer_late');
    onTime.session.teardown('done');
  });

  it('records visibility, socket loss and the end reason, and stops listening once ended', async () => {
    const fp = fakePage();
    const { session, restSocket } = await activeSession(fp);

    fp.setHidden(true);
    fp.setHidden(false);
    restSocket.serverClose(4403, 'revoked');
    await flushMicrotasks();
    expect(session.getSnapshot().state).toBe('ENDED');

    const trail = session.describeTrail(['browser test']);
    const lines = trail.split('\n');
    expect(lines[0]).toBe('browser test');
    expect(trail).toContain('session 550e8400-e29b-41d4-a716-446655440000');
    expect(trail).toMatch(/UTC page_hidden\n.*UTC page_visible\n/);
    expect(trail).toMatch(/UTC ended \S+ \(Relay closed with 4403 \(revoked\)\); last probe \d+s ago/);
    expect(trail).not.toContain('907315');

    fp.fire('resume');
    expect(session.describeTrail(['browser test'])).toBe(trail);
  });
});
