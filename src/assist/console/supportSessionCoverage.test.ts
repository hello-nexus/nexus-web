// Comprehensive vitest coverage for all Spec MUSTs, Section 11.2 traces, and
// review findings (H1-H7, M1-M3, L1-L2) across SupportSession, SupportRestClient,
// SupportRelayClient, and ConsoleKeyHandle. Fake timers only, zero sleeps.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
  MAX_APP_FRAMES_PER_KEY,
  MAX_FRAME_BYTES,
  MAX_FRAMES_PER_KEY,
  sha256,
  startCPaceInitiator,
  startCPaceResponder,
  startResumptionEphemeral,
  utf8,
  verifyResumptionInitMac,
  type EpochSessionKeys,
} from '../crypto';
import type { VerifiedBrandDirectory } from '../shared/directory';
import { bytesToBase64Url, concatBytes, lv16, lv8 } from '../shared/encoding';
import { ASSIST_DOMAIN_SEPARATORS, importCanonicalP256SpkiDer } from '../shared/envelope';
import type { LeaseRenewResponse } from './consoleApi';
import { generateConsoleKey, type ConsoleKeyHandle } from './consoleCrypto';
import {
  decodeHandshakeAbort,
  encodeHandshakeAbort,
  HandshakeAbortCode,
  HandshakeMessageType,
} from './handshakeWire';
import type { AssistConsoleHandoffContext } from './sessionHandoff';
import {
  SUPPORT_RELAY_SUBPROTOCOL,
  type RelaySocketLike,
} from './supportRelayClient';
import {
  MAX_CONCURRENT_VIEW_REQUESTS,
  SupportRestClient,
} from './supportRestClient';
import {
  MAX_PRE_PEER_UP_RECONNECT_ATTEMPTS,
  MAX_RECONNECTS,
  SupportSession,
} from './supportSession';

class FakeWebSocket implements RelaySocketLike {
  readonly url: string;
  readonly offeredProtocols: string[];
  readyState = 0;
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
  return {
    publicKey: parsed.publicKey,
    privateKey: kp.privateKey,
    spkiDer: parsed.spkiDer,
    spkiB64Url: bytesToBase64Url(parsed.spkiDer),
    fpBytes: parsed.fpBytes,
    fpHex: parsed.fpHex,
    sign,
  };
}

async function signEnvelope(
  domainSep: string,
  kid: string,
  payloadObj: Record<string, unknown>,
  signFn: (msg: Uint8Array<ArrayBuffer>) => Promise<Uint8Array<ArrayBuffer>>,
): Promise<Uint8Array<ArrayBuffer>> {
  const kidLv = lv8(ascii(kid));
  const payloadLv = lv16(utf8(JSON.stringify(payloadObj)));
  const sig = await signFn(concatBytes(ascii(domainSep), kidLv, payloadLv));
  return concatBytes(kidLv, payloadLv, sig);
}

const yieldTick = (): Promise<void> =>
  new Promise((resolve) => {
    if (typeof setImmediate === 'function') {
      setImmediate(resolve);
    } else {
      queueMicrotask(resolve);
    }
  });

async function flushMicrotasks(rounds = 8): Promise<void> {
  for (let i = 0; i < rounds; i += 1) {
    await yieldTick();
  }
}

async function waitForCondition(pred: () => boolean, label = 'condition'): Promise<void> {
  for (let i = 0; i < 400; i += 1) {
    if (pred()) return;
    await yieldTick();
  }
  throw new Error(`Timed out waiting for ${label}`);
}

function encodeServerCPaceFrame(
  sNonce: Uint8Array,
  ya: Uint8Array,
  adA: Uint8Array,
  serverInitSig: Uint8Array,
): Uint8Array<ArrayBuffer> {
  return concatBytes(
    new Uint8Array([HandshakeMessageType.ServerCPace]),
    sNonce,
    ya,
    lv16(adA),
    serverInitSig,
  );
}

function encodeServerFinishFrame(
  kcA: Uint8Array,
  devSig: Uint8Array,
): Uint8Array<ArrayBuffer> {
  return concatBytes(new Uint8Array([HandshakeMessageType.ServerFinish]), kcA, devSig);
}

function encodeResumptionResponseFrame(
  sNonce: Uint8Array,
  eS: Uint8Array,
  kcAN: Uint8Array,
): Uint8Array<ArrayBuffer> {
  return concatBytes(new Uint8Array([HandshakeMessageType.ResumptionResponse]), sNonce, eS, kcAN);
}

interface FixtureOpts {
  defaultDurationMin?: number;
  maxDurationMin?: number;
  initialLeaseRemainingSec?: number;
  initialLeaseMaxBytes?: number;
  dirExpiresOffsetSec?: number;
  revokedApiKids?: string[];
  revokedWebCommits?: string[];
  omitBrandFromDir?: boolean;
}

async function createFixture(opts?: FixtureOpts) {
  const apiKey = await generateP256KeyPair();
  const devKey = await generateP256KeyPair();
  const kCon: ConsoleKeyHandle = await generateConsoleKey();

  const baseServerSec = 1_750_000_000;
  const sessionId = '550e8400-e29b-41d4-a716-446655440000';
  const brandId = 'ibuypower';
  const locator4 = '4821';
  const webCommit = '0123456789abcdef0123456789abcdef01234567';
  const ridRest = bytesToBase64Url(new Uint8Array(16).fill(0x11));
  const ridLive = bytesToBase64Url(new Uint8Array(16).fill(0x22));
  const relayUrl = 'wss://relay.hellonexus.com/ws/support';
  const defaultMin = opts?.defaultDurationMin ?? 60;
  const maxMin = opts?.maxDurationMin ?? 90;
  const initialRemaining = opts?.initialLeaseRemainingSec ?? 175;
  const initialMaxBytes = opts?.initialLeaseMaxBytes ?? 536_870_912;

  const directory: VerifiedBrandDirectory = {
    version: 5,
    issued_at: baseServerSec - 60,
    expires_at: baseServerSec + (opts?.dirExpiresOffsetSec ?? 86_400),
    global_kill_switch: false,
    revoked_api_kids: opts?.revokedApiKids ?? [],
    relay_allowlist: [relayUrl],
    api_keys: [
      {
        kid: 'api-k1',
        spki_der: apiKey.spkiB64Url,
        spkiDerBytes: apiKey.spkiDer,
        publicKey: apiKey.publicKey,
        not_before: baseServerSec - 3600,
        not_after: baseServerSec + 86_400,
        purposes: ['rep_cred', 'lease', 'revoke'],
      },
    ],
    console_bundles: {
      min_security_version: 1,
      allowed_bundles: [
        {
          web_commit: webCommit,
          security_version: 2,
          bundle_integrity_digest: 'a'.repeat(64),
        },
      ],
      revoked_web_commits: opts?.revokedWebCommits ?? [],
    },
    brands: opts?.omitBrandFromDir
      ? []
      : [
          {
            brand_id: brandId,
            brand_name: 'iBUYPOWER',
            status: 'active',
            entry_point_app_ids: ['com.ibuypower.nexus'],
            pc_proof: { min_level: 1, smbios_manufacturers: ['iBUYPOWER'], attestation_pubkeys: [] },
            session_policy: {
              default_duration_min: defaultMin,
              max_duration_min: maxMin,
              allowed_change_groups: ['lighting'],
            },
          },
        ],
    payloadDigestHex: 'b'.repeat(64),
  };

  const makeLeaseEnvelope = async (overrides: Record<string, unknown> = {}, kid = 'api-k1') =>
    signEnvelope(
      ASSIST_DOMAIN_SEPARATORS.lease,
      kid,
      {
        v: 3,
        session_id: sessionId,
        brand_id: brandId,
        rep_id: 'rep-1',
        device_key_fp: devKey.fpHex,
        console_key_fp: kCon.fpHex,
        rid_rest: ridRest,
        rid_live: ridLive,
        max_bytes: initialMaxBytes,
        seq: 1,
        iat: baseServerSec - (180 - initialRemaining),
        exp: baseServerSec + initialRemaining,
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
      rep_display_name: 'Alice',
      device_key_fp: devKey.fpHex,
      console_key_fp: kCon.fpHex,
      web_commit: webCommit,
      auth_method: 'webauthn_passkey',
      auth_time: baseServerSec - 10,
      iat: baseServerSec - 10,
      exp: baseServerSec + 600,
    },
    apiKey.sign,
  );
  const leaseEnvelope = await makeLeaseEnvelope();
  const sockets: FakeWebSocket[] = [];
  let monoSec = 0;

  const renewLeaseSpy = vi.fn(
    async (nextSeq: number): Promise<LeaseRenewResponse> => {
      const nowEst = baseServerSec + Math.floor(monoSec);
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
    initialLeaseMaxBytes: initialMaxBytes,
    maxSessionExp: baseServerSec + defaultMin * 60,
    initialRenewChallenge: bytesToBase64Url(new Uint8Array(32).fill(0x55)),
    estimatedServerNowSec: baseServerSec + 2,
    serverTimeSec: baseServerSec,
    monoReqStartSec: 0,
    directory,
    signWithConsoleKey: (msg) => kCon.sign(msg),
    renewLease: renewLeaseSpy,
    endSession: endSessionSpy,
    async startCPaceHandshake(secretDigits6: string, sid: Uint8Array) {
      const clean = secretDigits6.replace(/\s+/g, '');
      const prs = ascii(clean);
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
      return startCPaceResponder({ prs, ci, sid, ad: adB });
    },
  };

  return {
    apiKey,
    devKey,
    kCon,
    directory,
    handoff,
    sockets,
    baseServerSec,
    renewLeaseSpy,
    endSessionSpy,
    makeLeaseEnvelope,
    get monoSec() {
      return monoSec;
    },
    set monoSec(v: number) {
      monoSec = v;
    },
  };
}

async function openAndAwaitClientInit(
  fixture: Awaited<ReturnType<typeof createFixture>>,
  session: SupportSession,
  digits = '907315',
): Promise<FakeWebSocket> {
  session.startHandshake(digits);
  const ws = fixture.sockets[fixture.sockets.length - 1];
  ws.open(SUPPORT_RELAY_SUBPROTOCOL);
  ws.receiveText({ e: 'challenge', nonce: bytesToBase64Url(new Uint8Array(16).fill(1)) });
  await waitForCondition(() => ws.sentTexts.length >= 1, 'hello');
  ws.receiveText({ e: 'peer-up' });
  await waitForCondition(() => ws.sentBinaries.length >= 1, 'ClientInit');
  return ws;
}

async function driveToActive(
  fixture: Awaited<ReturnType<typeof createFixture>>,
  session: SupportSession,
  digits = '907315',
) {
  const restWs = await openAndAwaitClientInit(fixture, session, digits);
  const clientInit = restWs.sentBinaries[0];
  const cNonce = clientInit.subarray(3, 19);
  const sNonce = new Uint8Array(new ArrayBuffer(16)).fill(0x77);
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
  const hostCPace = await startCPaceInitiator({
    prs: utf8(digits.replace(/\s+/g, '')),
    ci,
    sid,
    ad: adA,
  });
  const tInitHash = await computeInitTranscriptHash({
    ci,
    sid,
    ya: hostCPace.publicShare,
    adA,
    clientInitBytes: clientInit,
  });
  restWs.receiveBinary(
    encodeServerCPaceFrame(
      sNonce,
      hostCPace.publicShare,
      adA,
      await fixture.devKey.sign(buildServerCPaceSigMessage(tInitHash)),
    ),
  );
  await waitForCondition(() => restWs.sentBinaries.length >= 2, 'ClientCPace');
  const clientCPace = restWs.sentBinaries[1];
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
  const hostKeys: EpochSessionKeys = await deriveInitialSessionKeys(hostIsk, tHash);
  restWs.receiveBinary(
    encodeServerFinishFrame(
      await computeKeyConfirmationA(hostKeys.kcKeyA, tHash),
      await fixture.devKey.sign(buildDeviceSigMessage(tHash)),
    ),
  );
  await waitForCondition(() => restWs.sentBinaries.length >= 3, 'ClientFinishAck');

  const hostRestAead = new AssistAeadChannel({
    sendKey: hostKeys.restH2c,
    recvKey: hostKeys.restC2h,
    sessionId: fixture.handoff.sessionId,
    leg: AssistLeg.REST,
    sendDir: AssistDir.HOST_TO_CLIENT,
    recvDir: AssistDir.CLIENT_TO_HOST,
    epoch: 0,
  });
  const hostLiveAead = new AssistAeadChannel({
    sendKey: hostKeys.liveH2c,
    recvKey: hostKeys.liveC2h,
    sessionId: fixture.handoff.sessionId,
    leg: AssistLeg.LIVE,
    sendDir: AssistDir.HOST_TO_CLIENT,
    recvDir: AssistDir.CLIENT_TO_HOST,
    epoch: 0,
  });
  await hostRestAead.open(restWs.sentBinaries[2]);

  restWs.receiveBinary(
    await hostRestAead.seal(utf8(JSON.stringify({ t: 'identity_decision', allowed: true }))),
  );
  await waitForCondition(() => session.getSnapshot().state === 'ACTIVE_CONNECTED', 'ACTIVE');
  const liveWs = fixture.sockets[fixture.sockets.length - 1];
  liveWs.open(SUPPORT_RELAY_SUBPROTOCOL);
  liveWs.receiveText({ e: 'challenge', nonce: bytesToBase64Url(new Uint8Array(16).fill(2)) });
  await waitForCondition(() => liveWs.sentTexts.length >= 1, 'live hello');
  liveWs.receiveText({ e: 'peer-up' });
  await flushMicrotasks();

  return { restWs, liveWs, hostKeys, hostRestAead, hostLiveAead, tHash };
}

describe('Group 1: Handshake, Attempt Budget (H4, L2), ADa, Low-Order Ya & Pre-Approval', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('counts HandshakeAbort in AWAITING_SERVER_CPACE against 3-attempt budget (H4), requires explicit retry, and rejects 4th startHandshake', async () => {
    const fixture = await createFixture();
    const session = new SupportSession(fixture.handoff, {
      webSocketFactory: (u, p) => {
        const ws = new FakeWebSocket(u, p);
        fixture.sockets.push(ws);
        return ws;
      },
      nowMonoSec: () => fixture.monoSec,
    });

    // Attempt 1: HandshakeAbort(0x03) -> AWAITING_RETRY, consoleAttempts === 1, NO auto-retry.
    const ws1 = await openAndAwaitClientInit(fixture, session, '907 315'); // L2 spaced PRS!
    ws1.receiveBinary(encodeHandshakeAbort(HandshakeAbortCode.AuthenticationOrKeyConfirmationFailed));
    await waitForCondition(() => session.getSnapshot().state === 'AWAITING_RETRY', 'retry 1');
    expect(session.getSnapshot().consoleAttempts).toBe(1);

    // Advance timers: MUST stay in AWAITING_RETRY without auto-reconnecting.
    const countBeforeWait = fixture.sockets.length;
    await vi.advanceTimersByTimeAsync(15_000);
    expect(session.getSnapshot().state).toBe('AWAITING_RETRY');
    expect(fixture.sockets.length).toBe(countBeforeWait);

    // Attempt 2: HandshakeAbort(0x02) -> AWAITING_RETRY, consoleAttempts === 2.
    const ws2 = await openAndAwaitClientInit(fixture, session, '907315');
    ws2.receiveBinary(encodeHandshakeAbort(HandshakeAbortCode.CredentialOrLeaseInvalid));
    await waitForCondition(() => session.getSnapshot().state === 'AWAITING_RETRY', 'retry 2');
    expect(session.getSnapshot().consoleAttempts).toBe(2);

    // Attempt 3: HandshakeAbort(0x05) -> ENDED (budget exhausted!).
    const ws3 = await openAndAwaitClientInit(fixture, session, '907315');
    ws3.receiveBinary(encodeHandshakeAbort(HandshakeAbortCode.InvalidPeerShareOrCryptoAbort));
    await waitForCondition(() => session.getSnapshot().state === 'ENDED', 'exhausted');
    expect(session.getSnapshot().consoleAttempts).toBe(3);
    expect(session.getSnapshot().endReason).toBe('attempts_exhausted');

    // 4th startHandshake is rejected.
    expect(() => session.startHandshake('907315')).toThrow(/Session has ended/);
  });

  it('terminates immediately on HandshakeAbort(0x04) and HandshakeAbort(0x01)', async () => {
    for (const code of [
      HandshakeAbortCode.OfferExpiredOrBurned,
      HandshakeAbortCode.ProtocolVersionUnsupported,
    ]) {
      const fixture = await createFixture();
      const session = new SupportSession(fixture.handoff, {
        webSocketFactory: (u, p) => {
          const ws = new FakeWebSocket(u, p);
          fixture.sockets.push(ws);
          return ws;
        },
        nowMonoSec: () => fixture.monoSec,
      });
      const ws = await openAndAwaitClientInit(fixture, session);
      ws.receiveBinary(encodeHandshakeAbort(code));
      await waitForCondition(() => session.getSnapshot().state === 'ENDED', `abort ${code}`);
      expect(session.getSnapshot().state).toBe('ENDED');
    }
  });

  it('rejects duplicate ServerCPace synchronously and wipes handshake buffers on abortAttemptForRetry (L2)', async () => {
    const fixture = await createFixture();
    const session = new SupportSession(fixture.handoff, {
      webSocketFactory: (u, p) => {
        const ws = new FakeWebSocket(u, p);
        fixture.sockets.push(ws);
        return ws;
      },
      nowMonoSec: () => fixture.monoSec,
    });
    const ws = await openAndAwaitClientInit(fixture, session);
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
    const clientInit = ws.sentBinaries[0];
    const cNonce = clientInit.subarray(3, 19);
    const sNonce = new Uint8Array(new ArrayBuffer(16)).fill(0x55);
    const sid = concatBytes(cNonce, sNonce);
    const ci = buildChannelId({
      brandId: fixture.handoff.brandId,
      locator4: fixture.handoff.locator4,
      deviceKeyFp: fixture.devKey.fpBytes,
      consoleKeyFp: fixture.kCon.fpBytes,
    });
    const hostCPace = await startCPaceInitiator({ prs: utf8('907315'), ci, sid, ad: adA });
    const tInitHash = await computeInitTranscriptHash({
      ci,
      sid,
      ya: hostCPace.publicShare,
      adA,
      clientInitBytes: clientInit,
    });
    const frame = encodeServerCPaceFrame(
      sNonce,
      hostCPace.publicShare,
      adA,
      await fixture.devKey.sign(buildServerCPaceSigMessage(tInitHash)),
    );

    // Send two ServerCPace frames back-to-back: second is processed in AWAITING_SERVER_FINISH
    // and rejected as malformed ServerFinish (terminal ENDED, no second ClientCPace).
    ws.receiveBinary(frame);
    ws.receiveBinary(frame);
    await waitForCondition(() => session.getSnapshot().state === 'ENDED', 'dup ServerCPace');
    expect(session.getSnapshot().endReason).toBe('invalid_server_finish');

    // Verify abortAttemptForRetry wipes cNonce, sNonce, clientInitBytes, tHash and nulls deviceVerifyKey.
    const fixture2 = await createFixture();
    const session2 = new SupportSession(fixture2.handoff, {
      webSocketFactory: (u, p) => {
        const s = new FakeWebSocket(u, p);
        fixture2.sockets.push(s);
        return s;
      },
      nowMonoSec: () => fixture2.monoSec,
    });
    const ws2 = await openAndAwaitClientInit(fixture2, session2);
    const internal = session2 as unknown as {
      cNonce: Uint8Array | null;
      sNonce: Uint8Array | null;
      clientInitBytes: Uint8Array | null;
      tHash: Uint8Array | null;
      deviceVerifyKey: CryptoKey | null;
    };
    const cNonceRef = internal.cNonce!;
    const initRef = internal.clientInitBytes!;
    ws2.receiveBinary(encodeHandshakeAbort(HandshakeAbortCode.CredentialOrLeaseInvalid));
    await waitForCondition(() => session2.getSnapshot().state === 'AWAITING_RETRY', 'wipe check');
    expect(internal.cNonce).toBeNull();
    expect(internal.sNonce).toBeNull();
    expect(internal.clientInitBytes).toBeNull();
    expect(internal.tHash).toBeNull();
    expect(internal.deviceVerifyKey).toBeNull();
    expect(cNonceRef.every((b) => b === 0)).toBe(true);
    expect(initRef.every((b) => b === 0)).toBe(true);
  });

  it('rejects every ServerCPace ADa mismatch and revoked web_commit', async () => {
    const otherDevKey = await generateP256KeyPair();
    const cases: Array<{
      name: string;
      revokedCommit?: boolean;
      mutateAdA: (
        base: Parameters<typeof buildInitiatorAd>[0],
      ) => Uint8Array<ArrayBuffer>;
    }> = [
      {
        name: 'protocol_version',
        mutateAdA: (b) => {
          const raw = buildInitiatorAd(b);
          // domain sep "nexus-assist-ada-v3" is 19 bytes; next 2 bytes are u16_be(0x0003)
          raw[20] = 0x04;
          return raw;
        },
      },
      { name: 'session_id', mutateAdA: (b) => buildInitiatorAd({ ...b, sessionId: '00000000-0000-4000-8000-000000000001' }) },
      { name: 'brand_id', mutateAdA: (b) => buildInitiatorAd({ ...b, brandId: 'otherbrand' }) },
      { name: 'device_key_fp', mutateAdA: (b) => buildInitiatorAd({ ...b, deviceKeyFp: otherDevKey.fpBytes }) },
      { name: 'device_key_spki_der mismatch', mutateAdA: (b) => buildInitiatorAd({ ...b, deviceKeySpkiDer: otherDevKey.spkiDer }) },
      { name: 'console_key_fp', mutateAdA: (b) => buildInitiatorAd({ ...b, consoleKeyFp: otherDevKey.fpBytes }) },
      { name: 'web_commit', mutateAdA: (b) => buildInitiatorAd({ ...b, webCommit: 'f'.repeat(40) }) },
      { name: 'revoked_web_commit', revokedCommit: true, mutateAdA: (b) => buildInitiatorAd(b) },
      { name: 'rep_cred_hash', mutateAdA: (b) => buildInitiatorAd({ ...b, repCredHash: new Uint8Array(32).fill(0xee) }) },
      { name: 'lease_hash', mutateAdA: (b) => buildInitiatorAd({ ...b, leaseHash: new Uint8Array(32).fill(0xdd) }) },
    ];

    for (const tc of cases) {
      const fixture = await createFixture({
        revokedWebCommits: tc.revokedCommit ? ['0123456789abcdef0123456789abcdef01234567'] : [],
      });
      const session = new SupportSession(fixture.handoff, {
        webSocketFactory: (u, p) => {
          const s = new FakeWebSocket(u, p);
          fixture.sockets.push(s);
          return s;
        },
        nowMonoSec: () => fixture.monoSec,
      });
      const ws = await openAndAwaitClientInit(fixture, session);
      const [repH, leaseH] = await Promise.all([
        sha256(fixture.handoff.repCredentialEnvelope),
        sha256(fixture.handoff.leaseEnvelope),
      ]);
      const badAdA = tc.mutateAdA({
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
      ws.receiveBinary(
        encodeServerCPaceFrame(
          new Uint8Array(16).fill(1),
          new Uint8Array(32).fill(9),
          badAdA,
          new Uint8Array(64).fill(0xaa),
        ),
      );
      await waitForCondition(() => session.getSnapshot().state === 'AWAITING_RETRY', tc.name);
      expect(decodeHandshakeAbort(ws.sentBinaries[1])).toBe(
        HandshakeAbortCode.CredentialOrLeaseInvalid,
      );
    }
  });

  it('aborts with HandshakeAbort(0x05) on low-order Ya including bit-255-set points', async () => {
    const lowOrderPoints = [
      new Uint8Array(32), // u0 = 0
      (() => { const p = new Uint8Array(32); p[0] = 1; p[31] = 0x80; return p; })(), // u1 | 0x80
      (() => {
        const p = new Uint8Array(32);
        p.set([0xe0, 0xeb, 0x7a, 0x7c, 0x3b, 0x41, 0xb8, 0xae, 0x16, 0x56, 0xe3, 0xfa, 0xf1, 0x9f, 0xc4, 0x6a, 0xda, 0x09, 0x8d, 0xeb, 0x9c, 0x32, 0xb1, 0xfd, 0x86, 0x62, 0x05, 0x16, 0x5f, 0x49, 0xb8, 0x80]);
        return p; // u5 | 0x80
      })(),
      (() => {
        const p = new Uint8Array(32);
        p.fill(0xff);
        p[0] = 0xed;
        p[31] = 0xff; // p - 0 = 2^255-19 with bit 255 set (u7 | 0x80)
        return p;
      })(),
    ];

    for (const badYa of lowOrderPoints) {
      const fixture = await createFixture();
      const session = new SupportSession(fixture.handoff, {
        webSocketFactory: (u, p) => {
          const s = new FakeWebSocket(u, p);
          fixture.sockets.push(s);
          return s;
        },
        nowMonoSec: () => fixture.monoSec,
      });
      const ws = await openAndAwaitClientInit(fixture, session);
      const clientInit = ws.sentBinaries[0];
      const cNonce = clientInit.subarray(3, 19);
      const sNonce = new Uint8Array(new ArrayBuffer(16)).fill(0x21);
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
      const tInitHash = await computeInitTranscriptHash({
        ci,
        sid,
        ya: badYa,
        adA,
        clientInitBytes: clientInit,
      });
      const sig = await fixture.devKey.sign(buildServerCPaceSigMessage(tInitHash));
      ws.receiveBinary(encodeServerCPaceFrame(sNonce, badYa, adA, sig));
      await waitForCondition(() => session.getSnapshot().state === 'AWAITING_RETRY', 'low-order Ya');
      expect(decodeHandshakeAbort(ws.sentBinaries[1])).toBe(
        HandshakeAbortCode.InvalidPeerShareOrCryptoAbort,
      );
    }
  });

  it('closes silently on valid KC_A + bad dev_sig, trailing-bytes ServerFinish, and rejects plaintext abort/denied/unexpected frame in AWAITING_IDENTITY_APPROVAL', async () => {
    const setupToServerFinish = async () => {
      const fixture = await createFixture();
      const session = new SupportSession(fixture.handoff, {
        webSocketFactory: (u, p) => {
          const s = new FakeWebSocket(u, p);
          fixture.sockets.push(s);
          return s;
        },
        nowMonoSec: () => fixture.monoSec,
      });
      const ws = await openAndAwaitClientInit(fixture, session);
      const clientInit = ws.sentBinaries[0];
      const cNonce = clientInit.subarray(3, 19);
      const sNonce = new Uint8Array(new ArrayBuffer(16)).fill(0x31);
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
      const hostKeys = await deriveInitialSessionKeys(hostIsk, tHash);
      const kcA = await computeKeyConfirmationA(hostKeys.kcKeyA, tHash);
      const devSig = await fixture.devKey.sign(buildDeviceSigMessage(tHash));
      return { fixture, session, ws, hostKeys, kcA, devSig };
    };

    // 1. Valid KC_A + bad dev_sig -> silent close (no HandshakeAbort).
    {
      const { session, ws, kcA } = await setupToServerFinish();
      ws.receiveBinary(encodeServerFinishFrame(kcA, new Uint8Array(64).fill(0x99)));
      await waitForCondition(() => session.getSnapshot().state === 'ENDED', 'bad dev_sig');
      expect(ws.sentBinaries.length).toBe(2);
      expect(session.getSnapshot().endReason).toBe('dev_sig_failed');
    }

    // 2. Trailing byte on ServerFinish -> silent close.
    {
      const { session, ws, kcA, devSig } = await setupToServerFinish();
      ws.receiveBinary(concatBytes(encodeServerFinishFrame(kcA, devSig), new Uint8Array([0x00])));
      await waitForCondition(() => session.getSnapshot().state === 'ENDED', 'trailing sf');
      expect(ws.sentBinaries.length).toBe(2);
      expect(session.getSnapshot().endReason).toBe('invalid_server_finish');
    }

    // 3. Plaintext HandshakeAbort after ServerFinish -> rejected as AEAD error.
    {
      const { session, ws, kcA, devSig } = await setupToServerFinish();
      ws.receiveBinary(encodeServerFinishFrame(kcA, devSig));
      await waitForCondition(
        () => session.getSnapshot().state === 'AWAITING_IDENTITY_APPROVAL',
        'awaiting approval',
      );
      ws.receiveBinary(encodeHandshakeAbort(HandshakeAbortCode.AuthenticationOrKeyConfirmationFailed));
      await waitForCondition(() => session.getSnapshot().state === 'ENDED', 'plaintext abort');
      expect(session.getSnapshot().endReason).toBe('aead_error');
    }

    // 4. identity_decision(allowed: false) -> ENDED, no rid_live, no renewal loop.
    {
      const { fixture, session, ws, hostKeys, kcA, devSig } = await setupToServerFinish();
      ws.receiveBinary(encodeServerFinishFrame(kcA, devSig));
      await waitForCondition(
        () => session.getSnapshot().state === 'AWAITING_IDENTITY_APPROVAL',
        'awaiting approval',
      );
      const hostRestAead = new AssistAeadChannel({
        sendKey: hostKeys.restH2c,
        recvKey: hostKeys.restC2h,
        sessionId: fixture.handoff.sessionId,
        leg: AssistLeg.REST,
        sendDir: AssistDir.HOST_TO_CLIENT,
        recvDir: AssistDir.CLIENT_TO_HOST,
        epoch: 0,
      });
      ws.receiveBinary(
        await hostRestAead.seal(utf8(JSON.stringify({ t: 'identity_decision', allowed: false }))),
      );
      await waitForCondition(() => session.getSnapshot().state === 'ENDED', 'declined');
      expect(fixture.sockets.length).toBe(1);
      expect(fixture.renewLeaseSpy).not.toHaveBeenCalled();
    }

    // 5. Unexpected sealed frame before identity_decision -> ENDED.
    {
      const { fixture, session, ws, hostKeys, kcA, devSig } = await setupToServerFinish();
      ws.receiveBinary(encodeServerFinishFrame(kcA, devSig));
      await waitForCondition(
        () => session.getSnapshot().state === 'AWAITING_IDENTITY_APPROVAL',
        'awaiting approval',
      );
      const hostRestAead = new AssistAeadChannel({
        sendKey: hostKeys.restH2c,
        recvKey: hostKeys.restC2h,
        sessionId: fixture.handoff.sessionId,
        leg: AssistLeg.REST,
        sendDir: AssistDir.HOST_TO_CLIENT,
        recvDir: AssistDir.CLIENT_TO_HOST,
        epoch: 0,
      });
      ws.receiveBinary(
        await hostRestAead.seal(utf8(JSON.stringify({ t: 'grant_state', granted: true, grant_epoch: 1 }))),
      );
      await waitForCondition(() => session.getSnapshot().state === 'ENDED', 'unexpected pre-approval');
      expect(session.getSnapshot().endReason).toBe('unexpected_pre_approval_frame');
      expect(fixture.sockets.length).toBe(1);
    }
  });
});

describe('Group 2: AEAD Framing, Send Errors (H3), Key-Limit Rekey (H2) & Live Leg Loss', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('freezes both legs and cancels in-flight ops on AEAD tag, dir, nonce, and counter errors on rid_rest and rid_live', async () => {
    const mutations: Array<{
      name: string;
      leg: 'rest' | 'live';
      tamper: (frame: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer>;
    }> = [
      { name: 'rest tag flip', leg: 'rest', tamper: (f) => { const c = new Uint8Array(f); c[c.length - 1] ^= 1; return c; } },
      { name: 'rest wrong dir', leg: 'rest', tamper: (f) => { const c = new Uint8Array(f); c[0] = 0x02; return c; } },
      { name: 'rest non-zero nonce[1..5]', leg: 'rest', tamper: (f) => { const c = new Uint8Array(f); c[3] = 0x01; return c; } },
      { name: 'rest non-zero nonce[9..11]', leg: 'rest', tamper: (f) => { const c = new Uint8Array(f); c[10] = 0x01; return c; } },
      { name: 'rest counter gap', leg: 'rest', tamper: (f) => { const c = new Uint8Array(f); c[8] = 5; return c; } },
      { name: 'live tag flip', leg: 'live', tamper: (f) => { const c = new Uint8Array(f); c[c.length - 1] ^= 1; return c; } },
      { name: 'live wrong dir', leg: 'live', tamper: (f) => { const c = new Uint8Array(f); c[0] = 0x02; return c; } },
      { name: 'live counter gap', leg: 'live', tamper: (f) => { const c = new Uint8Array(f); c[8] = 3; return c; } },
    ];

    for (const tc of mutations) {
      const fixture = await createFixture();
      const session = new SupportSession(fixture.handoff, {
        webSocketFactory: (u, p) => {
          const s = new FakeWebSocket(u, p);
          fixture.sockets.push(s);
          return s;
        },
        nowMonoSec: () => fixture.monoSec,
      });
      const { restWs, liveWs, hostRestAead, hostLiveAead } = await driveToActive(fixture, session);
      const pendingView = session
        .getTransport()
        .requestView({ method: 'GET', path: '/api/ping' })
        .then(
          () => null,
          (err: Error) => err,
        );
      const validFrame =
        tc.leg === 'rest'
          ? await hostRestAead.seal(utf8('{"id":999,"status":200,"body":"ok"}'))
          : await hostLiveAead.seal(utf8('{"t":"sample"}'));
      const badFrame = tc.tamper(validFrame);
      if (tc.leg === 'rest') {
        restWs.receiveBinary(badFrame);
      } else {
        liveWs.receiveBinary(badFrame);
      }
      await waitForCondition(() => session.getSnapshot().state === 'FROZEN_FOR_RESUMPTION', tc.name);
      const viewErr = await pendingView;
      expect(viewErr?.message).toMatch(/frozen/i);
      expect(restWs.closeCalls.length).toBeGreaterThanOrEqual(1);
      expect(liveWs.closeCalls.length).toBeGreaterThanOrEqual(1);
      session.teardown('done');
    }
  });

  it('fails closed (freezes both legs) on ambiguous WebSocket send errors on rid_rest and rid_live (H3)', async () => {
    for (const leg of ['rest', 'live'] as const) {
      const fixture = await createFixture();
      const session = new SupportSession(fixture.handoff, {
        webSocketFactory: (u, p) => {
          const s = new FakeWebSocket(u, p);
          fixture.sockets.push(s);
          return s;
        },
        nowMonoSec: () => fixture.monoSec,
      });
      const { restWs, liveWs } = await driveToActive(fixture, session);
      if (leg === 'rest') {
        restWs.throwOnNextBinarySend = true;
        await expect(
          session.getTransport().requestView({ method: 'GET', path: '/api/info' }),
        ).rejects.toThrow(/aead_send_error|Simulated WebSocket send failure/);
      } else {
        liveWs.throwOnNextBinarySend = true;
        await expect(session.getTransport().sendLiveFrame(utf8('hello'))).rejects.toThrow(
          /Simulated WebSocket send failure/,
        );
      }
      expect(session.getSnapshot().state).toBe('FROZEN_FOR_RESUMPTION');
      session.teardown('done');
    }
  });

  it('sends rekey_required using reserved headroom on rid_rest and rid_live key limits, falls back cleanly at zero headroom, handles inbound rekey_required, and ends at MAX_RECONNECTS (H2)', async () => {
    // 1. rid_rest key limit with reserved headroom -> sends sealed rekey_required then freezes!
    {
      const fixture = await createFixture();
      const session = new SupportSession(fixture.handoff, {
        webSocketFactory: (u, p) => {
          const s = new FakeWebSocket(u, p);
          fixture.sockets.push(s);
          return s;
        },
        nowMonoSec: () => fixture.monoSec,
      });
      const { restWs, hostRestAead } = await driveToActive(fixture, session);
      const restAead = (session as unknown as { restAead: AssistAeadChannel }).restAead;
      // Set sendCounter to MAX_APP_FRAMES_PER_KEY (1 reserved frame left for rekey_required).
      (restAead as unknown as { sendCounter: number }).sendCounter = MAX_APP_FRAMES_PER_KEY;
      (hostRestAead as unknown as { recvCounter: number }).recvCounter = MAX_APP_FRAMES_PER_KEY;

      const beforeLen = restWs.sentBinaries.length;
      await expect(
        session.getTransport().requestView({ method: 'GET', path: '/api/ping' }),
      ).rejects.toThrow(/key_limit|AEAD key limit/);
      expect(session.getSnapshot().state).toBe('FROZEN_FOR_RESUMPTION');
      expect(restWs.sentBinaries.length).toBe(beforeLen + 1);
      const rekeyPlain = await hostRestAead.open(restWs.sentBinaries[beforeLen]);
      expect(JSON.parse(new TextDecoder().decode(rekeyPlain))).toEqual({
        t: 'rekey_required',
        reason: 'key_limit',
      });
      session.teardown('done');
    }

    // 2. rid_rest zero-headroom fallback -> freezes without sending a frame.
    {
      const fixture = await createFixture();
      const session = new SupportSession(fixture.handoff, {
        webSocketFactory: (u, p) => {
          const s = new FakeWebSocket(u, p);
          fixture.sockets.push(s);
          return s;
        },
        nowMonoSec: () => fixture.monoSec,
      });
      const { restWs } = await driveToActive(fixture, session);
      const restAead = (session as unknown as { restAead: AssistAeadChannel }).restAead;
      (restAead as unknown as { sendCounter: number }).sendCounter = MAX_FRAMES_PER_KEY;
      const beforeLen = restWs.sentBinaries.length;
      await expect(
        session.getTransport().requestView({ method: 'GET', path: '/api/ping' }),
      ).rejects.toThrow(/key_limit|AEAD key limit/);
      expect(session.getSnapshot().state).toBe('FROZEN_FOR_RESUMPTION');
      expect(restWs.sentBinaries.length).toBe(beforeLen);
      session.teardown('done');
    }

    // 3. rid_live key limit -> serializes rekey_required on restSendQueue and freezes both legs!
    {
      const fixture = await createFixture();
      const session = new SupportSession(fixture.handoff, {
        webSocketFactory: (u, p) => {
          const s = new FakeWebSocket(u, p);
          fixture.sockets.push(s);
          return s;
        },
        nowMonoSec: () => fixture.monoSec,
      });
      const { restWs, hostRestAead } = await driveToActive(fixture, session);
      const liveAead = (session as unknown as { liveAead: AssistAeadChannel }).liveAead;
      (liveAead as unknown as { sendCounter: number }).sendCounter = MAX_APP_FRAMES_PER_KEY;
      const beforeLen = restWs.sentBinaries.length;
      await expect(session.getTransport().sendLiveFrame(utf8('telemetry'))).rejects.toThrow(
        /AEAD key limit/,
      );
      expect(session.getSnapshot().state).toBe('FROZEN_FOR_RESUMPTION');
      expect(restWs.sentBinaries.length).toBe(beforeLen + 1);
      const rekeyPlain = await hostRestAead.open(restWs.sentBinaries[beforeLen]);
      expect(JSON.parse(new TextDecoder().decode(rekeyPlain))).toEqual({
        t: 'rekey_required',
        reason: 'key_limit',
      });
      session.teardown('done');
    }

    // 4. Inbound rekey_required -> freezes both legs.
    {
      const fixture = await createFixture();
      const session = new SupportSession(fixture.handoff, {
        webSocketFactory: (u, p) => {
          const s = new FakeWebSocket(u, p);
          fixture.sockets.push(s);
          return s;
        },
        nowMonoSec: () => fixture.monoSec,
      });
      const { restWs, hostRestAead } = await driveToActive(fixture, session);
      restWs.receiveBinary(
        await hostRestAead.seal(utf8(JSON.stringify({ t: 'rekey_required', reason: 'key_limit' }))),
      );
      await waitForCondition(() => session.getSnapshot().state === 'FROZEN_FOR_RESUMPTION', 'peer rekey');
      session.teardown('done');
    }

    // 5. MAX_RECONNECTS = 20 exhaustion -> ENDED.
    {
      const fixture = await createFixture();
      const session = new SupportSession(fixture.handoff, {
        webSocketFactory: (u, p) => {
          const s = new FakeWebSocket(u, p);
          fixture.sockets.push(s);
          return s;
        },
        nowMonoSec: () => fixture.monoSec,
      });
      const { restWs } = await driveToActive(fixture, session);
      (session as unknown as { epoch: number }).epoch = MAX_RECONNECTS;
      restWs.receiveText({ e: 'peer-down' });
      await waitForCondition(() => session.getSnapshot().state === 'ENDED', 'max reconnects');
      expect(session.getSnapshot().endReason).toBe('max_reconnects_exhausted');
    }
  });

  it('freezes both legs on rid_live peer-down/close and preserves single immutable 60s reconnect deadline across simultaneous leg loss', async () => {
    const fixture = await createFixture();
    const session = new SupportSession(fixture.handoff, {
      webSocketFactory: (u, p) => {
        const s = new FakeWebSocket(u, p);
        fixture.sockets.push(s);
        return s;
      },
      nowMonoSec: () => fixture.monoSec,
    });
    const { restWs, liveWs } = await driveToActive(fixture, session);
    fixture.monoSec = 10;
    liveWs.receiveText({ e: 'peer-down' });
    await waitForCondition(() => session.getSnapshot().state === 'FROZEN_FOR_RESUMPTION', 'live down');
    const deadlineAfterLive = (session as unknown as { reconnectDeadlineMonoSec: number })
      .reconnectDeadlineMonoSec;
    expect(deadlineAfterLive).toBe(70);
    // Simultaneous/subsequent restWs close does not reset the 60s deadline.
    fixture.monoSec = 25;
    restWs.serverClose(1006, 'simultaneous');
    await flushMicrotasks();
    expect(
      (session as unknown as { reconnectDeadlineMonoSec: number }).reconnectDeadlineMonoSec,
    ).toBe(70);
    session.teardown('done');
  });
});

describe('Group 3: Resumption Failures, Stale Async Guards (H1) & Bounded Pre-Peer-Up Reconnect (H7)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('handles low-order E_s, bad KC_A_N, HandshakeAbort(0x07), 10s R2 timeout, and malformed/mismatched resume_ack', async () => {
    const startResumptionToR1 = async () => {
      const fixture = await createFixture();
      const session = new SupportSession(fixture.handoff, {
        webSocketFactory: (u, p) => {
          const s = new FakeWebSocket(u, p);
          fixture.sockets.push(s);
          return s;
        },
        nowMonoSec: () => fixture.monoSec,
      });
      const { restWs, hostKeys, tHash } = await driveToActive(fixture, session);
      restWs.receiveText({ e: 'peer-down' });
      await waitForCondition(() => session.getSnapshot().state === 'FROZEN_FOR_RESUMPTION', 'frozen');
      const rWs = fixture.sockets[fixture.sockets.length - 1];
      rWs.open(SUPPORT_RELAY_SUBPROTOCOL);
      rWs.receiveText({ e: 'challenge', nonce: bytesToBase64Url(new Uint8Array(16).fill(4)) });
      await waitForCondition(() => rWs.sentTexts.length >= 1, 'r hello');
      rWs.receiveText({ e: 'peer-up' });
      await waitForCondition(() => rWs.sentBinaries.length >= 1, 'R1');
      const r1 = rWs.sentBinaries[0];
      let pos = 3;
      const sidLen = (r1[pos] << 8) | r1[pos + 1];
      pos += 2 + sidLen + 4;
      const r1CNonce = r1.subarray(pos, pos + 16);
      pos += 16;
      const r1EC = r1.subarray(pos, pos + 32);
      pos += 32;
      const leaseLen = (r1[pos] << 8) | r1[pos + 1];
      const r1Lease = r1.subarray(pos + 2, pos + 2 + leaseLen);
      const r1Mac = r1.subarray(pos + 2 + leaseLen, pos + 2 + leaseLen + 32);
      expect(
        await verifyResumptionInitMac(hostKeys.resumeAuthKey, r1Mac, {
          sessionId: fixture.handoff.sessionId,
          epoch: 1,
          cNonce: r1CNonce,
          clientEphemeralPub: r1EC,
          leaseHash: await sha256(r1Lease),
        }),
      ).toBe(true);
      return { fixture, session, rWs, hostKeys, tHash, r1CNonce, r1EC, r1Lease };
    };

    // 1. Low-order E_s in R2 -> ENDED.
    {
      const { session, rWs } = await startResumptionToR1();
      rWs.receiveBinary(
        encodeResumptionResponseFrame(new Uint8Array(16).fill(1), new Uint8Array(32), new Uint8Array(32)),
      );
      await waitForCondition(() => session.getSnapshot().state === 'ENDED', 'low-order Es');
      expect(session.getSnapshot().endReason).toBe('resumption_r2_error');
    }

    // 2. Invalid KC_A_N in R2 -> ENDED.
    {
      const { session, rWs } = await startResumptionToR1();
      const hostEph = await startResumptionEphemeral();
      rWs.receiveBinary(
        encodeResumptionResponseFrame(
          new Uint8Array(16).fill(2),
          hostEph.publicKey,
          new Uint8Array(32).fill(0xff),
        ),
      );
      await waitForCondition(() => session.getSnapshot().state === 'ENDED', 'bad KC_A_N');
      expect(session.getSnapshot().endReason).toBe('kc_a_n_failed');
    }

    // 3. HandshakeAbort(0x07) in RESUMING_AWAITING_R2 -> ENDED.
    {
      const { session, rWs } = await startResumptionToR1();
      rWs.receiveBinary(encodeHandshakeAbort(HandshakeAbortCode.ResumptionRejected));
      await waitForCondition(() => session.getSnapshot().state === 'ENDED', 'abort 0x07');
      expect(session.getSnapshot().endReason).toBe('resumption_abort_0x7');
    }

    // 4. 10s R2 stage timeout triggers pre-discard retry (opens new socket in FROZEN_FOR_RESUMPTION).
    {
      const { fixture, session } = await startResumptionToR1();
      const countBefore = fixture.sockets.length;
      fixture.monoSec += 10;
      await vi.advanceTimersByTimeAsync(10_000);
      expect(session.getSnapshot().state).toBe('FROZEN_FOR_RESUMPTION');
      expect(fixture.sockets.length).toBe(countBefore + 1);
      session.teardown('done');
    }

    // 5. resume_ack epoch mismatch & unexpected frame before resume_ack -> ENDED.
    for (const payload of [
      { t: 'resume_ack', epoch: 99, granted: false, grant_epoch: 0, last_change_seq: 0 },
      { t: 'grant_state', granted: true, grant_epoch: 1 },
    ]) {
      const { fixture, session, rWs, hostKeys, tHash, r1CNonce, r1EC, r1Lease } =
        await startResumptionToR1();
      const hostEph = await startResumptionEphemeral();
      const sNonce = new Uint8Array(new ArrayBuffer(16)).fill(0x88);
      const rHash = await computeResumptionTranscriptHash({
        sessionId: fixture.handoff.sessionId,
        epoch: 1,
        tHash,
        cNonce: r1CNonce,
        sNonce,
        clientEphemeralPub: r1EC,
        serverEphemeralPub: hostEph.publicKey,
        leaseHash: await sha256(r1Lease),
      });
      const nextKeys = await hostEph.deriveKeys(hostKeys.resumptionSecret, r1EC, rHash);
      const kcAN = await computeResumptionKeyConfirmationA(nextKeys.kcKeyA, rHash);
      rWs.receiveBinary(encodeResumptionResponseFrame(sNonce, hostEph.publicKey, kcAN));
      await waitForCondition(() => session.getSnapshot().state === 'RESUMING_AWAITING_ACK', 'await ack');
      const hostNextAead = new AssistAeadChannel({
        sendKey: nextKeys.restH2c,
        recvKey: nextKeys.restC2h,
        sessionId: fixture.handoff.sessionId,
        leg: AssistLeg.REST,
        sendDir: AssistDir.HOST_TO_CLIENT,
        recvDir: AssistDir.CLIENT_TO_HOST,
        epoch: 1,
      });
      rWs.receiveBinary(await hostNextAead.seal(utf8(JSON.stringify(payload))));
      await waitForCondition(() => session.getSnapshot().state === 'ENDED', 'bad resume_ack');
      expect(session.getSnapshot().state).toBe('ENDED');
    }
  });

  it('prevents stale async callbacks from resurrecting keys or calling K_con_priv after teardown or pre-discard retry (H1)', async () => {
    // Part A: teardown while startCPaceHandshake is awaiting -> disposes cpace, zero K_con_priv sign calls!
    {
      const fixture = await createFixture();
      const signSpy = vi.fn((msg: Uint8Array<ArrayBuffer>) => fixture.kCon.sign(msg));
      let resolveCPace!: (c: Awaited<ReturnType<typeof startCPaceResponder>>) => void;
      const disposeSpy = vi.fn();
      const session = new SupportSession(
        { ...fixture.handoff, signWithConsoleKey: signSpy },
        {
          webSocketFactory: (u, p) => {
            const s = new FakeWebSocket(u, p);
            fixture.sockets.push(s);
            return s;
          },
          nowMonoSec: () => fixture.monoSec,
          cpaceFactory: () =>
            new Promise((resolve) => {
              resolveCPace = resolve;
            }),
        },
      );
      const ws = await openAndAwaitClientInit(fixture, session);
      const clientInit = ws.sentBinaries[0];
      const cNonce = clientInit.subarray(3, 19);
      const sNonce = new Uint8Array(new ArrayBuffer(16)).fill(0x61);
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
      const signCallsBeforeServerCPace = signSpy.mock.calls.length;
      ws.receiveBinary(
        encodeServerCPaceFrame(
          sNonce,
          hostCPace.publicShare,
          adA,
          await fixture.devKey.sign(buildServerCPaceSigMessage(tInitHash)),
        ),
      );
      await waitForCondition(() => Boolean(resolveCPace), 'cpaceFactory awaited');

      // Teardown while startCPaceHandshake is in flight.
      session.teardown('tab_closed');
      resolveCPace({
        publicShare: new Uint8Array(new ArrayBuffer(32)).fill(7),
        finish: vi.fn(),
        dispose: disposeSpy,
      });
      await flushMicrotasks(20);
      expect(disposeSpy).toHaveBeenCalledTimes(1);
      expect(signSpy.mock.calls.length).toBe(signCallsBeforeServerCPace);
      expect((session as unknown as { epochKeys: unknown }).epochKeys).toBeNull();
      expect((session as unknown as { pendingEpochKeys: unknown }).pendingEpochKeys).toBeNull();
    }

    // Part B: teardown while verifyResumptionKeyConfirmationA is awaiting -> epochKeys stays null!
    {
      const fixture = await createFixture();
      const session = new SupportSession(fixture.handoff, {
        webSocketFactory: (u, p) => {
          const s = new FakeWebSocket(u, p);
          fixture.sockets.push(s);
          return s;
        },
        nowMonoSec: () => fixture.monoSec,
      });
      const { restWs, hostKeys, tHash } = await driveToActive(fixture, session);
      restWs.receiveText({ e: 'peer-down' });
      await waitForCondition(() => session.getSnapshot().state === 'FROZEN_FOR_RESUMPTION', 'frozen');
      const rWs = fixture.sockets[fixture.sockets.length - 1];
      rWs.open(SUPPORT_RELAY_SUBPROTOCOL);
      rWs.receiveText({ e: 'challenge', nonce: bytesToBase64Url(new Uint8Array(16).fill(4)) });
      await waitForCondition(() => rWs.sentTexts.length >= 1, 'r hello');
      rWs.receiveText({ e: 'peer-up' });
      await waitForCondition(() => rWs.sentBinaries.length >= 1, 'R1');

      const r1 = rWs.sentBinaries[0];
      let pos = 3;
      const sidLen = (r1[pos] << 8) | r1[pos + 1];
      pos += 2 + sidLen + 4;
      const r1CNonce = r1.subarray(pos, pos + 16);
      pos += 16;
      const r1EC = r1.subarray(pos, pos + 32);
      pos += 32;
      const leaseLen = (r1[pos] << 8) | r1[pos + 1];
      const r1Lease = r1.subarray(pos + 2, pos + 2 + leaseLen);
      const hostEph = await startResumptionEphemeral();
      const sNonce = new Uint8Array(new ArrayBuffer(16)).fill(0x88);
      const rHash = await computeResumptionTranscriptHash({
        sessionId: fixture.handoff.sessionId,
        epoch: 1,
        tHash,
        cNonce: r1CNonce,
        sNonce,
        clientEphemeralPub: r1EC,
        serverEphemeralPub: hostEph.publicKey,
        leaseHash: await sha256(r1Lease),
      });
      const nextKeys = await hostEph.deriveKeys(hostKeys.resumptionSecret, r1EC, rHash);
      const kcAN = await computeResumptionKeyConfirmationA(nextKeys.kcKeyA, rHash);

      // Intercept HMAC sign inside verifyResumptionKeyConfirmationA and teardown while it awaits!
      const origSign = crypto.subtle.sign.bind(crypto.subtle);
      let intercepted = false;
      const signSpy = vi.spyOn(crypto.subtle, 'sign').mockImplementation(async (alg, key, data) => {
        const res = await origSign(alg, key, data);
        if (!intercepted && (alg === 'HMAC' || (typeof alg === 'object' && alg.name === 'HMAC'))) {
          intercepted = true;
          session.teardown('teardown_during_kc_a_n');
        }
        return res;
      });
      try {
        rWs.receiveBinary(encodeResumptionResponseFrame(sNonce, hostEph.publicKey, kcAN));
        await flushMicrotasks(40);
        expect(intercepted).toBe(true);
        expect(session.getSnapshot().state).toBe('ENDED');
        expect((session as unknown as { epochKeys: unknown }).epochKeys).toBeNull();
        expect(rWs.sentBinaries.length).toBe(1); // R3 was NOT sent!
      } finally {
        signSpy.mockRestore();
      }
    }
  });

  it('terminates immediately on close 4403 and bounds pre-peer-up reconnects with exponential backoff (H7)', async () => {
    // 1. Close 4403 during FROZEN_FOR_RESUMPTION -> immediate ENDED, zero retries.
    {
      const fixture = await createFixture();
      const session = new SupportSession(fixture.handoff, {
        webSocketFactory: (u, p) => {
          const s = new FakeWebSocket(u, p);
          fixture.sockets.push(s);
          return s;
        },
        nowMonoSec: () => fixture.monoSec,
      });
      const { restWs } = await driveToActive(fixture, session);
      restWs.receiveText({ e: 'peer-down' });
      await waitForCondition(() => session.getSnapshot().state === 'FROZEN_FOR_RESUMPTION', 'frozen');
      const rWs = fixture.sockets[fixture.sockets.length - 1];
      const countBefore = fixture.sockets.length;
      rWs.serverClose(4403, 'lease_revoked');
      await waitForCondition(() => session.getSnapshot().state === 'ENDED', '4403 ended');
      expect(session.getSnapshot().endReason).toBe('relay_lease_expired_or_revoked');
      expect(fixture.sockets.length).toBe(countBefore);
    }

    // 2. Repeated pre-peer-up close 1006 uses backoff and terminates after MAX_PRE_PEER_UP_RECONNECT_ATTEMPTS.
    {
      const fixture = await createFixture();
      const session = new SupportSession(fixture.handoff, {
        webSocketFactory: (u, p) => {
          const s = new FakeWebSocket(u, p);
          fixture.sockets.push(s);
          return s;
        },
        nowMonoSec: () => fixture.monoSec,
      });
      const { restWs } = await driveToActive(fixture, session);
      restWs.receiveText({ e: 'peer-down' });
      await waitForCondition(() => session.getSnapshot().state === 'FROZEN_FOR_RESUMPTION', 'frozen');

      for (let i = 0; i < MAX_PRE_PEER_UP_RECONNECT_ATTEMPTS; i += 1) {
        const currentWs = fixture.sockets[fixture.sockets.length - 1];
        const socketsBeforeClose = fixture.sockets.length;
        currentWs.serverClose(1006, `pre_peer_up_${i}`);
        await flushMicrotasks();
        // MUST NOT open synchronously (backoff timer required!).
        expect(fixture.sockets.length).toBe(socketsBeforeClose);
        const expectedBackoffMs = Math.min(4000, 250 * 2 ** i);
        fixture.monoSec += expectedBackoffMs / 1000;
        await vi.advanceTimersByTimeAsync(expectedBackoffMs);
        expect(fixture.sockets.length).toBe(socketsBeforeClose + 1);
      }
      // Next close exceeds cap -> ENDED!
      fixture.sockets[fixture.sockets.length - 1].serverClose(1006, 'final');
      await waitForCondition(() => session.getSnapshot().state === 'ENDED', 'reconnect exhausted');
      expect(session.getSnapshot().endReason).toBe('resumption_reconnect_exhausted');
    }
  });
});

describe('Group 4: Brand Policy Bounds, Lease Renewal Validation (H5), Expiry & endSession (H6)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('fails closed in constructor on missing brand or invalid session_policy (H5)', async () => {
    const missing = await createFixture({ omitBrandFromDir: true });
    expect(() => new SupportSession(missing.handoff)).toThrow(/not found in verified directory/);

    const badOrder = await createFixture({ defaultDurationMin: 90, maxDurationMin: 60 });
    expect(() => new SupportSession(badOrder.handoff)).toThrow(/Invalid brand session_policy/);

    const overCap = await createFixture({ defaultDurationMin: 60, maxDurationMin: 121 });
    expect(() => new SupportSession(overCap.handoff)).toThrow(/Invalid brand session_policy/);

    const zeroDefault = await createFixture({ defaultDurationMin: 0, maxDurationMin: 60 });
    expect(() => new SupportSession(zeroDefault.handoff)).toThrow(/Invalid brand session_policy/);
  });

  it('enforces default=60/max=60 (no extension) and default=60/max=75 (+15m ok, +30m rejected, 2nd extension rejected)', async () => {
    // Case A: default=60, max=60 -> extension_approved ignored; renewed lease increasing max_session_exp tears down.
    {
      const fixture = await createFixture({ defaultDurationMin: 60, maxDurationMin: 60 });
      const session = new SupportSession(fixture.handoff, {
        webSocketFactory: (u, p) => {
          const s = new FakeWebSocket(u, p);
          fixture.sockets.push(s);
          return s;
        },
        nowMonoSec: () => fixture.monoSec,
      });
      const { restWs, hostRestAead } = await driveToActive(fixture, session);
      const badExtMax = fixture.handoff.maxSessionExp + 900;
      restWs.receiveBinary(
        await hostRestAead.seal(
          utf8(JSON.stringify({ t: 'extension_approved', new_max_session_exp: badExtMax })),
        ),
      );
      await flushMicrotasks(20);
      expect(fixture.renewLeaseSpy).not.toHaveBeenCalled();

      // If API returns a lease with increased max_session_exp anyway -> ENDED!
      fixture.renewLeaseSpy.mockImplementationOnce(async (nextSeq: number) => {
        const nowEst = fixture.baseServerSec + Math.floor(fixture.monoSec);
        const env = await fixture.makeLeaseEnvelope({
          seq: nextSeq,
          iat: nowEst,
          exp: nowEst + 180,
          max_session_exp: badExtMax,
        });
        return {
          lease: bytesToBase64Url(env),
          seq: nextSeq,
          iat: nowEst,
          exp: nowEst + 180,
          max_session_exp: badExtMax,
          server_time: nowEst,
          next_renew_challenge: bytesToBase64Url(new Uint8Array(32).fill(nextSeq)),
        };
      });
      await session.triggerLeaseRenewal();
      expect(session.getSnapshot().state).toBe('ENDED');
      expect(session.getSnapshot().endReason).toBe('invalid_renewed_lease');
    }

    // Case B: default=60, max=75 -> +15m succeeds, second extension rejected; +30m rejected.
    {
      const fixture = await createFixture({ defaultDurationMin: 60, maxDurationMin: 75 });
      const session = new SupportSession(fixture.handoff, {
        webSocketFactory: (u, p) => {
          const s = new FakeWebSocket(u, p);
          fixture.sockets.push(s);
          return s;
        },
        nowMonoSec: () => fixture.monoSec,
      });
      const { restWs, hostRestAead } = await driveToActive(fixture, session);
      const ext15 = fixture.handoff.initialLeaseIat! + 75 * 60;
      fixture.renewLeaseSpy.mockImplementationOnce(async (nextSeq: number) => {
        const nowEst = fixture.baseServerSec + Math.floor(fixture.monoSec);
        const env = await fixture.makeLeaseEnvelope({
          seq: nextSeq,
          iat: nowEst,
          exp: nowEst + 180,
          max_session_exp: ext15,
        });
        return {
          lease: bytesToBase64Url(env),
          seq: nextSeq,
          iat: nowEst,
          exp: nowEst + 180,
          max_session_exp: ext15,
          server_time: nowEst,
          next_renew_challenge: bytesToBase64Url(new Uint8Array(32).fill(nextSeq)),
        };
      });
      restWs.receiveBinary(
        await hostRestAead.seal(
          utf8(JSON.stringify({ t: 'extension_approved', new_max_session_exp: ext15 })),
        ),
      );
      await waitForCondition(() => session.getSnapshot().leaseSeq === 2, '+15m ext');
      expect(session.getSnapshot().maxSessionExp).toBe(ext15);

      // Second extension rejected!
      fixture.renewLeaseSpy.mockImplementationOnce(async (nextSeq: number) => {
        const nowEst = fixture.baseServerSec + Math.floor(fixture.monoSec);
        const env = await fixture.makeLeaseEnvelope({
          seq: nextSeq,
          iat: nowEst,
          exp: nowEst + 180,
          max_session_exp: ext15 + 60,
        });
        return {
          lease: bytesToBase64Url(env),
          seq: nextSeq,
          iat: nowEst,
          exp: nowEst + 180,
          max_session_exp: ext15 + 60,
          server_time: nowEst,
          next_renew_challenge: bytesToBase64Url(new Uint8Array(32).fill(nextSeq)),
        };
      });
      await session.triggerLeaseRenewal();
      expect(session.getSnapshot().state).toBe('ENDED');
    }

    // Case C: default=60, max=75 -> +30m exceeds brandMaxSec (75m) -> rejected!
    {
      const fixture = await createFixture({ defaultDurationMin: 60, maxDurationMin: 75 });
      const session = new SupportSession(fixture.handoff, {
        webSocketFactory: (u, p) => {
          const s = new FakeWebSocket(u, p);
          fixture.sockets.push(s);
          return s;
        },
        nowMonoSec: () => fixture.monoSec,
      });
      await driveToActive(fixture, session);
      const ext30 = fixture.handoff.initialLeaseIat! + 90 * 60;
      fixture.renewLeaseSpy.mockImplementationOnce(async (nextSeq: number) => {
        const nowEst = fixture.baseServerSec + Math.floor(fixture.monoSec);
        const env = await fixture.makeLeaseEnvelope({
          seq: nextSeq,
          iat: nowEst,
          exp: nowEst + 180,
          max_session_exp: ext30,
        });
        return {
          lease: bytesToBase64Url(env),
          seq: nextSeq,
          iat: nowEst,
          exp: nowEst + 180,
          max_session_exp: ext30,
          server_time: nowEst,
          next_renew_challenge: bytesToBase64Url(new Uint8Array(32).fill(nextSeq)),
        };
      });
      await session.triggerLeaseRenewal();
      expect(session.getSnapshot().state).toBe('ENDED');
    }
  });

  it('rejects renewed leases violating max_bytes continuity, exp > max_session_exp, lifetime > 180s, seq <= leaseSeq, tuple mismatch, expired K_dir, or revoked kid, and clamps leaseDeadlineMonoSec to 180s (H5)', async () => {
    const badCases: Array<{
      name: string;
      opts?: FixtureOpts;
      leaseOverrides: (baseServerSec: number) => Record<string, unknown>;
    }> = [
      { name: 'max_bytes changed', leaseOverrides: () => ({ max_bytes: 123_456 }) },
      { name: 'exp > max_session_exp', leaseOverrides: (s) => ({ iat: s + 3500, exp: s + 3650, max_session_exp: s + 3600 }) },
      { name: 'lifetime > 180s', leaseOverrides: (s) => ({ iat: s, exp: s + 181 }) },
      { name: 'non-monotonic seq', leaseOverrides: () => ({ seq: 1 }) },
      { name: 'rid_rest mismatch', leaseOverrides: () => ({ rid_rest: bytesToBase64Url(new Uint8Array(16).fill(0x99)) }) },
      { name: 'expired K_dir', opts: { dirExpiresOffsetSec: -10 }, leaseOverrides: () => ({}) },
      { name: 'revoked kid', opts: { revokedApiKids: ['api-k1'] }, leaseOverrides: () => ({}) },
    ];

    for (const tc of badCases) {
      const fixture = await createFixture(tc.opts);
      const session = new SupportSession(fixture.handoff, {
        webSocketFactory: (u, p) => {
          const s = new FakeWebSocket(u, p);
          fixture.sockets.push(s);
          return s;
        },
        nowMonoSec: () => fixture.monoSec,
      });
      await driveToActive(fixture, session);
      fixture.renewLeaseSpy.mockImplementationOnce(async (nextSeq: number) => {
        const nowEst = fixture.baseServerSec + Math.floor(fixture.monoSec);
        const env = await fixture.makeLeaseEnvelope({
          seq: nextSeq,
          iat: nowEst,
          exp: nowEst + 180,
          ...tc.leaseOverrides(fixture.baseServerSec),
        });
        return {
          lease: bytesToBase64Url(env),
          seq: nextSeq,
          iat: nowEst,
          exp: nowEst + 180,
          max_session_exp: fixture.handoff.maxSessionExp,
          server_time: nowEst,
          next_renew_challenge: bytesToBase64Url(new Uint8Array(32).fill(nextSeq)),
        };
      });
      await session.triggerLeaseRenewal();
      expect(session.getSnapshot().state).toBe('ENDED');
      expect(session.getSnapshot().endReason).toBe('invalid_renewed_lease');
    }

    // Clamp check: +25s future iat skew (exp - estNow = 205s) MUST clamp leaseDeadlineMonoSec to mono + 180s!
    {
      const fixture = await createFixture();
      const session = new SupportSession(fixture.handoff, {
        webSocketFactory: (u, p) => {
          const s = new FakeWebSocket(u, p);
          fixture.sockets.push(s);
          return s;
        },
        nowMonoSec: () => fixture.monoSec,
      });
      await driveToActive(fixture, session);
      fixture.monoSec = 10;
      fixture.renewLeaseSpy.mockImplementationOnce(async (nextSeq: number) => {
        const estNow = session.getEstimatedServerNowSec();
        const futureIat = estNow + 25;
        const env = await fixture.makeLeaseEnvelope({
          seq: nextSeq,
          iat: futureIat,
          exp: futureIat + 180,
        });
        return {
          lease: bytesToBase64Url(env),
          seq: nextSeq,
          iat: futureIat,
          exp: futureIat + 180,
          max_session_exp: fixture.handoff.maxSessionExp,
          server_time: estNow,
          next_renew_challenge: bytesToBase64Url(new Uint8Array(32).fill(nextSeq)),
        };
      });
      await session.triggerLeaseRenewal();
      expect(session.getSnapshot().leaseSeq).toBe(2);
      const leaseDeadline = (session as unknown as { leaseDeadlineMonoSec: number })
        .leaseDeadlineMonoSec;
      expect(leaseDeadline).toBe(190); // 10 + 180 (clamped, NOT 10 + 205 = 215!)
      session.teardown('done');
    }
  });

  it('tears down on expiry timer at min(leaseDeadlineMonoSec, maxSessionDeadlineMonoSec)', async () => {
    const fixture = await createFixture({ initialLeaseRemainingSec: 50 });
    const session = new SupportSession(fixture.handoff, {
      webSocketFactory: (u, p) => {
        const s = new FakeWebSocket(u, p);
        fixture.sockets.push(s);
        return s;
      },
      nowMonoSec: () => fixture.monoSec,
    });
    // Start handshake without completing so renewal loop doesn't renew lease; let expiry timer fire!
    await openAndAwaitClientInit(fixture, session);
    fixture.monoSec = 50;
    await vi.advanceTimersByTimeAsync(50_000);
    expect(session.getSnapshot().state).toBe('ENDED');
    expect(session.getSnapshot().endReason).toBe('lease_expired');
  });

  it('endSession() immediately transitions to ENDED with no active window and deduplicates concurrent calls (H6)', async () => {
    const fixture = await createFixture();
    let resolveApiEnd!: () => void;
    fixture.endSessionSpy.mockImplementation(
      () =>
        new Promise<{ status: 'ended' }>((resolve) => {
          resolveApiEnd = () => resolve({ status: 'ended' });
        }),
    );
    const session = new SupportSession(fixture.handoff, {
      webSocketFactory: (u, p) => {
        const s = new FakeWebSocket(u, p);
        fixture.sockets.push(s);
        return s;
      },
      nowMonoSec: () => fixture.monoSec,
    });
    const { restWs, liveWs } = await driveToActive(fixture, session);

    const p1 = session.endSession('rep_end');
    const p2 = session.endSession('rep_end'); // concurrent duplicate!
    await flushMicrotasks(15);

    // BEFORE /end/console resolves, session MUST ALREADY be ENDED with sockets closed!
    expect(session.getSnapshot().state).toBe('ENDED');
    expect(restWs.closeCalls.length).toBeGreaterThanOrEqual(1);
    expect(liveWs.closeCalls.length).toBeGreaterThanOrEqual(1);
    expect(fixture.endSessionSpy).toHaveBeenCalledTimes(1);

    resolveApiEnd();
    await Promise.all([p1, p2]);
    expect(fixture.endSessionSpy).toHaveBeenCalledTimes(1);
  });
});

describe('Group 5: Key Hygiene (M2) & Group 6: Sealed REST Client & Chunked Export (M1, L1)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('teardown() zeroes all secret buffers, clears nextRenewChallenge, rejects all post-teardown operations, and ConsoleKeyHandle.dispose() blocks signing (M2)', async () => {
    const fixture = await createFixture();
    const session = new SupportSession(fixture.handoff, {
      webSocketFactory: (u, p) => {
        const s = new FakeWebSocket(u, p);
        fixture.sockets.push(s);
        return s;
      },
      nowMonoSec: () => fixture.monoSec,
    });
    await driveToActive(fixture, session);

    const internal = session as unknown as {
      repCredentialEnvelope: Uint8Array;
      activeLeaseEnvelope: Uint8Array;
      cNonce: Uint8Array | null;
      sNonce: Uint8Array | null;
      tHash: Uint8Array | null;
      nextRenewChallenge: string;
    };
    const repBuf = internal.repCredentialEnvelope;
    const leaseBuf = internal.activeLeaseEnvelope;
    const cNonceBuf = internal.cNonce!;
    const sNonceBuf = internal.sNonce!;
    const tHashBuf = internal.tHash!;
    expect(repBuf.some((b) => b !== 0)).toBe(true);
    expect(tHashBuf.some((b) => b !== 0)).toBe(true);

    session.teardown('user_end');
    expect(repBuf.every((b) => b === 0)).toBe(true);
    expect(leaseBuf.every((b) => b === 0)).toBe(true);
    expect(cNonceBuf.every((b) => b === 0)).toBe(true);
    expect(sNonceBuf.every((b) => b === 0)).toBe(true);
    expect(tHashBuf.every((b) => b === 0)).toBe(true);
    expect(internal.nextRenewChallenge).toBe('');

    const transport = session.getTransport();
    await expect(transport.requestView({ method: 'GET', path: '/api/x' })).rejects.toThrow(/not active/);
    await expect(transport.requestChange({ method: 'POST', path: '/api/x' })).rejects.toThrow(/not active/);
    await expect(transport.sendLiveFrame(utf8('x'))).rejects.toThrow(/not active/);
    expect(() => session.startHandshake('907315')).toThrow(/Session has ended/);

    // ConsoleKeyHandle.dispose() drops private key and rejects subsequent sign().
    const kCon = await generateConsoleKey();
    expect(kCon.isDisposed).toBe(false);
    const sig = await kCon.sign(utf8('hello'));
    expect(sig.length).toBe(64);
    kCon.dispose();
    expect(kCon.isDisposed).toBe(true);
    await expect(kCon.sign(utf8('hello'))).rejects.toThrow(/disposed/i);
  });

  it('enforces MAX_CONCURRENT_VIEW_REQUESTS = 32, frees export slots (M1), validates HTTP status/body (L1), and handles all export & grant edge cases', async () => {
    const sent: Record<string, unknown>[] = [];
    const client = new SupportRestClient({
      isActiveConnected: () => true,
      getLeaseMaxBytes: () => 536_870_912,
      sendSealedRest: async (bytes) => {
        sent.push(JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>);
      },
    });

    // 1. M1: 35 sequential completed exports MUST NOT leak inFlightViews slots!
    const exportId = '11111111-2222-3333-4444-555555555555';
    const raw4 = utf8('abcd');
    const digest4 = bytesToHex(await sha256(raw4));
    for (let i = 0; i < 35; i += 1) {
      const p = client.downloadExport('diagnostics_report', '/diagnostics/report.pdf');
      client.handleExportStart({
        t: 'export_start',
        export_id: exportId,
        kind: 'diagnostics_report',
        total_bytes: 4,
        total_chunks: 1,
        sha256_digest: digest4,
      });
      await client.handleExportChunk(
        { t: 'export_chunk', export_id: exportId, chunk_seq: 0, chunk_len: 4, data: btoa('abcd') },
        120,
      );
      await p;
    }

    // 2. MAX_CONCURRENT_VIEW_REQUESTS = 32 cap (33rd rejected).
    const views: Promise<unknown>[] = [];
    for (let i = 0; i < MAX_CONCURRENT_VIEW_REQUESTS; i += 1) {
      views.push(client.requestView({ method: 'GET', path: `/api/v/${i}` }));
    }
    await expect(client.requestView({ method: 'GET', path: '/api/v/33' })).rejects.toThrow(
      /Max concurrent View requests/,
    );
    // Oversized non-export REST reply (HTTP 413 response_too_large) handled cleanly.
    const firstViewId = (sent[sent.length - MAX_CONCURRENT_VIEW_REQUESTS].id as number);
    expect(
      client.handleHttpResponse({
        id: firstViewId,
        status: 413,
        body: '{"error":"response_too_large"}',
      }),
    ).toBe(true);
    expect(await views[0]).toMatchObject({ status: 413, body: '{"error":"response_too_large"}' });

    // 3. L1: out-of-range status (99, 600) and non-string body rejected by handleHttpResponse.
    expect(client.handleHttpResponse({ id: 999, status: 99, body: '' })).toBe(false);
    expect(client.handleHttpResponse({ id: 999, status: 600, body: '' })).toBe(false);
    expect(client.handleHttpResponse({ id: 999, status: 200, body: 12345 })).toBe(false);

    client.cancelInFlight('cleanup');
    await Promise.allSettled(views);

    // 4. Export error cases: concurrent second export, duplicate export_start, mismatched export_id/kind,
    //    chunk_len != decoded_len, receivedBytes != totalBytes, and cancelInFlight wipes buffered chunks.
    const pExp1 = client.downloadExport('diagnostics_report', '/diagnostics/report.pdf');
    await expect(
      client.downloadExport('diagnostics_report', '/diagnostics/report.pdf'),
    ).rejects.toThrow(/already active/);
    client.handleExportStart({
      t: 'export_start',
      export_id: exportId,
      kind: 'diagnostics_report',
      total_bytes: 8,
      total_chunks: 2,
      sha256_digest: digest4,
    });
    // Duplicate export_start aborts!
    client.handleExportStart({
      t: 'export_start',
      export_id: exportId,
      kind: 'diagnostics_report',
      total_bytes: 8,
      total_chunks: 2,
      sha256_digest: digest4,
    });
    await expect(pExp1).rejects.toThrow(/Duplicate export_start/);

    // Mismatched kind -> aborts.
    const pKind = client.downloadExport('support_bundle', '/diagnostics/support-bundle/download');
    client.handleExportStart({
      t: 'export_start',
      export_id: exportId,
      kind: 'diagnostics_report',
      total_bytes: 4,
      total_chunks: 1,
      sha256_digest: digest4,
    });
    await expect(pKind).rejects.toThrow(/kind mismatch/);

    // Mismatched export_id in chunk -> aborts.
    const pBadId = client.downloadExport('diagnostics_report', '/diagnostics/report.pdf');
    client.handleExportStart({
      t: 'export_start',
      export_id: exportId,
      kind: 'diagnostics_report',
      total_bytes: 4,
      total_chunks: 1,
      sha256_digest: digest4,
    });
    await client.handleExportChunk(
      {
        t: 'export_chunk',
        export_id: '22222222-2222-3333-4444-555555555555',
        chunk_seq: 0,
        chunk_len: 4,
        data: btoa('abcd'),
      },
      120,
    );
    await expect(pBadId).rejects.toThrow(/export_id mismatch/);

    // chunk_len != decoded_len -> aborts.
    const pLenMismatch = client.downloadExport('diagnostics_report', '/diagnostics/report.pdf');
    client.handleExportStart({
      t: 'export_start',
      export_id: exportId,
      kind: 'diagnostics_report',
      total_bytes: 4,
      total_chunks: 1,
      sha256_digest: digest4,
    });
    await client.handleExportChunk(
      { t: 'export_chunk', export_id: exportId, chunk_seq: 0, chunk_len: 4, data: btoa('ab') },
      120,
    );
    await expect(pLenMismatch).rejects.toThrow(/decoded length/);

    // receivedBytes != totalBytes -> aborts.
    const pShort = client.downloadExport('diagnostics_report', '/diagnostics/report.pdf');
    client.handleExportStart({
      t: 'export_start',
      export_id: exportId,
      kind: 'diagnostics_report',
      total_bytes: 8,
      total_chunks: 1,
      sha256_digest: digest4,
    });
    await client.handleExportChunk(
      { t: 'export_chunk', export_id: exportId, chunk_seq: 0, chunk_len: 4, data: btoa('abcd') },
      120,
    );
    await expect(pShort).rejects.toThrow(/incomplete/);

    // Interrupted export on cancelInFlight wipes buffered chunks and rejects!
    const pCancel = client.downloadExport('diagnostics_report', '/diagnostics/report.pdf');
    client.handleExportStart({
      t: 'export_start',
      export_id: exportId,
      kind: 'diagnostics_report',
      total_bytes: 8,
      total_chunks: 2,
      sha256_digest: digest4,
    });
    await client.handleExportChunk(
      { t: 'export_chunk', export_id: exportId, chunk_seq: 0, chunk_len: 4, data: btoa('abcd') },
      120,
    );
    const activeChunkRef = (
      client as unknown as { activeExport: { chunks: Uint8Array[] } }
    ).activeExport.chunks[0];
    client.cancelInFlight('frozen');
    await expect(pCancel).rejects.toThrow(/frozen/);
    expect(activeChunkRef.every((b) => b === 0)).toBe(true);

    // 5. Grant state, change_challenge_id clearing, write_grant_cooldown, and reason sanitization (<= 120 chars).
    client.applyGrantState({ granted: true, grantEpoch: 1, changeChallengeId: 'ch-1' });
    client.applyGrantState({ granted: false, grantEpoch: 1 });
    expect(client.getGrantState().changeChallengeId).toBeNull();
    await expect(client.requestChange({ method: 'POST', path: '/api/x' })).rejects.toThrow(
      /Write grant is not active/,
    );
    client.applyWriteGrantCooldown(30);
    expect(client.getGrantState().cooldownRetryAfterSec).toBe(30);
    await client.requestWriteGrant('a'.repeat(200) + '\u0007control');
    const lastSent = sent[sent.length - 1] as { t: string; reason: string };
    expect(lastSent.t).toBe('write_grant_request');
    expect(lastSent.reason.length).toBeLessThanOrEqual(120);
  });

  it('handles liveness_challenge rotating change_challenge_id, wrong epoch freezing session, and wire frame > 262,144 rejected', async () => {
    const fixture = await createFixture();
    const session = new SupportSession(fixture.handoff, {
      webSocketFactory: (u, p) => {
        const s = new FakeWebSocket(u, p);
        fixture.sockets.push(s);
        return s;
      },
      nowMonoSec: () => fixture.monoSec,
    });
    const { restWs, hostRestAead } = await driveToActive(fixture, session);

    // Grant writes, then liveness_challenge rotates change_challenge_id.
    restWs.receiveBinary(
      await hostRestAead.seal(
        utf8(JSON.stringify({ t: 'grant_state', granted: true, grant_epoch: 1, change_challenge_id: 'ch-1' })),
      ),
    );
    await waitForCondition(() => session.getSnapshot().grantState.granted, 'granted');
    restWs.receiveBinary(
      await hostRestAead.seal(
        utf8(
          JSON.stringify({
            t: 'liveness_challenge',
            epoch: 0,
            challenge_id: 'l-1',
            nonce: bytesToBase64Url(new Uint8Array(16).fill(1)),
            change_challenge_id: 'ch-2',
          }),
        ),
      ),
    );
    await waitForCondition(
      () => session.getSnapshot().grantState.changeChallengeId === 'ch-2',
      'rotated change_challenge_id',
    );

    // Wrong epoch on liveness_challenge freezes session!
    restWs.receiveBinary(
      await hostRestAead.seal(
        utf8(
          JSON.stringify({
            t: 'liveness_challenge',
            epoch: 9,
            challenge_id: 'l-bad',
            nonce: bytesToBase64Url(new Uint8Array(16).fill(2)),
          }),
        ),
      ),
    );
    await waitForCondition(() => session.getSnapshot().state === 'FROZEN_FOR_RESUMPTION', 'wrong epoch');
    session.teardown('done');

    // Wire frame > MAX_FRAME_BYTES (262,144) rejected by SupportRelayClient.
    const fixture2 = await createFixture();
    const session2 = new SupportSession(fixture2.handoff, {
      webSocketFactory: (u, p) => {
        const s = new FakeWebSocket(u, p);
        fixture2.sockets.push(s);
        return s;
      },
      nowMonoSec: () => fixture2.monoSec,
    });
    const { restWs: restWs2 } = await driveToActive(fixture2, session2);
    restWs2.receiveBinary(new Uint8Array(MAX_FRAME_BYTES + 1));
    await waitForCondition(
      () => session2.getSnapshot().state === 'FROZEN_FOR_RESUMPTION',
      'oversized wire frame',
    );
    expect(restWs2.closeCalls[0]?.code).toBe(1009);
    session2.teardown('done');
  });
});

describe('Group 7: Review 2 Residual Fixes (M1, L1, L2)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function advanceResumptionToAck(
    fixture: Awaited<ReturnType<typeof createFixture>>,
    session: SupportSession,
    hostKeys: EpochSessionKeys,
    tHash: Uint8Array<ArrayBuffer>,
  ) {
    const rWs = fixture.sockets[fixture.sockets.length - 1];
    rWs.open(SUPPORT_RELAY_SUBPROTOCOL);
    rWs.receiveText({ e: 'challenge', nonce: bytesToBase64Url(new Uint8Array(16).fill(0x55)) });
    await waitForCondition(() => rWs.sentTexts.length >= 1, 'r1 hello');
    rWs.receiveText({ e: 'peer-up' });
    await waitForCondition(
      () => session.getSnapshot().state === 'RESUMING_AWAITING_R2' && rWs.sentBinaries.length >= 1,
      'R1 sent',
    );
    const r1 = rWs.sentBinaries[0];
    let pos = 3;
    const sidLen = (r1[pos] << 8) | r1[pos + 1];
    pos += 2 + sidLen + 4;
    const r1CNonce = r1.subarray(pos, pos + 16);
    pos += 16;
    const r1EC = r1.subarray(pos, pos + 32);
    pos += 32;
    const leaseLen = (r1[pos] << 8) | r1[pos + 1];
    const r1Lease = r1.subarray(pos + 2, pos + 2 + leaseLen);

    const hostEph = await startResumptionEphemeral();
    const sNonce = new Uint8Array(new ArrayBuffer(16)).fill(0x99);
    const rHash = await computeResumptionTranscriptHash({
      sessionId: fixture.handoff.sessionId,
      epoch: 1,
      tHash,
      cNonce: r1CNonce,
      sNonce,
      clientEphemeralPub: r1EC,
      serverEphemeralPub: hostEph.publicKey,
      leaseHash: await sha256(r1Lease),
    });
    const nextKeys = await hostEph.deriveKeys(hostKeys.resumptionSecret, r1EC, rHash);
    const kcAN = await computeResumptionKeyConfirmationA(nextKeys.kcKeyA, rHash);
    rWs.receiveBinary(encodeResumptionResponseFrame(sNonce, hostEph.publicKey, kcAN));
    await waitForCondition(
      () => session.getSnapshot().state === 'RESUMING_AWAITING_ACK',
      'RESUMING_AWAITING_ACK',
    );
    const hostNextRestAead = new AssistAeadChannel({
      sendKey: nextKeys.restH2c,
      recvKey: nextKeys.restC2h,
      sessionId: fixture.handoff.sessionId,
      leg: AssistLeg.REST,
      sendDir: AssistDir.HOST_TO_CLIENT,
      recvDir: AssistDir.CLIENT_TO_HOST,
      epoch: 1,
    });
    return { rWs, nextKeys, hostNextRestAead };
  }

  it('ignores stale epoch-0 liveAead.open() rejection during RESUMING_AWAITING_R2, RESUMING_AWAITING_ACK, and epoch-1 ACTIVE_CONNECTED (M1)', async () => {
    // Case A: stale liveAead.open() rejects while in RESUMING_AWAITING_R2 -> must NOT abort resumption.
    {
      const fixture = await createFixture();
      const session = new SupportSession(fixture.handoff, {
        webSocketFactory: (u, p) => {
          const s = new FakeWebSocket(u, p);
          fixture.sockets.push(s);
          return s;
        },
        nowMonoSec: () => fixture.monoSec,
      });
      const { restWs, liveWs } = await driveToActive(fixture, session);
      const internal = session as unknown as {
        liveAead: AssistAeadChannel | null;
        restAead: AssistAeadChannel | null;
      };
      const epoch0LiveAead = internal.liveAead!;

      let rejectStaleLiveOpen!: (err: Error) => void;
      vi.spyOn(epoch0LiveAead, 'open').mockImplementationOnce(
        () =>
          new Promise<Uint8Array<ArrayBuffer>>((_resolve, reject) => {
            rejectStaleLiveOpen = reject;
          }),
      );

      liveWs.receiveBinary(new Uint8Array(32).fill(1));
      await flushMicrotasks(5);

      // Freeze epoch 0 and advance to RESUMING_AWAITING_R2.
      restWs.receiveText({ e: 'peer-down' });
      await waitForCondition(() => session.getSnapshot().state === 'FROZEN_FOR_RESUMPTION', 'frozen');
      const rWs = fixture.sockets[fixture.sockets.length - 1];
      rWs.open(SUPPORT_RELAY_SUBPROTOCOL);
      rWs.receiveText({ e: 'challenge', nonce: bytesToBase64Url(new Uint8Array(16).fill(0x51)) });
      await waitForCondition(() => rWs.sentTexts.length >= 1, 'hello');
      rWs.receiveText({ e: 'peer-up' });
      await waitForCondition(
        () => session.getSnapshot().state === 'RESUMING_AWAITING_R2' && rWs.sentBinaries.length >= 1,
        'RESUMING_AWAITING_R2',
      );

      // Stale epoch-0 liveAead.open() rejects with AEAD_FROZEN.
      rejectStaleLiveOpen(new Error('AEAD_FROZEN'));
      await flushMicrotasks(15);

      expect(session.getSnapshot().state).toBe('RESUMING_AWAITING_R2');
      expect(rWs.closeCalls.length).toBe(0);
      session.teardown('done');
    }

    // Case B: stale liveAead.open() rejects while in RESUMING_AWAITING_ACK -> must NOT reset hasDiscardedPriorState or destroy epoch-1 keys.
    {
      const fixture = await createFixture();
      const session = new SupportSession(fixture.handoff, {
        webSocketFactory: (u, p) => {
          const s = new FakeWebSocket(u, p);
          fixture.sockets.push(s);
          return s;
        },
        nowMonoSec: () => fixture.monoSec,
      });
      const { restWs, liveWs, hostKeys, tHash } = await driveToActive(fixture, session);
      const internal = session as unknown as {
        liveAead: AssistAeadChannel | null;
        restAead: AssistAeadChannel | null;
        hasDiscardedPriorState: boolean;
      };
      const epoch0LiveAead = internal.liveAead!;

      let rejectStaleLiveOpen!: (err: Error) => void;
      vi.spyOn(epoch0LiveAead, 'open').mockImplementationOnce(
        () =>
          new Promise<Uint8Array<ArrayBuffer>>((_resolve, reject) => {
            rejectStaleLiveOpen = reject;
          }),
      );

      liveWs.receiveBinary(new Uint8Array(32).fill(2));
      await flushMicrotasks(5);

      restWs.receiveText({ e: 'peer-down' });
      await waitForCondition(() => session.getSnapshot().state === 'FROZEN_FOR_RESUMPTION', 'frozen');
      const { rWs, hostNextRestAead } = await advanceResumptionToAck(fixture, session, hostKeys, tHash);
      const epoch1RestAead = internal.restAead;
      const epoch1LiveAead = internal.liveAead;
      expect(epoch1RestAead).not.toBeNull();
      expect(epoch1LiveAead).not.toBeNull();
      expect(internal.hasDiscardedPriorState).toBe(true);

      rejectStaleLiveOpen(new Error('AEAD_FROZEN'));
      await flushMicrotasks(15);

      expect(session.getSnapshot().state).toBe('RESUMING_AWAITING_ACK');
      expect(internal.hasDiscardedPriorState).toBe(true);
      expect(internal.restAead).toBe(epoch1RestAead);
      expect(internal.liveAead).toBe(epoch1LiveAead);

      // Complete epoch 1 activation to confirm epoch 1 still works cleanly.
      rWs.receiveBinary(
        await hostNextRestAead.seal(
          utf8(JSON.stringify({ t: 'resume_ack', epoch: 1, granted: false, grant_epoch: 0, last_change_seq: 0 })),
        ),
      );
      await waitForCondition(
        () => session.getSnapshot().state === 'ACTIVE_CONNECTED' && session.getSnapshot().epoch === 1,
        'epoch 1 active',
      );
      session.teardown('done');
    }

    // Case C: stale epoch-0 liveAead.open() rejects AFTER session reaches epoch-1 ACTIVE_CONNECTED -> must NOT freeze epoch 1.
    {
      const fixture = await createFixture();
      const session = new SupportSession(fixture.handoff, {
        webSocketFactory: (u, p) => {
          const s = new FakeWebSocket(u, p);
          fixture.sockets.push(s);
          return s;
        },
        nowMonoSec: () => fixture.monoSec,
      });
      const { restWs, liveWs, hostKeys, tHash } = await driveToActive(fixture, session);
      const internal = session as unknown as {
        liveAead: AssistAeadChannel | null;
        restAead: AssistAeadChannel | null;
      };
      const epoch0LiveAead = internal.liveAead!;

      let rejectStaleLiveOpen!: (err: Error) => void;
      vi.spyOn(epoch0LiveAead, 'open').mockImplementationOnce(
        () =>
          new Promise<Uint8Array<ArrayBuffer>>((_resolve, reject) => {
            rejectStaleLiveOpen = reject;
          }),
      );

      liveWs.receiveBinary(new Uint8Array(32).fill(3));
      await flushMicrotasks(5);

      restWs.receiveText({ e: 'peer-down' });
      await waitForCondition(() => session.getSnapshot().state === 'FROZEN_FOR_RESUMPTION', 'frozen');
      const { rWs, hostNextRestAead } = await advanceResumptionToAck(fixture, session, hostKeys, tHash);
      rWs.receiveBinary(
        await hostNextRestAead.seal(
          utf8(JSON.stringify({ t: 'resume_ack', epoch: 1, granted: false, grant_epoch: 0, last_change_seq: 0 })),
        ),
      );
      await waitForCondition(
        () => session.getSnapshot().state === 'ACTIVE_CONNECTED' && session.getSnapshot().epoch === 1,
        'epoch 1 active',
      );
      const epoch1RestAead = internal.restAead;
      const epoch1LiveAead = internal.liveAead;

      rejectStaleLiveOpen(new Error('AEAD_FROZEN'));
      await flushMicrotasks(15);

      expect(session.getSnapshot().state).toBe('ACTIVE_CONNECTED');
      expect(session.getSnapshot().epoch).toBe(1);
      expect(internal.restAead).toBe(epoch1RestAead);
      expect(internal.liveAead).toBe(epoch1LiveAead);
      session.teardown('done');
    }
  });

  it('ignores stale epoch-0 restAead.open() rejection during RESUMING_AWAITING_ACK and guards freezeForResumption() (M1)', async () => {
    const fixture = await createFixture();
    const session = new SupportSession(fixture.handoff, {
      webSocketFactory: (u, p) => {
        const s = new FakeWebSocket(u, p);
        fixture.sockets.push(s);
        return s;
      },
      nowMonoSec: () => fixture.monoSec,
    });
    const { liveWs, hostKeys, tHash } = await driveToActive(fixture, session);
    const internal = session as unknown as {
      restRelay: unknown;
      restAead: AssistAeadChannel | null;
      liveAead: AssistAeadChannel | null;
      hasDiscardedPriorState: boolean;
      lifecycleGeneration: number;
      handleSealedRestFrame: (relay: unknown, frame: Uint8Array<ArrayBuffer>) => Promise<void>;
      freezeForResumption: (reason: string, guard?: { generation?: number; epoch?: number }) => void;
    };
    const epoch0RestRelay = internal.restRelay;
    const epoch0RestAead = internal.restAead!;
    const epoch0Gen = internal.lifecycleGeneration;

    let rejectStaleRestOpen!: (err: Error) => void;
    vi.spyOn(epoch0RestAead, 'open').mockImplementationOnce(
      () =>
        new Promise<Uint8Array<ArrayBuffer>>((_resolve, reject) => {
          rejectStaleRestOpen = reject;
        }),
    );

    // Start an in-flight epoch-0 handleSealedRestFrame() that pauses on aead.open().
    const pendingStaleRest = internal.handleSealedRestFrame(
      epoch0RestRelay,
      new Uint8Array(new ArrayBuffer(32)).fill(4),
    );
    await flushMicrotasks(5);

    // Freeze epoch 0 and advance resumption past point-of-no-return into RESUMING_AWAITING_ACK.
    liveWs.receiveText({ e: 'peer-down' });
    await waitForCondition(() => session.getSnapshot().state === 'FROZEN_FOR_RESUMPTION', 'frozen');
    const { rWs, hostNextRestAead } = await advanceResumptionToAck(fixture, session, hostKeys, tHash);
    const epoch1RestAead = internal.restAead;

    // Stale epoch-0 restAead.open() rejects while in RESUMING_AWAITING_ACK -> must NOT teardown!
    rejectStaleRestOpen(new Error('AEAD_FROZEN'));
    await pendingStaleRest;
    await flushMicrotasks(10);

    expect(session.getSnapshot().state).toBe('RESUMING_AWAITING_ACK');
    expect(internal.restAead).toBe(epoch1RestAead);
    expect(internal.hasDiscardedPriorState).toBe(true);

    // Direct freezeForResumption() during RESUMING_AWAITING_ACK MUST be ignored.
    internal.freezeForResumption('late_freeze_in_ack');
    expect(session.getSnapshot().state).toBe('RESUMING_AWAITING_ACK');
    expect(internal.hasDiscardedPriorState).toBe(true);
    expect(internal.restAead).toBe(epoch1RestAead);

    // Advance to epoch 1 ACTIVE_CONNECTED, then verify stale generation/epoch guard is rejected.
    rWs.receiveBinary(
      await hostNextRestAead.seal(
        utf8(JSON.stringify({ t: 'resume_ack', epoch: 1, granted: false, grant_epoch: 0, last_change_seq: 0 })),
      ),
    );
    await waitForCondition(
      () => session.getSnapshot().state === 'ACTIVE_CONNECTED' && session.getSnapshot().epoch === 1,
      'epoch 1 active',
    );
    internal.freezeForResumption('stale_gen', { generation: epoch0Gen, epoch: 0 });
    expect(session.getSnapshot().state).toBe('ACTIVE_CONNECTED');
    expect(session.getSnapshot().epoch).toBe(1);
    expect(internal.restAead).toBe(epoch1RestAead);

    session.teardown('done');
  });

  it('blocks active operations, live frames, freeze, and renewal scheduling during endSession() microtask window (L1)', async () => {
    const fixture = await createFixture();
    const session = new SupportSession(fixture.handoff, {
      webSocketFactory: (u, p) => {
        const s = new FakeWebSocket(u, p);
        fixture.sockets.push(s);
        return s;
      },
      nowMonoSec: () => fixture.monoSec,
    });
    const { liveWs, hostLiveAead } = await driveToActive(fixture, session);
    const internal = session as unknown as {
      restAead: AssistAeadChannel | null;
      renewalTimer: ReturnType<typeof setTimeout> | null;
      freezeForResumption: (reason: string) => void;
      scheduleNextRenewalTick: () => void;
    };
    const restAead = internal.restAead!;
    const origSeal = restAead.seal.bind(restAead);

    let resolveEndSeal!: (frame: Uint8Array<ArrayBuffer>) => void;
    vi.spyOn(restAead, 'seal').mockImplementationOnce(
      (plaintext, opts) =>
        new Promise<Uint8Array<ArrayBuffer>>((resolve) => {
          resolveEndSeal = (frame) => resolve(frame);
          void origSeal(plaintext, opts); // keep reference unused until we resolve manually
        }),
    );

    const liveListener = vi.fn();
    session.getTransport().onLiveMessage(liveListener);

    // Start endSession(): this.ending becomes true synchronously while state is still ACTIVE_CONNECTED.
    const endPromise = session.endSession('rep_end');
    await flushMicrotasks(5);
    expect(session.getSnapshot().state).toBe('ACTIVE_CONNECTED');

    // 1. isActiveConnected() rejects REST requests immediately.
    await expect(
      session.getTransport().requestView({ method: 'GET', path: '/api/health' }),
    ).rejects.toThrow(/not active/i);

    // 2. sendSealedLiveFrame() rejects live sends immediately.
    await expect(session.getTransport().sendLiveFrame(utf8('live-during-end'))).rejects.toThrow(
      /not active/i,
    );

    // 3. handleLiveBinaryFrame() ignores inbound live frames while ending.
    liveWs.receiveBinary(await hostLiveAead.seal(utf8('inbound-during-end')));
    await flushMicrotasks(10);
    expect(liveListener).not.toHaveBeenCalled();

    // 4. freezeForResumption() is a no-op while ending.
    internal.freezeForResumption('late_freeze_during_end');
    expect(session.getSnapshot().state).toBe('ACTIVE_CONNECTED');

    // 5. triggerLeaseRenewal() and scheduleNextRenewalTick() bail while ending.
    const renewCallsBefore = fixture.renewLeaseSpy.mock.calls.length;
    await session.triggerLeaseRenewal();
    expect(fixture.renewLeaseSpy.mock.calls.length).toBe(renewCallsBefore);
    internal.scheduleNextRenewalTick();
    expect(internal.renewalTimer).toBeNull();

    // Complete the paused seal and finish endSession().
    resolveEndSeal(new Uint8Array(new ArrayBuffer(32)));
    await endPromise;
    expect(session.getSnapshot().state).toBe('ENDED');
  });

  it('cleans up ephemeral, cNonce, and leaseSnapshot when teardown() runs during sha256(leaseSnapshot) in sendResumptionInit() (L2)', async () => {
    const fixture = await createFixture();
    const disposeSpy = vi.fn();
    let capturedCNonce: Uint8Array<ArrayBuffer> | null = null;
    const session = new SupportSession(fixture.handoff, {
      webSocketFactory: (u, p) => {
        const s = new FakeWebSocket(u, p);
        fixture.sockets.push(s);
        return s;
      },
      nowMonoSec: () => fixture.monoSec,
      randomBytes: (len) => {
        const buf = new Uint8Array(new ArrayBuffer(len)).fill(0xab);
        if (len === 16) {
          capturedCNonce = buf;
        }
        return buf;
      },
      resumptionEphemeralFactory: async () => ({
        publicKey: new Uint8Array(new ArrayBuffer(32)).fill(0xcd),
        deriveKeys: vi.fn(),
        dispose: disposeSpy,
      }),
    });

    const { restWs } = await driveToActive(fixture, session);
    restWs.receiveText({ e: 'peer-down' });
    await waitForCondition(() => session.getSnapshot().state === 'FROZEN_FOR_RESUMPTION', 'frozen');

    const rWs = fixture.sockets[fixture.sockets.length - 1];
    rWs.open(SUPPORT_RELAY_SUBPROTOCOL);
    rWs.receiveText({ e: 'challenge', nonce: bytesToBase64Url(new Uint8Array(16).fill(0x52)) });
    await waitForCondition(() => rWs.sentTexts.length >= 1, 'r1 hello');

    // Intercept sha256(leaseSnapshot) inside sendResumptionInit() and call teardown() while it is awaiting.
    const origDigest = crypto.subtle.digest.bind(crypto.subtle);
    let capturedLeaseSnapshot: Uint8Array | null = null;
    let resolveDigest!: (ab: ArrayBuffer) => void;
    vi.spyOn(crypto.subtle, 'digest').mockImplementationOnce((algorithm, data) => {
      if (ArrayBuffer.isView(data)) {
        capturedLeaseSnapshot = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      }
      const realPromise = origDigest(algorithm, data);
      return new Promise<ArrayBuffer>((resolve) => {
        resolveDigest = resolve;
        void realPromise;
      });
    });

    rWs.receiveText({ e: 'peer-up' });
    await waitForCondition(() => Boolean(resolveDigest), 'sha256(leaseSnapshot) awaited');

    expect(capturedCNonce).not.toBeNull();
    expect(capturedLeaseSnapshot).not.toBeNull();
    expect(capturedCNonce!.some((b) => b !== 0)).toBe(true);
    expect(capturedLeaseSnapshot!.some((b) => b !== 0)).toBe(true);

    // Teardown while sha256(leaseSnapshot) is in flight (nulls this.epochKeys).
    session.teardown('tab_closed');
    resolveDigest(new ArrayBuffer(32));
    await flushMicrotasks(20);

    expect(session.getSnapshot().state).toBe('ENDED');
    expect(disposeSpy).toHaveBeenCalledTimes(1);
    expect(capturedCNonce!.every((b) => b === 0)).toBe(true);
    expect(capturedLeaseSnapshot!.every((b) => b === 0)).toBe(true);
    expect(rWs.sentBinaries.length).toBe(0);
  });
});
