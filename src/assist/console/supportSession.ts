// Nexus Assist v3 Console Session Coordinator (Spec Sections 3.5-3.8, 4.1-4.3,
// 5.1-5.3, 7.1-7.3, 8.2, 9).
//
// Manages:
// - Initial CPace-X25519-SHA512 handshake over rid_rest (ClientInit, ServerCPace,
//   ClientCPace, ServerFinish, sealed ClientFinishAck)
// - Dedicated AES-256-GCM AEAD channels on rid_rest and rid_live
// - Authenticated liveness responses and 30s console liveness watchdog
// - PSK+DH resumption (R1/R2/R3, resume_ack, resume_client_ready, up to 3 pre-discard
//   R1 retries within the single immutable 60s reconnect window, terminal teardown
//   on any post-discard loss)
// - Serialized 60s lease renewal loop, lost-response recovery, extension_approved
//   handling, and dual delivery to relay + PC
// - Console End and fail-closed teardown that zeroes and drops every key on every exit
//
// Never imports relayHttp.ts, relayChannel.ts, or relayCrypto.ts.

import {
  ASSIST_PROTOCOL_VERSION,
  AssistAeadChannel,
  AssistCryptoError,
  AssistDir,
  AssistLeg,
  buildChannelId,
  buildClientInitSigMessage,
  buildConsoleSigMessage,
  buildDeviceSigMessage,
  buildResponderAd,
  buildServerCPaceSigMessage,
  computeInitTranscriptHash,
  computeKeyConfirmationB,
  computeResumptionInitMac,
  computeResumptionKeyConfirmationB,
  computeResumptionTranscriptHash,
  computeTranscriptHash,
  constantTimeEqual,
  copyBytes,
  deriveInitialSessionKeys,
  hexToBytes,
  MAX_FRAME_PLAINTEXT_BYTES,
  sha256,
  startResumptionEphemeral,
  utf8,
  verifyKeyConfirmationA,
  verifyResumptionKeyConfirmationA,
  wipeBytes,
  type CPaceSession,
  type EpochSessionKeys,
  type ResumptionEphemeral,
} from '../crypto';
import { isCanonicalHex64, isCanonicalUuid } from '../shared/encoding';
import {
  importCanonicalP256SpkiDer,
  parseEnvelope,
  requireNonEmptyString,
  requireSafeInt,
  verifyP256IeeeP1363,
} from '../shared/envelope';
import { ConsoleApiError, HARD_SESSION_CAP_SEC } from './consoleApi';
import {
  decodeHandshakeAbort,
  decodeResumptionResponse,
  decodeServerCPace,
  decodeServerFinish,
  encodeClientCPace,
  encodeClientInit,
  encodeHandshakeAbort,
  encodeResumptionFinish,
  encodeResumptionInit,
  HandshakeAbortCode,
  parseInitiatorAd,
  parseStrictJsonObject,
  serializeClientReady,
  serializeLeaseUpdate,
  serializeLivenessResponse,
  serializeRekeyRequired,
  serializeResumeClientReady,
  serializeSessionEnd,
} from './handshakeWire';
import type { AssistConsoleHandoffContext } from './sessionHandoff';
import {
  SupportRelayClient,
  WS_CLOSE_LEASE_EXPIRED_OR_REVOKED,
  WS_CLOSE_NORMAL,
  type RelayWebSocketFactory,
} from './supportRelayClient';
import { CB_MAX_FRAME_BYTES } from '../shared/cobrowseCodec';
import type { CobrowseTransport } from '../shared/cobrowseTransport';
import { SessionTrail } from './sessionTrail';

export const MAX_CONSOLE_HANDSHAKE_ATTEMPTS = 3;
export const MAX_RECONNECTS = 20;
export const MAX_PRE_DISCARD_R1_RETRIES = 3;
const TIMER_LATE_THRESHOLD_MS = 1000;
const PROBE_GAP_RECORD_SEC = 20;
const PROBE_SLOW_RECORD_MS = 1000;
const HIDDEN_BASELINE_PROBES = 3;
export const MAX_PRE_PEER_UP_RECONNECT_ATTEMPTS = 5;
export const RECONNECT_BACKOFF_BASE_MS = 250;
export const RECONNECT_BACKOFF_MAX_MS = 4000;
export const RECONNECT_WINDOW_SEC = 60;
export const RESUME_STAGE_TIMEOUT_SEC = 10;
export const CONSOLE_LIVENESS_TIMEOUT_SEC = 30;
export const LEASE_RENEWAL_INTERVAL_SEC = 60;
export const LEASE_IMMEDIATE_RENEW_THRESHOLD_SEC = 120;
export const MAX_LEASE_LIFETIME_SEC = 180;
export const MAX_CLOCK_SKEW_SEC = 30;
export const MAX_EXTENSION_INCREMENT_SEC = 1800;

export type SupportSessionState =
  | 'IDLE'
  | 'CONNECTING_INITIAL'
  | 'AWAITING_SERVER_CPACE'
  | 'AWAITING_SERVER_FINISH'
  | 'AWAITING_RETRY'
  | 'AWAITING_IDENTITY_APPROVAL'
  | 'ACTIVE_CONNECTED'
  | 'FROZEN_FOR_RESUMPTION'
  | 'RESUMING_AWAITING_R2'
  | 'RESUMING_AWAITING_ACK'
  | 'ENDED';

export interface SupportSessionSnapshot {
  readonly state: SupportSessionState;
  readonly epoch: number;
  readonly consoleAttempts: number;
  readonly leaseSeq: number;
  readonly maxSessionExp: number;
  readonly serviceVersion: string;
  readonly endReason: string | null;
  readonly lastError: string | null;
}

export interface SupportSessionDeps {
  readonly webSocketFactory?: RelayWebSocketFactory;
  readonly nowMonoSec?: () => number;
  readonly randomBytes?: (len: number) => Uint8Array<ArrayBuffer>;
  /** Test-only override for deterministic CPace responder creation (interop vectors). */
  readonly cpaceFactory?: (
    secretDigits6: string,
    sid: Uint8Array<ArrayBuffer>,
  ) => Promise<CPaceSession>;
  /** Test-only override for deterministic resumption ephemeral creation. */
  readonly resumptionEphemeralFactory?: () => Promise<ResumptionEphemeral>;
  readonly onStateChange?: (snapshot: SupportSessionSnapshot) => void;
  readonly onActive?: (transport: CobrowseTransport) => void;
  /** Page signals an active session watches; null watches none. Defaults to this page. */
  readonly pageLifecycle?: SessionPageLifecycle | null;
}

export interface SessionPageLifecycle {
  readonly document: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>;
}

function defaultPageLifecycle(): SessionPageLifecycle | null {
  return typeof document === 'undefined' ? null : { document };
}

function decodeCbBase64(d: unknown): Uint8Array<ArrayBuffer> | null {
  if (typeof d !== 'string' || d.length === 0 || d.length > Math.ceil((CB_MAX_FRAME_BYTES * 4) / 3) + 8) return null;
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(d) || d.length % 4 !== 0) return null;
  const binary = atob(d);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

function defaultNowMonoSec(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now() / 1000;
  }
  return Date.now() / 1000;
}

function defaultRandomBytes(len: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(len));
  crypto.getRandomValues(out);
  return out;
}

interface ActiveEpochSecrets {
  restC2h: CryptoKey;
  restH2c: CryptoKey;
  liveC2h: CryptoKey;
  liveH2c: CryptoKey;
  resumeAuthKey: CryptoKey;
  resumptionSecret: CryptoKey;
}

function toActiveEpochSecrets(derived: EpochSessionKeys): ActiveEpochSecrets {
  return {
    restC2h: derived.restC2h,
    restH2c: derived.restH2c,
    liveC2h: derived.liveC2h,
    liveH2c: derived.liveH2c,
    resumeAuthKey: derived.resumeAuthKey,
    resumptionSecret: derived.resumptionSecret,
  };
}

const RELAY_LEASE_END_REASONS = new Set([
  'lease expired',
  'lease expired, revoked, or quota exceeded',
  'renewal lease already expired',
  'session expired',
]);

/** The relay closes with 4403 for a revoked session, an expired lease, and any other refusal, such as a restarted relay that lost the session. */
export function relayForbiddenEndReason(closeReason: string): string {
  if (closeReason === 'revoked: removed') return 'relay_revoked';
  if (closeReason === 'revoked: superseded') return 'relay_superseded';
  // A relay without revoke categories closes with 'revoked' or 'session revoked' for every reason.
  if (closeReason.startsWith('revoked') || closeReason === 'session revoked') return 'relay_ended';
  if (RELAY_LEASE_END_REASONS.has(closeReason)) return 'relay_lease_expired_or_revoked';
  return 'relay_refused';
}

export class SupportSession {
  private readonly handoff: AssistConsoleHandoffContext;
  private readonly deps: SupportSessionDeps;
  private readonly nowMonoSec: () => number;
  private readonly randomBytes: (len: number) => Uint8Array<ArrayBuffer>;

  private state: SupportSessionState = 'IDLE';
  private endReason: string | null = null;
  private lastError: string | null = null;

  // Owned mutable copies wiped on teardown.
  private repCredentialEnvelope: Uint8Array<ArrayBuffer>;
  private activeLeaseEnvelope: Uint8Array<ArrayBuffer>;
  private consoleKeySpkiDer: Uint8Array<ArrayBuffer>;
  private deviceKeyFpBytes: Uint8Array<ArrayBuffer>;
  private consoleKeyFpBytes: Uint8Array<ArrayBuffer>;

  // Clock & lease state.
  private readonly anchorServerTimeSec: number;
  private readonly anchorMonoStartSec: number;
  private readonly initialLeaseIat: number;
  private readonly initialMaxSessionExp: number;
  private leaseSeq: number;
  private leaseExp: number;
  private maxSessionExp: number;
  private extended = false;
  private readonly leaseMaxBytes: number;
  private nextRenewChallenge: string;
  private leaseDeadlineMonoSec: number;
  private maxSessionDeadlineMonoSec: number;
  private activeStartedMonoSec: number | null = null;

  // Handshake & crypto state.
  private serviceVersion = '';
  private consoleAttempts = 0;
  private lifecycleGeneration = 0;
  private ending = false;
  private pendingSecretDigits: string | null = null;
  private cNonce: Uint8Array<ArrayBuffer> | null = null;
  private sNonce: Uint8Array<ArrayBuffer> | null = null;
  private clientInitBytes: Uint8Array<ArrayBuffer> | null = null;
  private tHash: Uint8Array<ArrayBuffer> | null = null;
  private deviceVerifyKey: CryptoKey | null = null;
  private activeCPace: CPaceSession | null = null;
  private pendingKcA: CryptoKey | null = null;
  private pendingEpochKeys: ActiveEpochSecrets | null = null;

  // Active epoch state.
  private epoch = 0;
  private epochKeys: ActiveEpochSecrets | null = null;
  private restAead: AssistAeadChannel | null = null;
  private liveAead: AssistAeadChannel | null = null;

  // Resumption state.
  private reconnectDeadlineMonoSec: number | null = null;
  private preDiscardRetries = 0;
  private prePeerUpReconnectAttempts = 0;
  private resumptionGeneration = 0;
  private hasDiscardedPriorState = false;
  private pendingEphemeral: ResumptionEphemeral | null = null;
  private resumeCNonce: Uint8Array<ArrayBuffer> | null = null;
  private resumeLeaseEnvelope: Uint8Array<ArrayBuffer> | null = null;

  // Relay sockets and serialized receive queues.
  private restRelay: SupportRelayClient | null = null;
  private liveRelay: SupportRelayClient | null = null;
  private restPeerUpHandled = false;
  private livePeerUpHandled = false;
  private restRecvQueue: Promise<void> = Promise.resolve();
  private liveRecvQueue: Promise<void> = Promise.resolve();
  private restSendQueue: Promise<void> = Promise.resolve();
  private liveSendQueue: Promise<void> = Promise.resolve();

  // Timers & serialized renewal queue.
  private renewalTimer: ReturnType<typeof setTimeout> | null = null;
  private expiryTimer: ReturnType<typeof setTimeout> | null = null;
  private livenessTimer: ReturnType<typeof setTimeout> | null = null;
  private stageTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectBackoffTimer: ReturnType<typeof setTimeout> | null = null;
  private renewalChain: Promise<void> = Promise.resolve();
  private renewalStarted = false;

  // Application REST & live client.
  private readonly liveListeners = new Set<(plaintext: Uint8Array<ArrayBuffer>) => void>();
  private readonly resumeListeners = new Set<() => void>();
  private readonly suspendListeners = new Set<() => void>();
  private readonly transport: CobrowseTransport;
  private disposed = false;

  private readonly trail = new SessionTrail();
  private readonly pageLifecycle: SessionPageLifecycle | null;
  private lastLivenessMonoSec: number | null = null;
  private lastProbeArrivedMonoSec: number | null = null;
  private hiddenProbesRecorded = 0;
  private frameArrivedMonoSec = 0;
  private lastOpenMs = 0;
  private r1SentMonoSec = 0;
  private r3SentMonoSec = 0;
  private detachPageLifecycle: (() => void) | null = null;

  constructor(handoff: AssistConsoleHandoffContext, deps: SupportSessionDeps = {}) {
    this.handoff = handoff;
    this.deps = deps;
    this.nowMonoSec = deps.nowMonoSec ?? defaultNowMonoSec;
    this.randomBytes = deps.randomBytes ?? defaultRandomBytes;
    this.pageLifecycle = deps.pageLifecycle === undefined ? defaultPageLifecycle() : deps.pageLifecycle;

    this.repCredentialEnvelope = copyBytes(handoff.repCredentialEnvelope);
    this.activeLeaseEnvelope = copyBytes(handoff.leaseEnvelope);
    this.consoleKeySpkiDer = copyBytes(handoff.consoleKeySpkiDer);
    this.deviceKeyFpBytes = hexToBytes(handoff.deviceKeyFpHex);
    this.consoleKeyFpBytes = hexToBytes(handoff.consoleKeyFpHex);

    const nowMono = this.nowMonoSec();
    this.anchorServerTimeSec = handoff.serverTimeSec ?? handoff.estimatedServerNowSec - 2;
    this.anchorMonoStartSec = handoff.monoReqStartSec ?? nowMono;

    this.leaseSeq = handoff.initialLeaseSeq;
    this.leaseExp = handoff.initialLeaseExp;
    this.maxSessionExp = handoff.maxSessionExp;
    this.initialMaxSessionExp = handoff.maxSessionExp;
    this.initialLeaseIat = handoff.initialLeaseIat ?? handoff.initialLeaseExp - MAX_LEASE_LIFETIME_SEC;
    this.nextRenewChallenge = handoff.initialRenewChallenge;

    if (!Number.isSafeInteger(handoff.initialLeaseMaxBytes) || handoff.initialLeaseMaxBytes <= 0) {
      throw new Error('Invalid initialLeaseMaxBytes');
    }
    this.leaseMaxBytes = handoff.initialLeaseMaxBytes;

    const estNow = this.getEstimatedServerNowSec();
    this.maxSessionDeadlineMonoSec =
      nowMono + Math.min(HARD_SESSION_CAP_SEC, Math.max(0, this.maxSessionExp - estNow));
    this.leaseDeadlineMonoSec = Math.min(
      nowMono + Math.min(MAX_LEASE_LIFETIME_SEC, Math.max(0, this.leaseExp - estNow)),
      this.maxSessionDeadlineMonoSec,
    );

    this.transport = {
      sessionId: handoff.sessionId,
      brandId: handoff.brandId,
      brandName: handoff.brandName,
      sendFrame: (bytes: Uint8Array): Promise<void> => this.sendCbFrame(bytes),
      onFrame: (listener) => {
        this.liveListeners.add(listener);
        return () => {
          this.liveListeners.delete(listener);
        };
      },
      onResume: (listener) => {
        this.resumeListeners.add(listener);
        return () => {
          this.resumeListeners.delete(listener);
        };
      },
      onSuspend: (listener) => {
        this.suspendListeners.add(listener);
        return () => {
          this.suspendListeners.delete(listener);
        };
      },
      endSession: (reason = 'rep_end') => this.endSession(reason),
      clock: () => {
        if (this.activeStartedMonoSec === null) return null;
        const now = this.nowMonoSec();
        return {
          elapsedSeconds: Math.max(0, now - this.activeStartedMonoSec),
          remainingSeconds: Math.max(0, this.maxSessionDeadlineMonoSec - now),
        };
      },
    };
  }

  getSnapshot(): SupportSessionSnapshot {
    return {
      state: this.state,
      epoch: this.epoch,
      consoleAttempts: this.consoleAttempts,
      leaseSeq: this.leaseSeq,
      maxSessionExp: this.maxSessionExp,
      serviceVersion: this.serviceVersion,
      endReason: this.endReason,
      lastError: this.lastError,
    };
  }

  getTransport(): CobrowseTransport {
    return this.transport;
  }

  /** What happened to this session as text the rep can copy: states, page events and the reasons servers and sockets gave. */
  describeTrail(header: readonly string[] = []): string {
    return this.trail.format([
      ...header,
      `session ${this.handoff.sessionId}`,
      `end reason ${this.endReason ?? 'none'}`,
      ...(this.lastError ? [`last error ${this.lastError}`] : []),
    ]);
  }

  getEstimatedServerNowSec(): number {
    const elapsed = Math.max(0, this.nowMonoSec() - this.anchorMonoStartSec);
    return Math.floor(this.anchorServerTimeSec + elapsed + 2);
  }

  /**
   * Starts (or retries after an explicit rep re-entry) the CPace handshake over rid_rest.
   */
  startHandshake(secretDigits6: string): void {
    if (this.disposed || this.state === 'ENDED') {
      throw new Error('Session has ended');
    }
    if (this.state !== 'IDLE' && this.state !== 'AWAITING_RETRY') {
      throw new Error(`Cannot start handshake in state "${this.state}"`);
    }
    if (this.consoleAttempts >= MAX_CONSOLE_HANDSHAKE_ATTEMPTS) {
      this.teardown('attempts_exhausted', 'Maximum handshake attempts reached');
      throw new Error('Maximum handshake attempts reached');
    }
    const clean = secretDigits6.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(clean)) {
      throw new Error('Secret code must be exactly 6 digits');
    }
    if (this.nowMonoSec() >= this.getAuthDeadlineMonoSec()) {
      this.teardown('lease_expired', 'Lease expired before handshake');
      throw new Error('Lease expired');
    }

    this.lifecycleGeneration += 1;
    this.pendingSecretDigits = clean;
    this.lastError = null;
    this.restPeerUpHandled = false;
    this.transition('CONNECTING_INITIAL');
    this.attachPageLifecycle();
    this.scheduleExpiryTimer();
    this.openRestRelayForInitial();
  }

  /**
   * Explicitly ends the session from the console using K_con PoP and tears down all keys.
   */
  async endSession(reason: 'rep_end' | 'console_error' = 'rep_end'): Promise<void> {
    if (this.state === 'ENDED' || this.ending) {
      return;
    }
    this.ending = true;
    this.clearAllTimers();
    if (this.state === 'ACTIVE_CONNECTED' && this.restAead && this.restRelay?.isGreeted) {
      const endPayload = serializeSessionEnd(reason);
      if (this.restAead.canSeal(endPayload.byteLength, false)) {
        try {
          await this.sendSealedRestFrame(endPayload, false);
        } catch {
          // Best-effort sealed session_end before teardown.
        }
      }
    }
    // Tear down local state, sockets, timers, and keys BEFORE awaiting /end/console
    // so there is no active-session window while network I/O is pending (Spec Sections 4, 5.1, 7.3).
    this.teardown(reason, null);
    try {
      await this.handoff.endSession(reason);
    } catch {
      // Best-effort API console end; local teardown already completed.
    }
  }

  /**
   * Idempotent fail-closed teardown. Zeroes and drops every secret, key, socket, and timer.
   */
  teardown(reason: string, errorMessage: string | null = null): void {
    console.warn(`[assist] session ended: ${reason}${errorMessage ? ` (${errorMessage})` : ''}`);
    if (this.disposed && this.state === 'ENDED') {
      return;
    }
    this.disposed = true;
    this.ending = true;
    this.endReason = this.endReason ?? reason;
    if (errorMessage) {
      this.lastError = errorMessage;
    }
    this.trail.record('ended', this.withProbeAge(`${reason}${errorMessage ? ` (${errorMessage})` : ''}`));
    this.detachPageLifecycle?.();
    this.detachPageLifecycle = null;
    this.state = 'ENDED';
    this.lifecycleGeneration += 1;
    this.resumptionGeneration += 1;
    this.pendingSecretDigits = null;
    this.nextRenewChallenge = '';

    this.clearAllTimers();

    if (this.restRelay) {
      this.restRelay.close(WS_CLOSE_NORMAL, reason);
      this.restRelay = null;
    }
    if (this.liveRelay) {
      this.liveRelay.close(WS_CLOSE_NORMAL, reason);
      this.liveRelay = null;
    }

    this.liveListeners.clear();
    this.resumeListeners.clear();
    this.suspendListeners.clear();

    this.restAead?.freeze();
    this.restAead = null;
    this.liveAead?.freeze();
    this.liveAead = null;

    this.epochKeys = null;
    this.pendingEpochKeys = null;
    this.pendingEphemeral?.dispose();
    this.pendingEphemeral = null;
    this.activeCPace?.dispose();
    this.activeCPace = null;

    this.pendingKcA = null;
    this.deviceVerifyKey = null;

    this.wipeBufferRef('cNonce');
    this.wipeBufferRef('sNonce');
    this.wipeBufferRef('clientInitBytes');
    this.wipeBufferRef('tHash');
    this.wipeBufferRef('resumeCNonce');
    this.wipeBufferRef('resumeLeaseEnvelope');
    wipeBytes(this.repCredentialEnvelope);
    wipeBytes(this.activeLeaseEnvelope);
    wipeBytes(this.consoleKeySpkiDer);
    wipeBytes(this.deviceKeyFpBytes);
    wipeBytes(this.consoleKeyFpBytes);

    this.emitState();
  }

  private wipeBufferRef(
    key:
      | 'cNonce'
      | 'sNonce'
      | 'clientInitBytes'
      | 'tHash'
      | 'resumeCNonce'
      | 'resumeLeaseEnvelope',
  ): void {
    const buf = this[key];
    if (buf) {
      wipeBytes(buf);
      this[key] = null;
    }
  }

  private currentState(): SupportSessionState {
    return this.state;
  }

  private isEnded(): boolean {
    return this.state === 'ENDED';
  }

  private transition(next: SupportSessionState): void {
    if (next !== this.state) this.trail.record('state', next);
    this.state = next;
    this.emitState();
  }

  private probeAge(): string | null {
    if (this.lastLivenessMonoSec === null) return null;
    return `last probe ${Math.round(this.nowMonoSec() - this.lastLivenessMonoSec)}s ago`;
  }

  private withProbeAge(text: string): string {
    const age = this.probeAge();
    return age ? `${text}; ${age}` : text;
  }

  private pageHidden(): boolean {
    return this.pageLifecycle?.document.visibilityState === 'hidden';
  }

  /** setTimeout that notes in the trail when the timer fires well after its due time. */
  private armTimer(name: string, delayMs: number, fn: () => void): ReturnType<typeof setTimeout> {
    const dueMonoSec = this.nowMonoSec() + delayMs / 1000;
    return setTimeout(() => {
      const lateMs = Math.round((this.nowMonoSec() - dueMonoSec) * 1000);
      if (lateMs > TIMER_LATE_THRESHOLD_MS) this.recordSafely('timer_late', `${name} +${lateMs}ms`);
      fn();
    }, delayMs);
  }

  private recordSafely(event: string, detail: string): void {
    try {
      this.trail.record(event, detail);
    } catch {
      // Diagnostics must never affect the session.
    }
  }

  private sinceMs(monoSec: number): number {
    return Math.round((this.nowMonoSec() - monoSec) * 1000);
  }

  /** Milestones of one relay socket, recorded as a single trail line once peer_up (or the close) ends the wait. */
  private legTiming(name: string) {
    const marks: string[] = [];
    let flushed = false;
    const flush = () => {
      if (flushed || marks.length === 0) return;
      flushed = true;
      this.trail.record(name, marks.join(' '));
    };
    return {
      flush,
      options: {
        nowMs: () => this.nowMonoSec() * 1000,
        onAbandon: flush,
        onMilestone: (stage: string, ms: number) => {
          marks.push(`${stage} ${Math.round(ms)}ms`);
          if (stage === 'peer_up') flush();
        },
      },
    };
  }

  private recordProbe(arrivedMonoSec: number, openMs: number): void {
    try {
      const gapSec = this.lastProbeArrivedMonoSec === null ? null : arrivedMonoSec - this.lastProbeArrivedMonoSec;
      this.lastProbeArrivedMonoSec = arrivedMonoSec;
      const answeredMs = this.sinceMs(arrivedMonoSec);
      const anomalous = (gapSec !== null && gapSec > PROBE_GAP_RECORD_SEC) || openMs + answeredMs > PROBE_SLOW_RECORD_MS;
      // Hidden probes are steady, so the first few after each hide are the baseline.
      const baseline = this.pageHidden() && this.hiddenProbesRecorded < HIDDEN_BASELINE_PROBES;
      if (!anomalous && !baseline) return;
      if (baseline) this.hiddenProbesRecorded += 1;
      this.trail.record(
        'probe',
        `gap ${gapSec === null ? 'first' : `${gapSec.toFixed(1)}s`} open ${Math.round(openMs)}ms answered ${answeredMs}ms`,
      );
    } catch {
      // Diagnostics must never affect the session.
    }
  }

  private attachPageLifecycle(): void {
    const page = this.pageLifecycle;
    if (!page || this.detachPageLifecycle || this.state === 'ENDED') return;
    const doc = page.document;
    const onVisibility = () => {
      if (doc.visibilityState === 'hidden') this.hiddenProbesRecorded = 0;
      this.trail.record(doc.visibilityState === 'hidden' ? 'page_hidden' : 'page_visible');
    };
    const onFreeze = () => this.trail.record('page_frozen');
    const onResume = () => this.handlePageResumed();
    doc.addEventListener('visibilitychange', onVisibility);
    doc.addEventListener('freeze', onFreeze);
    doc.addEventListener('resume', onResume);
    if (doc.visibilityState === 'hidden') this.trail.record('page_hidden');
    this.detachPageLifecycle = () => {
      doc.removeEventListener('visibilitychange', onVisibility);
      doc.removeEventListener('freeze', onFreeze);
      doc.removeEventListener('resume', onResume);
    };
  }

  private handlePageResumed(): void {
    this.trail.record('page_resumed', this.probeAge() ?? undefined);
    if (this.state !== 'ACTIVE_CONNECTED' || this.ending || this.lastLivenessMonoSec === null) return;
    // The PC gives up on this page that long after the last probe, so only a resumption can continue the session.
    if (this.nowMonoSec() - this.lastLivenessMonoSec >= CONSOLE_LIVENESS_TIMEOUT_SEC) {
      this.freezeForResumption('page_resumed_after_freeze');
    }
  }

  private emitState(): void {
    try {
      this.deps.onStateChange?.(this.getSnapshot());
    } catch {
      // Ignore listener errors.
    }
  }

  private getAuthDeadlineMonoSec(): number {
    return Math.min(this.leaseDeadlineMonoSec, this.maxSessionDeadlineMonoSec);
  }

  private getCombinedResumptionDeadlineMonoSec(): number {
    const auth = this.getAuthDeadlineMonoSec();
    if (this.reconnectDeadlineMonoSec === null) {
      return auth;
    }
    return Math.min(this.reconnectDeadlineMonoSec, auth);
  }

  private clearAllTimers(): void {
    if (this.renewalTimer) {
      clearTimeout(this.renewalTimer);
      this.renewalTimer = null;
    }
    if (this.expiryTimer) {
      clearTimeout(this.expiryTimer);
      this.expiryTimer = null;
    }
    if (this.livenessTimer) {
      clearTimeout(this.livenessTimer);
      this.livenessTimer = null;
    }
    if (this.stageTimer) {
      clearTimeout(this.stageTimer);
      this.stageTimer = null;
    }
    if (this.reconnectBackoffTimer) {
      clearTimeout(this.reconnectBackoffTimer);
      this.reconnectBackoffTimer = null;
    }
  }

  private clearStageTimer(): void {
    if (this.stageTimer) {
      clearTimeout(this.stageTimer);
      this.stageTimer = null;
    }
    if (this.reconnectBackoffTimer) {
      clearTimeout(this.reconnectBackoffTimer);
      this.reconnectBackoffTimer = null;
    }
  }

  private scheduleExpiryTimer(): void {
    if (this.expiryTimer) {
      clearTimeout(this.expiryTimer);
      this.expiryTimer = null;
    }
    if (this.state === 'ENDED' || this.ending) return;
    const remainingSec = this.getAuthDeadlineMonoSec() - this.nowMonoSec();
    if (remainingSec <= 0) {
      this.teardown('lease_expired', 'Session lease or duration ceiling expired');
      return;
    }
    this.expiryTimer = setTimeout(() => {
      this.expiryTimer = null;
      if (this.state === 'ENDED' || this.ending) return;
      if (this.nowMonoSec() >= this.getAuthDeadlineMonoSec()) {
        this.teardown('lease_expired', 'Session lease or duration ceiling expired');
      } else {
        this.scheduleExpiryTimer();
      }
    }, Math.ceil(remainingSec * 1000));
  }

  private resetLivenessWatchdog(): void {
    if (this.livenessTimer) {
      clearTimeout(this.livenessTimer);
      this.livenessTimer = null;
    }
    if (this.state !== 'ACTIVE_CONNECTED' || this.ending) return;
    const gen = this.lifecycleGeneration;
    const epoch = this.epoch;
    this.livenessTimer = this.armTimer('liveness', CONSOLE_LIVENESS_TIMEOUT_SEC * 1000, () => {
      this.livenessTimer = null;
      if (this.state === 'ACTIVE_CONNECTED' && !this.ending) {
        this.freezeForResumption('liveness_timeout', { generation: gen, epoch });
      }
    });
  }

  // --- Initial Handshake over rid_rest ---

  private openRestRelayForInitial(): void {
    if (this.restRelay) {
      this.restRelay.close(WS_CLOSE_NORMAL, 'restarting');
      this.restRelay = null;
    }

    const leg = this.legTiming('rest_relay');
    const relay = new SupportRelayClient({
      ...leg.options,
      relayUrl: this.handoff.relayUrl,
      sessionId: this.handoff.sessionId,
      rid: this.handoff.ridRest,
      consoleKeySpkiDer: this.consoleKeySpkiDer,
      getLeaseEnvelope: () => this.activeLeaseEnvelope,
      signWithConsoleKey: (msg) => this.handoff.signWithConsoleKey(msg),
      webSocketFactory: this.deps.webSocketFactory,
      onPeerUp: () => {
        if (this.restRelay !== relay) return;
        if (this.restPeerUpHandled) {
          // Duplicated peer-up MUST be ignored (never resend ClientInit or reset AEAD counters).
          return;
        }
        if (this.state !== 'CONNECTING_INITIAL') {
          return;
        }
        this.restPeerUpHandled = true;
        const gen = this.lifecycleGeneration;
        this.transition('AWAITING_SERVER_CPACE');
        void this.sendClientInit(relay, gen);
      },
      onPeerDown: () => {
        if (this.restRelay !== relay) return;
        this.handleRestDisconnect('peer_down');
      },
      onBinaryFrame: (frame) => {
        if (this.restRelay !== relay) return;
        const gen = this.lifecycleGeneration;
        const arrivedMonoSec = this.nowMonoSec();
        this.restRecvQueue = this.restRecvQueue
          .then(() => this.handleRestBinaryFrame(relay, frame, arrivedMonoSec))
          .catch((err) => {
            if (this.restRelay !== relay || gen !== this.lifecycleGeneration || this.ending) return;
            this.handleRestFatalError(err instanceof Error ? err : new Error(String(err)));
          });
      },
      onClose: (code, reason) => {
        if (this.restRelay !== relay) return;
        leg.flush();
        if (code === WS_CLOSE_LEASE_EXPIRED_OR_REVOKED) {
          this.teardown(relayForbiddenEndReason(reason), `Relay closed with 4403 (${reason})`);
          return;
        }
        this.handleRestDisconnect(`ws_close_${code}:${reason}`);
      },
      onError: (err) => {
        if (this.restRelay !== relay) return;
        this.lastError = err.message;
      },
    });

    this.restRelay = relay;
    relay.connect();
  }

  private async sendClientInit(relay: SupportRelayClient, gen: number): Promise<void> {
    try {
      const cNonce = this.randomBytes(16);
      this.wipeBufferRef('cNonce');
      this.cNonce = cNonce;

      const [repCredHash, leaseHash] = await Promise.all([
        sha256(this.repCredentialEnvelope),
        sha256(this.activeLeaseEnvelope),
      ]);
      if (
        gen !== this.lifecycleGeneration ||
        this.state !== 'AWAITING_SERVER_CPACE' ||
        this.restRelay !== relay
      ) {
        return;
      }

      const initSigMsg = buildClientInitSigMessage(cNonce, repCredHash, leaseHash);
      const initSig = await this.handoff.signWithConsoleKey(initSigMsg);
      if (
        gen !== this.lifecycleGeneration ||
        this.state !== 'AWAITING_SERVER_CPACE' ||
        this.restRelay !== relay
      ) {
        return;
      }

      const frame = encodeClientInit({
        cNonce,
        repCredentialEnvelope: this.repCredentialEnvelope,
        leaseEnvelope: this.activeLeaseEnvelope,
        consoleKeySpkiDer: this.consoleKeySpkiDer,
        initSig,
      });
      this.wipeBufferRef('clientInitBytes');
      this.clientInitBytes = copyBytes(frame);
      relay.sendBinary(frame);
    } catch (err) {
      if (gen !== this.lifecycleGeneration || this.state === 'ENDED') return;
      this.teardown(
        'client_init_failed',
        err instanceof Error ? err.message : 'Failed to send ClientInit',
      );
    }
  }

  private async handleRestBinaryFrame(
    relay: SupportRelayClient,
    frame: Uint8Array<ArrayBuffer>,
    arrivedMonoSec: number,
  ): Promise<void> {
    if (this.state === 'ENDED' || this.restRelay !== relay) return;
    this.frameArrivedMonoSec = arrivedMonoSec;

    // Strict phase separation (Spec Section 3.5): NEVER try both handshake and AEAD decoders.
    if (this.state === 'AWAITING_SERVER_CPACE') {
      await this.handleServerCPaceFrame(relay, frame);
      return;
    }
    if (this.state === 'AWAITING_SERVER_FINISH') {
      await this.handleServerFinishFrame(relay, frame);
      return;
    }
    if (this.state === 'RESUMING_AWAITING_R2') {
      await this.handleResumptionResponseFrame(relay, frame);
      return;
    }
    if (
      this.state === 'AWAITING_IDENTITY_APPROVAL' ||
      this.state === 'ACTIVE_CONNECTED' ||
      this.state === 'RESUMING_AWAITING_ACK'
    ) {
      await this.handleSealedRestFrame(relay, frame);
      return;
    }

    // Any binary frame in CONNECTING_INITIAL, FROZEN_FOR_RESUMPTION, etc. is invalid.
    this.handleRestDisconnect('unexpected_binary_frame');
  }

  private async handleServerCPaceFrame(
    relay: SupportRelayClient,
    frame: Uint8Array<ArrayBuffer>,
  ): Promise<void> {
    // Synchronously claim single response transition and consume attempt budget BEFORE
    // checking HandshakeAbort or any await (Spec Sections 2.2, 3.5).
    const gen = this.lifecycleGeneration;
    if (this.consoleAttempts >= MAX_CONSOLE_HANDSHAKE_ATTEMPTS) {
      this.teardown('attempts_exhausted', 'Console handshake attempt budget exhausted');
      return;
    }
    this.consoleAttempts += 1;

    const abortCode = decodeHandshakeAbort(frame);
    if (abortCode !== null) {
      this.handleHandshakeAbort(abortCode);
      return;
    }

    const secretDigits = this.pendingSecretDigits;
    this.pendingSecretDigits = null;
    if (!secretDigits || !this.cNonce || !this.clientInitBytes) {
      this.teardown('internal_state_error', 'Missing ClientInit state');
      return;
    }
    // Move to AWAITING_SERVER_FINISH synchronously so a second ServerCPace is rejected immediately.
    this.transition('AWAITING_SERVER_FINISH');

    let parsedMsg;
    try {
      parsedMsg = decodeServerCPace(frame);
    } catch (err) {
      this.sendHandshakeAbortBestEffort(relay, HandshakeAbortCode.CredentialOrLeaseInvalid);
      this.abortAttemptForRetry(
        err instanceof Error ? err.message : 'Malformed ServerCPace frame',
      );
      return;
    }

    try {
      const adA = parseInitiatorAd(parsedMsg.adA);
      const [repCredHash, leaseHash] = await Promise.all([
        sha256(this.repCredentialEnvelope),
        sha256(this.activeLeaseEnvelope),
      ]);
      if (
        gen !== this.lifecycleGeneration ||
        this.state !== 'AWAITING_SERVER_FINISH' ||
        this.restRelay !== relay
      ) {
        return;
      }

      // ADa must describe this claim.
      if (adA.protocolVersion !== ASSIST_PROTOCOL_VERSION) {
        throw new Error('ADa protocol_version mismatch');
      }
      if (adA.sessionId !== this.handoff.sessionId) {
        throw new Error('ADa session_id mismatch');
      }
      if (adA.brandId !== this.handoff.brandId) {
        throw new Error('ADa brand_id mismatch');
      }
      if (!constantTimeEqual(adA.deviceKeyFp, this.deviceKeyFpBytes)) {
        throw new Error('ADa device_key_fp mismatch');
      }
      this.serviceVersion = adA.serviceVersion;
      if (!constantTimeEqual(adA.consoleKeyFp, this.consoleKeyFpBytes)) {
        throw new Error('ADa console_key_fp mismatch');
      }
      if (adA.webCommit !== this.handoff.webCommit) {
        throw new Error('ADa web_commit mismatch');
      }
      if (!constantTimeEqual(adA.repCredHash, repCredHash)) {
        throw new Error('ADa rep_cred_hash mismatch');
      }
      if (!constantTimeEqual(adA.leaseHash, leaseHash)) {
        throw new Error('ADa lease_hash mismatch');
      }

      const parsedDevKey = await importCanonicalP256SpkiDer(adA.deviceKeySpkiDer);
      if (
        gen !== this.lifecycleGeneration ||
        this.state !== 'AWAITING_SERVER_FINISH' ||
        this.restRelay !== relay
      ) {
        return;
      }
      if (!constantTimeEqual(parsedDevKey.fpBytes, this.deviceKeyFpBytes)) {
        throw new Error('SHA-256(ADa.device_key_spki_der) != device_key_fp');
      }

      const sid = new Uint8Array(new ArrayBuffer(32));
      sid.set(this.cNonce, 0);
      sid.set(parsedMsg.sNonce, 16);

      const ci = buildChannelId({
        brandId: this.handoff.brandId,
        locator4: this.handoff.locator4,
        deviceKeyFp: this.deviceKeyFpBytes,
        consoleKeyFp: this.consoleKeyFpBytes,
      });

      const tInitHash = await computeInitTranscriptHash({
        ci,
        sid,
        ya: parsedMsg.ya,
        adA: parsedMsg.adA,
        clientInitBytes: this.clientInitBytes,
      });
      if (
        gen !== this.lifecycleGeneration ||
        this.state !== 'AWAITING_SERVER_FINISH' ||
        this.restRelay !== relay
      ) {
        return;
      }

      // Spec Section 3.5: verify server_init_sig BEFORE running CPace or releasing KC_B.
      const serverInitSigMsg = buildServerCPaceSigMessage(tInitHash);
      const sigOk = await verifyP256IeeeP1363(
        parsedDevKey.publicKey,
        serverInitSigMsg,
        parsedMsg.serverInitSig,
      );
      if (
        gen !== this.lifecycleGeneration ||
        this.state !== 'AWAITING_SERVER_FINISH' ||
        this.restRelay !== relay
      ) {
        return;
      }
      if (!sigOk) {
        this.sendHandshakeAbortBestEffort(relay, HandshakeAbortCode.CredentialOrLeaseInvalid);
        this.abortAttemptForRetry('Invalid server_init_sig on ServerCPace');
        return;
      }

      this.deviceVerifyKey = parsedDevKey.publicKey;
      this.wipeBufferRef('sNonce');
      this.sNonce = copyBytes(parsedMsg.sNonce);

      const adB = buildResponderAd({
        sessionId: this.handoff.sessionId,
        brandId: this.handoff.brandId,
        deviceKeyFp: this.deviceKeyFpBytes,
        consoleKeyFp: this.consoleKeyFpBytes,
        webCommit: this.handoff.webCommit,
        repCredHash,
        leaseHash,
      });

      let cpace: CPaceSession;
      try {
        cpace = this.deps.cpaceFactory
          ? await this.deps.cpaceFactory(secretDigits, sid)
          : await this.handoff.startCPaceHandshake(secretDigits, sid);
      } catch (err) {
        if (
          gen !== this.lifecycleGeneration ||
          this.state !== 'AWAITING_SERVER_FINISH' ||
          this.restRelay !== relay
        ) {
          return;
        }
        this.sendHandshakeAbortBestEffort(relay, HandshakeAbortCode.InvalidPeerShareOrCryptoAbort);
        this.abortAttemptForRetry(err instanceof Error ? err.message : 'CPace start failed');
        return;
      }
      if (
        gen !== this.lifecycleGeneration ||
        this.state !== 'AWAITING_SERVER_FINISH' ||
        this.restRelay !== relay
      ) {
        cpace.dispose();
        return;
      }
      this.activeCPace = cpace;

      let iskKey: CryptoKey;
      try {
        iskKey = await cpace.finish(parsedMsg.ya, parsedMsg.adA);
      } catch (err) {
        if (this.activeCPace === cpace) {
          this.activeCPace = null;
        }
        if (
          gen !== this.lifecycleGeneration ||
          this.state !== 'AWAITING_SERVER_FINISH' ||
          this.restRelay !== relay
        ) {
          return;
        }
        this.sendHandshakeAbortBestEffort(relay, HandshakeAbortCode.InvalidPeerShareOrCryptoAbort);
        this.abortAttemptForRetry(
          err instanceof Error ? err.message : 'CPace finish failed (invalid peer share)',
        );
        return;
      }
      if (this.activeCPace === cpace) {
        this.activeCPace = null;
      }
      if (
        gen !== this.lifecycleGeneration ||
        this.state !== 'AWAITING_SERVER_FINISH' ||
        this.restRelay !== relay
      ) {
        return;
      }

      const tHash = await computeTranscriptHash({
        ci,
        sid,
        ya: parsedMsg.ya,
        adA: parsedMsg.adA,
        yb: cpace.publicShare,
        adB,
      });
      if (
        gen !== this.lifecycleGeneration ||
        this.state !== 'AWAITING_SERVER_FINISH' ||
        this.restRelay !== relay
      ) {
        wipeBytes(tHash);
        return;
      }
      this.wipeBufferRef('tHash');
      this.tHash = tHash;

      const derived = await deriveInitialSessionKeys(iskKey, tHash);
      if (
        gen !== this.lifecycleGeneration ||
        this.state !== 'AWAITING_SERVER_FINISH' ||
        this.restRelay !== relay
      ) {
        return;
      }

      const kcB = await computeKeyConfirmationB(derived.kcKeyB, tHash);
      if (
        gen !== this.lifecycleGeneration ||
        this.state !== 'AWAITING_SERVER_FINISH' ||
        this.restRelay !== relay
      ) {
        wipeBytes(kcB);
        return;
      }
      // Drop kc_key_b immediately after computing KC_B (Spec Section 3.7).
      this.pendingKcA = derived.kcKeyA;
      this.pendingEpochKeys = toActiveEpochSecrets(derived);

      const consoleSigMsg = buildConsoleSigMessage(tHash, kcB);
      const consoleSig = await this.handoff.signWithConsoleKey(consoleSigMsg);
      if (
        gen !== this.lifecycleGeneration ||
        this.state !== 'AWAITING_SERVER_FINISH' ||
        this.restRelay !== relay
      ) {
        return;
      }

      const clientCPaceFrame = encodeClientCPace({
        yb: cpace.publicShare,
        adB,
        kcB,
        consoleSig,
      });
      relay.sendBinary(clientCPaceFrame);
    } catch (err) {
      if (gen !== this.lifecycleGeneration || this.state === 'ENDED') return;
      this.sendHandshakeAbortBestEffort(relay, HandshakeAbortCode.CredentialOrLeaseInvalid);
      this.abortAttemptForRetry(
        err instanceof Error ? err.message : 'ServerCPace verification failed',
      );
    }
  }

  private async handleServerFinishFrame(
    relay: SupportRelayClient,
    frame: Uint8Array<ArrayBuffer>,
  ): Promise<void> {
    const abortCode = decodeHandshakeAbort(frame);
    if (abortCode !== null) {
      this.handleHandshakeAbort(abortCode);
      return;
    }

    if (!this.pendingKcA || !this.pendingEpochKeys || !this.deviceVerifyKey || !this.tHash) {
      // Never send plaintext HandshakeAbort after ServerFinish (Spec Section 3.5 / 9).
      this.teardown('server_finish_state_error', 'Missing pending handshake state');
      return;
    }

    let msg;
    try {
      msg = decodeServerFinish(frame);
    } catch (err) {
      // Close silently without sending plaintext HandshakeAbort.
      this.teardown(
        'invalid_server_finish',
        err instanceof Error ? err.message : 'Malformed ServerFinish',
      );
      return;
    }

    const gen = this.lifecycleGeneration;
    const kcKeyA = this.pendingKcA;
    const epochKeys = this.pendingEpochKeys;
    const devKey = this.deviceVerifyKey;
    const tHash = this.tHash;
    this.pendingKcA = null;
    this.pendingEpochKeys = null;

    const kcOk = await verifyKeyConfirmationA(kcKeyA, tHash, msg.kcA);
    if (
      gen !== this.lifecycleGeneration ||
      this.state !== 'AWAITING_SERVER_FINISH' ||
      this.restRelay !== relay
    ) {
      return;
    }
    if (!kcOk) {
      // Close silently: NEVER send plaintext HandshakeAbort after ServerFinish.
      this.teardown('kc_a_failed', 'ServerFinish KC_A verification failed');
      return;
    }

    const devSigMsg = buildDeviceSigMessage(tHash);
    const devSigOk = await verifyP256IeeeP1363(devKey, devSigMsg, msg.devSig);
    if (
      gen !== this.lifecycleGeneration ||
      this.state !== 'AWAITING_SERVER_FINISH' ||
      this.restRelay !== relay
    ) {
      return;
    }
    if (!devSigOk) {
      this.teardown('dev_sig_failed', 'ServerFinish dev_sig verification failed');
      return;
    }

    // Install epoch 0 AEAD channels and switch rid_rest strictly to AEAD mode.
    this.epoch = 0;
    this.epochKeys = epochKeys;
    this.restAead = new AssistAeadChannel({
      sendKey: epochKeys.restC2h,
      recvKey: epochKeys.restH2c,
      sessionId: this.handoff.sessionId,
      leg: AssistLeg.REST,
      sendDir: AssistDir.CLIENT_TO_HOST,
      recvDir: AssistDir.HOST_TO_CLIENT,
      epoch: 0,
    });
    this.liveAead = new AssistAeadChannel({
      sendKey: epochKeys.liveC2h,
      recvKey: epochKeys.liveH2c,
      sessionId: this.handoff.sessionId,
      leg: AssistLeg.LIVE,
      sendDir: AssistDir.CLIENT_TO_HOST,
      recvDir: AssistDir.HOST_TO_CLIENT,
      epoch: 0,
    });

    this.transition('AWAITING_IDENTITY_APPROVAL');

    try {
      await this.sendSealedRestFrame(serializeClientReady(0), false);
    } catch (err) {
      if (this.isEnded()) return;
      this.teardown(
        'client_ready_send_failed',
        err instanceof Error ? err.message : 'Failed to send ClientFinishAck',
      );
    }
  }

  private handleHandshakeAbort(code: number): void {
    this.pendingEpochKeys = null;
    this.pendingKcA = null;
    this.activeCPace?.dispose();
    this.activeCPace = null;

    if (
      code === HandshakeAbortCode.OfferExpiredOrBurned ||
      code === HandshakeAbortCode.ProtocolVersionUnsupported ||
      code === HandshakeAbortCode.ResumptionRejected
    ) {
      this.teardown(
        `handshake_abort_0x${code.toString(16)}`,
        `Handshake aborted by host (0x${code.toString(16)})`,
      );
      return;
    }
    this.abortAttemptForRetry(`Handshake aborted by host (0x${code.toString(16)})`);
  }

  private abortAttemptForRetry(message: string): void {
    this.lifecycleGeneration += 1;
    this.pendingEpochKeys = null;
    this.pendingKcA = null;
    this.activeCPace?.dispose();
    this.activeCPace = null;
    this.pendingSecretDigits = null;
    this.deviceVerifyKey = null;
    this.wipeBufferRef('cNonce');
    this.wipeBufferRef('sNonce');
    this.wipeBufferRef('clientInitBytes');
    this.wipeBufferRef('tHash');

    if (this.restRelay) {
      this.restRelay.close(WS_CLOSE_NORMAL, 'attempt_aborted');
      this.restRelay = null;
    }
    this.lastError = message;

    if (this.consoleAttempts >= MAX_CONSOLE_HANDSHAKE_ATTEMPTS) {
      this.teardown('attempts_exhausted', message);
      return;
    }
    this.transition('AWAITING_RETRY');
  }

  private sendHandshakeAbortBestEffort(
    relay: SupportRelayClient,
    code: (typeof HandshakeAbortCode)[keyof typeof HandshakeAbortCode],
  ): void {
    // Only valid in handshake/resumption phase prior to AEAD switch.
    if (
      this.state === 'AWAITING_SERVER_CPACE' ||
      this.state === 'AWAITING_SERVER_FINISH' ||
      this.state === 'RESUMING_AWAITING_R2'
    ) {
      try {
        relay.sendBinary(encodeHandshakeAbort(code));
      } catch {
        // Best-effort abort.
      }
    }
  }

  // --- Sealed AEAD Framing (rid_rest & rid_live) ---

  private sendSealedRestFrame(
    plaintext: Uint8Array,
    isRekeyControl: boolean,
  ): Promise<void> {
    const run = async (): Promise<void> => {
      const aead = this.restAead;
      const relay = this.restRelay;
      if (!aead || !relay || !relay.isGreeted) {
        throw new Error('rid_rest AEAD channel is not open');
      }
      if (plaintext.byteLength > MAX_FRAME_PLAINTEXT_BYTES) {
        this.failClosedOnAeadSendError(
          aead,
          relay,
          'rest',
          `Plaintext length ${plaintext.byteLength} exceeds max ${MAX_FRAME_PLAINTEXT_BYTES}`,
        );
        throw new AssistCryptoError(
          'AEAD_FRAME_INVALID',
          `Plaintext length ${plaintext.byteLength} exceeds max ${MAX_FRAME_PLAINTEXT_BYTES}`,
        );
      }
      if (!aead.canSeal(plaintext.byteLength, isRekeyControl)) {
        if (!isRekeyControl && this.state === 'ACTIVE_CONNECTED') {
          await this.sendRekeyRequiredAndFreezeInline(aead, relay);
        } else {
          this.failClosedOnAeadSendError(aead, relay, 'rest', 'rid_rest AEAD key limit reached');
        }
        throw new AssistCryptoError('AEAD_LIMIT_EXCEEDED', 'rid_rest AEAD key limit reached');
      }
      try {
        const frame = await aead.seal(plaintext, { isRekeyControl });
        if (this.restAead !== aead || this.restRelay !== relay) {
          throw new Error('rid_rest channel changed during seal');
        }
        relay.sendBinary(frame);
      } catch (err) {
        this.failClosedOnAeadSendError(
          aead,
          relay,
          'rest',
          err instanceof Error ? err.message : 'rid_rest AEAD send error',
        );
        throw err;
      }
    };
    const next = this.restSendQueue.then(run, run);
    this.restSendQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  /** Live leg send; cb traffic uses the REST leg, this stays for the live leg AEAD contract. */
  sendSealedLiveFrame(plaintext: Uint8Array): Promise<void> {
    const run = async (): Promise<void> => {
      if (this.state !== 'ACTIVE_CONNECTED' || this.ending) {
        throw new Error('Session is not active');
      }
      const aead = this.liveAead;
      const relay = this.liveRelay;
      if (!aead || !relay || !relay.isGreeted) {
        throw new Error('rid_live AEAD channel is not open');
      }
      if (plaintext.byteLength > MAX_FRAME_PLAINTEXT_BYTES) {
        this.failClosedOnAeadSendError(
          aead,
          relay,
          'live',
          `Plaintext length ${plaintext.byteLength} exceeds max ${MAX_FRAME_PLAINTEXT_BYTES}`,
        );
        throw new AssistCryptoError(
          'AEAD_FRAME_INVALID',
          `Plaintext length ${plaintext.byteLength} exceeds max ${MAX_FRAME_PLAINTEXT_BYTES}`,
        );
      }
      if (!aead.canSeal(plaintext.byteLength, false)) {
        await this.triggerKeyLimitRekeyFromLive();
        throw new AssistCryptoError('AEAD_LIMIT_EXCEEDED', 'rid_live AEAD key limit reached');
      }
      try {
        const frame = await aead.seal(plaintext);
        if (this.liveAead !== aead || this.liveRelay !== relay || this.ending) {
          throw new Error('rid_live channel changed during seal');
        }
        relay.sendBinary(frame);
      } catch (err) {
        this.failClosedOnAeadSendError(
          aead,
          relay,
          'live',
          err instanceof Error ? err.message : 'rid_live AEAD send error',
        );
        throw err;
      }
    };
    const next = this.liveSendQueue.then(run, run);
    this.liveSendQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private failClosedOnAeadSendError(
    aead: AssistAeadChannel,
    relay: SupportRelayClient,
    leg: 'rest' | 'live',
    message: string,
  ): void {
    const stillCurrent =
      leg === 'rest'
        ? this.restAead === aead && this.restRelay === relay
        : this.liveAead === aead && this.liveRelay === relay;
    if (!stillCurrent || this.state === 'ENDED' || this.ending) {
      return;
    }
    if (this.state === 'ACTIVE_CONNECTED') {
      this.freezeForResumption(leg === 'rest' ? 'aead_send_error' : 'live_aead_send_error');
    } else {
      this.teardown('aead_send_error', message);
    }
  }

  private async sendRekeyRequiredAndFreezeInline(
    aead: AssistAeadChannel,
    relay: SupportRelayClient,
  ): Promise<void> {
    if (this.state !== 'ACTIVE_CONNECTED' || this.restAead !== aead || this.restRelay !== relay) {
      return;
    }
    if (this.epoch >= MAX_RECONNECTS) {
      this.teardown('max_reconnects_exhausted', 'AEAD key limit reached at max reconnects');
      return;
    }
    const rekeyPayload = serializeRekeyRequired('key_limit');
    if (aead.canSeal(rekeyPayload.byteLength, true) && relay.isGreeted) {
      try {
        const frame = await aead.seal(rekeyPayload, { isRekeyControl: true });
        if (this.state === 'ACTIVE_CONNECTED' && this.restAead === aead && this.restRelay === relay) {
          relay.sendBinary(frame);
        }
      } catch {
        // Zero-headroom or send-error fallback: close socket without sending and freeze immediately.
      }
    }
    if (this.state === 'ACTIVE_CONNECTED' && this.restAead === aead) {
      this.freezeForResumption('key_limit');
    }
  }

  private triggerKeyLimitRekeyFromLive(): Promise<void> {
    const run = async (): Promise<void> => {
      if (this.state !== 'ACTIVE_CONNECTED') return;
      if (this.epoch >= MAX_RECONNECTS) {
        this.teardown('max_reconnects_exhausted', 'AEAD key limit reached at max reconnects');
        return;
      }
      const restAead = this.restAead;
      const restRelay = this.restRelay;
      if (restAead && restRelay?.isGreeted) {
        await this.sendRekeyRequiredAndFreezeInline(restAead, restRelay);
      } else {
        this.freezeForResumption('key_limit');
      }
    };
    const next = this.restSendQueue.then(run, run);
    this.restSendQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private async handleSealedRestFrame(
    relay: SupportRelayClient,
    frame: Uint8Array<ArrayBuffer>,
  ): Promise<void> {
    const aead = this.restAead;
    const gen = this.lifecycleGeneration;
    const epoch = this.epoch;
    if (!aead || this.restRelay !== relay || this.ending) return;

    let plaintext: Uint8Array<ArrayBuffer>;
    try {
      const openStartMonoSec = this.nowMonoSec();
      plaintext = await aead.open(frame);
      this.lastOpenMs = this.sinceMs(openStartMonoSec);
    } catch (err) {
      if (
        this.restAead !== aead ||
        this.restRelay !== relay ||
        gen !== this.lifecycleGeneration ||
        this.epoch !== epoch ||
        this.state === 'ENDED' ||
        this.ending
      ) {
        return;
      }
      const msg = err instanceof Error ? err.message : 'AEAD open failed on rid_rest';
      if (this.state === 'AWAITING_IDENTITY_APPROVAL' || this.state === 'RESUMING_AWAITING_ACK') {
        this.teardown('aead_error', msg);
      } else if (this.state === 'ACTIVE_CONNECTED') {
        this.freezeForResumption('aead_error', { generation: gen, epoch });
      }
      return;
    }

    if (
      this.restAead !== aead ||
      this.restRelay !== relay ||
      gen !== this.lifecycleGeneration ||
      this.epoch !== epoch ||
      this.state === 'ENDED' ||
      this.ending
    ) {
      return;
    }

    let obj: Record<string, unknown>;
    try {
      obj = parseStrictJsonObject(plaintext);
    } catch {
      if (this.state === 'AWAITING_IDENTITY_APPROVAL' || this.state === 'RESUMING_AWAITING_ACK') {
        this.teardown('malformed_sealed_json', 'Malformed JSON inside sealed rid_rest frame');
      } else {
        this.freezeForResumption('malformed_sealed_json');
      }
      return;
    }

    const msgType = typeof obj.t === 'string' ? obj.t : null;

    if (this.state === 'AWAITING_IDENTITY_APPROVAL') {
      if (msgType === 'identity_decision') {
        if (obj.allowed === true) {
          this.enterActiveConnected(true);
        } else {
          this.teardown('identity_declined', 'Customer declined the support request');
        }
        return;
      }
      if (msgType === 'session_end') {
        const reason = typeof obj.reason === 'string' ? obj.reason : 'host_ended';
        this.teardown(reason, `Host ended session: ${reason}`);
        return;
      }
      // No other messages are permitted before identity_decision.
      this.teardown('unexpected_pre_approval_frame', 'Unexpected frame before identity_decision');
      return;
    }

    if (this.state === 'RESUMING_AWAITING_ACK') {
      if (msgType === 'resume_ack') {
        await this.handleResumeAck(relay, obj);
        return;
      }
      if (msgType === 'session_end') {
        const reason = typeof obj.reason === 'string' ? obj.reason : 'host_ended';
        this.teardown(reason, `Host ended session during resume: ${reason}`);
        return;
      }
      this.teardown('unexpected_resume_frame', 'Expected resume_ack on rid_rest');
      return;
    }

    // ACTIVE_CONNECTED message dispatch.
    if (msgType !== null) {
      await this.handleActiveControlMessage(msgType, obj);
      return;
    }

    this.freezeForResumption('unrecognized_rest_frame');
  }

  private async handleActiveControlMessage(
    msgType: string,
    obj: Record<string, unknown>,
  ): Promise<void> {
    switch (msgType) {
      case 'liveness_challenge': {
        const epoch = requireSafeInt(obj.epoch, 'liveness_challenge.epoch');
        const challengeId = requireNonEmptyString(
          obj.challenge_id,
          'liveness_challenge.challenge_id',
          128,
        );
        const nonce = requireNonEmptyString(obj.nonce, 'liveness_challenge.nonce', 64);
        if (epoch !== this.epoch) {
          this.freezeForResumption('liveness_epoch_mismatch');
          return;
        }
        const arrivedMonoSec = this.frameArrivedMonoSec;
        const openMs = this.lastOpenMs;
        this.lastLivenessMonoSec = this.nowMonoSec();
        this.resetLivenessWatchdog();
        let answered = false;
        try {
          await this.sendSealedRestFrame(
            serializeLivenessResponse(epoch, challengeId, nonce),
            false,
          );
          answered = true;
        } catch {
          if (this.state === 'ACTIVE_CONNECTED') {
            this.freezeForResumption('liveness_response_send_failed');
          }
        }
        if (answered) this.recordProbe(arrivedMonoSec, openMs);
        return;
      }

      case 'extension_approved': {
        const newMaxExp = requireSafeInt(
          obj.new_max_session_exp,
          'extension_approved.new_max_session_exp',
        );
        const increment = newMaxExp - this.maxSessionExp;
        const totalFromStart = newMaxExp - this.initialLeaseIat;
        if (
          !this.extended &&
          increment > 0 &&
          increment <= MAX_EXTENSION_INCREMENT_SEC &&
          totalFromStart <= HARD_SESSION_CAP_SEC
        ) {
          // Trigger an immediate serialized K_con-signed lease renewal (Spec Section 5.2).
          void this.triggerLeaseRenewal();
        }
        return;
      }

      case 'rekey_required': {
        this.freezeForResumption('peer_rekey_required');
        return;
      }

      case 'session_end': {
        const reason = typeof obj.reason === 'string' ? obj.reason : 'host_ended';
        this.teardown(reason, `Host ended session: ${reason}`);
        return;
      }

      case 'cb': {
        const bytes = decodeCbBase64(obj.d);
        if (!bytes) {
          this.freezeForResumption('invalid_cb_frame');
          return;
        }
        for (const listener of this.liveListeners) {
          try {
            listener(bytes);
          } catch {
            // Ignore listener errors.
          }
        }
        return;
      }

      default:
        this.freezeForResumption(`unknown_control_${msgType}`);
    }
  }

  /** cb frames travel as {"t":"cb","d":base64} on the sealed REST leg; the service forwards the bytes unchanged. */
  private sendCbFrame(bytes: Uint8Array): Promise<void> {
    if (this.state !== 'ACTIVE_CONNECTED' || this.ending) {
      return Promise.reject(new Error('Session is not active'));
    }
    if (bytes.byteLength > CB_MAX_FRAME_BYTES) {
      return Promise.reject(new Error('cb frame exceeds the frame cap'));
    }
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return this.sendSealedRestFrame(utf8(JSON.stringify({ t: 'cb', d: btoa(binary) })), false);
  }

  private enterActiveConnected(isInitial: boolean): void {
    this.reconnectDeadlineMonoSec = null;
    this.preDiscardRetries = 0;
    this.prePeerUpReconnectAttempts = 0;
    this.hasDiscardedPriorState = false;
    this.clearStageTimer();
    this.lastLivenessMonoSec = this.nowMonoSec();
    this.transition('ACTIVE_CONNECTED');
    this.resetLivenessWatchdog();
    this.openLiveRelay();

    if (isInitial) {
      this.activeStartedMonoSec = this.nowMonoSec();
      this.startLeaseRenewalLoop();
      this.deps.onActive?.(this.transport);
    } else {
      for (const listener of this.resumeListeners) {
        try {
          listener();
        } catch {
          // A faulty subscriber must not stall the session.
        }
      }
    }
  }

  // --- Live-Data Leg (rid_live) ---

  private openLiveRelay(): void {
    if (this.liveRelay) {
      this.liveRelay.close(WS_CLOSE_NORMAL, 'reattaching');
      this.liveRelay = null;
    }
    this.livePeerUpHandled = false;

    const leg = this.legTiming('live_relay');
    const relay = new SupportRelayClient({
      ...leg.options,
      relayUrl: this.handoff.relayUrl,
      sessionId: this.handoff.sessionId,
      rid: this.handoff.ridLive,
      consoleKeySpkiDer: this.consoleKeySpkiDer,
      getLeaseEnvelope: () => this.activeLeaseEnvelope,
      signWithConsoleKey: (msg) => this.handoff.signWithConsoleKey(msg),
      webSocketFactory: this.deps.webSocketFactory,
      onPeerUp: () => {
        if (this.liveRelay !== relay) return;
        if (this.livePeerUpHandled) return;
        this.livePeerUpHandled = true;
      },
      onPeerDown: () => {
        if (this.liveRelay !== relay) return;
        this.trail.record('live_disconnected', 'peer_down');
        if (this.state === 'ACTIVE_CONNECTED') {
          this.freezeForResumption('live_peer_down');
        }
      },
      onBinaryFrame: (frame) => {
        if (this.liveRelay !== relay) return;
        const gen = this.lifecycleGeneration;
        const epoch = this.epoch;
        this.liveRecvQueue = this.liveRecvQueue
          .then(() => this.handleLiveBinaryFrame(relay, frame))
          .catch(() => {
            if (
              this.liveRelay === relay &&
              gen === this.lifecycleGeneration &&
              this.epoch === epoch &&
              this.state === 'ACTIVE_CONNECTED' &&
              !this.ending
            ) {
              this.freezeForResumption('live_aead_error', { generation: gen, epoch });
            }
          });
      },
      onClose: (code, reason) => {
        if (this.liveRelay !== relay) return;
        leg.flush();
        this.trail.record('live_disconnected', `ws_close_${code}:${reason}`);
        if (code === WS_CLOSE_LEASE_EXPIRED_OR_REVOKED) {
          this.teardown(relayForbiddenEndReason(reason), `Live relay closed with 4403 (${reason})`);
          return;
        }
        if (this.state === 'ACTIVE_CONNECTED') {
          this.freezeForResumption(`live_close_${code}:${reason}`);
        }
      },
    });

    this.liveRelay = relay;
    relay.connect();
  }

  private async handleLiveBinaryFrame(
    relay: SupportRelayClient,
    frame: Uint8Array<ArrayBuffer>,
  ): Promise<void> {
    const aead = this.liveAead;
    const gen = this.lifecycleGeneration;
    const epoch = this.epoch;
    if (
      this.state !== 'ACTIVE_CONNECTED' ||
      this.ending ||
      this.liveRelay !== relay ||
      !aead
    ) {
      return;
    }
    let plaintext: Uint8Array<ArrayBuffer>;
    try {
      plaintext = await aead.open(frame);
    } catch {
      if (
        this.liveAead !== aead ||
        this.liveRelay !== relay ||
        gen !== this.lifecycleGeneration ||
        this.epoch !== epoch ||
        this.state !== 'ACTIVE_CONNECTED' ||
        this.ending
      ) {
        return;
      }
      this.freezeForResumption('live_aead_error', { generation: gen, epoch });
      return;
    }
    if (
      this.state !== 'ACTIVE_CONNECTED' ||
      this.ending ||
      this.liveAead !== aead ||
      this.liveRelay !== relay ||
      gen !== this.lifecycleGeneration ||
      this.epoch !== epoch
    ) {
      return;
    }
    for (const listener of this.liveListeners) {
      try {
        listener(plaintext);
      } catch {
        // Ignore listener errors.
      }
    }
  }

  // --- Disconnect & Resumption (Spec Sections 4.1-4.3) ---

  private handleRestDisconnect(reason: string): void {
    this.trail.record('rest_disconnected', reason);
    if (this.state === 'ENDED') return;

    // Any disconnect before ACTIVE_CONNECTED (including AWAITING_IDENTITY_APPROVAL)
    // terminates immediately (no resumption before ACTIVE_CONNECTED, Spec Section 4).
    if (
      this.state === 'CONNECTING_INITIAL' ||
      this.state === 'AWAITING_SERVER_CPACE' ||
      this.state === 'AWAITING_SERVER_FINISH' ||
      this.state === 'AWAITING_IDENTITY_APPROVAL'
    ) {
      this.teardown(reason, `Disconnected before session activation (${reason})`);
      return;
    }

    if (this.state === 'ACTIVE_CONNECTED') {
      this.freezeForResumption(reason);
      return;
    }

    // Post-discard loss (lost R3 or lost resume_ack): MUST trigger immediate terminal teardown.
    if (this.state === 'RESUMING_AWAITING_ACK' || this.hasDiscardedPriorState) {
      this.teardown('resumption_post_discard_loss', `Lost connection after epoch commit (${reason})`);
      return;
    }

    if (this.state === 'FROZEN_FOR_RESUMPTION') {
      this.handlePrePeerUpReconnect(reason);
      return;
    }

    // Pre-discard loss during RESUMING_AWAITING_R2:
    // retry R1 with fresh (c_nonce, E_c) if preDiscardRetries < 3 within combined deadline.
    if (this.state === 'RESUMING_AWAITING_R2') {
      this.handlePreDiscardResumptionRetry(reason);
    }
  }

  private handleRestFatalError(err: Error): void {
    if (this.state === 'ACTIVE_CONNECTED') {
      this.freezeForResumption(err.message);
    } else if (this.state !== 'ENDED') {
      this.teardown('rest_fatal_error', err.message);
    }
  }

  private freezeForResumption(
    reason: string,
    guard?: { generation?: number; epoch?: number },
  ): void {
    if (this.state !== 'ACTIVE_CONNECTED' || this.ending) return;
    if (guard?.generation !== undefined && guard.generation !== this.lifecycleGeneration) return;
    if (guard?.epoch !== undefined && guard.epoch !== this.epoch) return;
    console.warn(`[assist] session frozen for resumption: ${reason}`);
    this.trail.record('frozen_for_resumption', this.withProbeAge(reason));

    if (this.epoch >= MAX_RECONNECTS) {
      this.teardown('max_reconnects_exhausted', `Maximum reconnects (${MAX_RECONNECTS}) exhausted`);
      return;
    }
    if (!this.epochKeys || !this.tHash) {
      this.teardown('missing_resumption_state', 'Cannot resume without epoch keys');
      return;
    }

    for (const listener of this.suspendListeners) {
      try {
        listener();
      } catch {
        // A faulty subscriber must not stall the session.
      }
    }

    // Freeze BOTH legs immediately, cancel in-flight ops, stop liveness watchdog.
    if (this.livenessTimer) {
      clearTimeout(this.livenessTimer);
      this.livenessTimer = null;
    }
    this.clearStageTimer();

    this.restAead?.freeze();
    this.restAead = null;
    this.liveAead?.freeze();
    this.liveAead = null;

    if (this.restRelay) {
      this.restRelay.close(WS_CLOSE_NORMAL, reason);
      this.restRelay = null;
    }
    if (this.liveRelay) {
      this.liveRelay.close(WS_CLOSE_NORMAL, reason);
      this.liveRelay = null;
    }


    // Single immutable absolute 60-second reconnect deadline measured from first loss.
    if (this.reconnectDeadlineMonoSec === null) {
      this.reconnectDeadlineMonoSec = this.nowMonoSec() + RECONNECT_WINDOW_SEC;
    }
    this.preDiscardRetries = 0;
    this.prePeerUpReconnectAttempts = 0;
    this.hasDiscardedPriorState = false;
    this.lifecycleGeneration += 1;
    this.lastError = reason;

    if (this.nowMonoSec() >= this.getCombinedResumptionDeadlineMonoSec()) {
      this.teardown('reconnect_deadline_expired', 'Reconnect deadline elapsed');
      return;
    }

    this.transition('FROZEN_FOR_RESUMPTION');
    this.openRestRelayForResumption();
  }

  private handlePrePeerUpReconnect(reason: string): void {
    this.clearStageTimer();
    this.resumptionGeneration += 1;

    if (this.restRelay) {
      this.restRelay.close(WS_CLOSE_NORMAL, reason);
      this.restRelay = null;
    }

    this.prePeerUpReconnectAttempts += 1;
    const remainingSec = this.getCombinedResumptionDeadlineMonoSec() - this.nowMonoSec();
    if (
      this.prePeerUpReconnectAttempts > MAX_PRE_PEER_UP_RECONNECT_ATTEMPTS ||
      remainingSec <= 0
    ) {
      this.teardown(
        'resumption_reconnect_exhausted',
        `Pre-peer-up reconnect failed (${reason})`,
      );
      return;
    }

    const backoffMs = Math.min(
      RECONNECT_BACKOFF_MAX_MS,
      RECONNECT_BACKOFF_BASE_MS * 2 ** (this.prePeerUpReconnectAttempts - 1),
    );
    if (backoffMs / 1000 >= remainingSec) {
      this.teardown('reconnect_deadline_expired', 'Reconnect deadline elapsed before backoff retry');
      return;
    }

    const gen = this.resumptionGeneration;
    this.reconnectBackoffTimer = setTimeout(() => {
      this.reconnectBackoffTimer = null;
      if (gen !== this.resumptionGeneration || this.state !== 'FROZEN_FOR_RESUMPTION') return;
      this.openRestRelayForResumption();
    }, backoffMs);
  }

  private handlePreDiscardResumptionRetry(reason: string): void {
    this.clearStageTimer();
    this.resumptionGeneration += 1;
    this.pendingEphemeral?.dispose();
    this.pendingEphemeral = null;
    this.wipeBufferRef('resumeCNonce');
    this.wipeBufferRef('resumeLeaseEnvelope');

    if (this.restRelay) {
      this.restRelay.close(WS_CLOSE_NORMAL, reason);
      this.restRelay = null;
    }

    if (
      this.preDiscardRetries >= MAX_PRE_DISCARD_R1_RETRIES ||
      this.nowMonoSec() >= this.getCombinedResumptionDeadlineMonoSec()
    ) {
      this.teardown('resumption_retries_exhausted', `Resumption failed (${reason})`);
      return;
    }

    this.transition('FROZEN_FOR_RESUMPTION');
    this.openRestRelayForResumption();
  }

  private openRestRelayForResumption(): void {
    if (this.state !== 'FROZEN_FOR_RESUMPTION') return;
    if (this.nowMonoSec() >= this.getCombinedResumptionDeadlineMonoSec()) {
      this.teardown('reconnect_deadline_expired', 'Reconnect deadline elapsed');
      return;
    }

    const gen = ++this.resumptionGeneration;
    this.restPeerUpHandled = false;

    const remainingCombinedSec = this.getCombinedResumptionDeadlineMonoSec() - this.nowMonoSec();
    this.clearStageTimer();
    this.stageTimer = this.armTimer('peer_up_wait', Math.ceil(Math.max(0, remainingCombinedSec) * 1000), () => {
      this.stageTimer = null;
      if (gen !== this.resumptionGeneration || this.state === 'ENDED') return;
      if (this.nowMonoSec() >= this.getCombinedResumptionDeadlineMonoSec()) {
        this.teardown('reconnect_deadline_expired', 'Reconnect deadline elapsed waiting for peer-up');
      } else {
        this.handlePreDiscardResumptionRetry('peer_up_timeout');
      }
    });

    const leg = this.legTiming('rest_relay');
    const relay = new SupportRelayClient({
      ...leg.options,
      relayUrl: this.handoff.relayUrl,
      sessionId: this.handoff.sessionId,
      rid: this.handoff.ridRest,
      consoleKeySpkiDer: this.consoleKeySpkiDer,
      getLeaseEnvelope: () => this.activeLeaseEnvelope,
      signWithConsoleKey: (msg) => this.handoff.signWithConsoleKey(msg),
      webSocketFactory: this.deps.webSocketFactory,
      onPeerUp: () => {
        if (this.restRelay !== relay || gen !== this.resumptionGeneration) return;
        if (this.restPeerUpHandled) return;
        if (this.state !== 'FROZEN_FOR_RESUMPTION') return;
        this.restPeerUpHandled = true;
        void this.sendResumptionInit(relay, gen);
      },
      onPeerDown: () => {
        if (this.restRelay !== relay) return;
        this.handleRestDisconnect('peer_down');
      },
      onBinaryFrame: (frame) => {
        if (this.restRelay !== relay) return;
        const gen = this.lifecycleGeneration;
        const arrivedMonoSec = this.nowMonoSec();
        this.restRecvQueue = this.restRecvQueue
          .then(() => this.handleRestBinaryFrame(relay, frame, arrivedMonoSec))
          .catch((err) => {
            if (this.restRelay !== relay || gen !== this.lifecycleGeneration || this.ending) return;
            this.handleRestFatalError(err instanceof Error ? err : new Error(String(err)));
          });
      },
      onClose: (code, reason) => {
        if (this.restRelay !== relay) return;
        leg.flush();
        if (code === WS_CLOSE_LEASE_EXPIRED_OR_REVOKED) {
          this.teardown(relayForbiddenEndReason(reason), `Relay closed with 4403 (${reason})`);
          return;
        }
        this.handleRestDisconnect(`ws_close_${code}:${reason}`);
      },
    });

    this.restRelay = relay;
    relay.connect();
  }

  private async sendResumptionInit(relay: SupportRelayClient, gen: number): Promise<void> {
    if (this.state !== 'FROZEN_FOR_RESUMPTION' || this.restRelay !== relay || gen !== this.resumptionGeneration) {
      return;
    }
    const remaining = this.getCombinedResumptionDeadlineMonoSec() - this.nowMonoSec();
    if (remaining <= 0) {
      this.teardown('reconnect_deadline_expired', 'Reconnect deadline elapsed before R1');
      return;
    }
    if (this.preDiscardRetries >= MAX_PRE_DISCARD_R1_RETRIES) {
      this.teardown('resumption_retries_exhausted', 'Exhausted pre-discard R1 retries');
      return;
    }
    if (!this.epochKeys) {
      this.teardown('missing_resumption_keys', 'Missing epoch N-1 resumption keys');
      return;
    }

    this.preDiscardRetries += 1;
    this.transition('RESUMING_AWAITING_R2');

    // Stage timer bounded by min(10s, remaining_combined_deadline).
    this.clearStageTimer();
    const stageSec = Math.min(RESUME_STAGE_TIMEOUT_SEC, remaining);
    this.stageTimer = this.armTimer('r2_wait', Math.ceil(stageSec * 1000), () => {
      this.stageTimer = null;
      if (gen !== this.resumptionGeneration || this.state !== 'RESUMING_AWAITING_R2') return;
      this.handlePreDiscardResumptionRetry('r2_timeout');
    });

    let cNonce: Uint8Array<ArrayBuffer> | null = null;
    let leaseSnapshot: Uint8Array<ArrayBuffer> | null = null;
    let ephemeral: ResumptionEphemeral | null = null;
    let ownershipTransferred = false;
    try {
      const nextEpoch = this.epoch + 1;
      cNonce = this.randomBytes(16);
      leaseSnapshot = copyBytes(this.activeLeaseEnvelope);
      ephemeral = this.deps.resumptionEphemeralFactory
        ? await this.deps.resumptionEphemeralFactory()
        : await startResumptionEphemeral();

      if (
        this.currentState() !== 'RESUMING_AWAITING_R2' ||
        this.restRelay !== relay ||
        gen !== this.resumptionGeneration ||
        !this.epochKeys
      ) {
        return;
      }

      const leaseHash = await sha256(leaseSnapshot);
      if (
        this.currentState() !== 'RESUMING_AWAITING_R2' ||
        this.restRelay !== relay ||
        gen !== this.resumptionGeneration ||
        !this.epochKeys
      ) {
        return;
      }

      const macR1 = await computeResumptionInitMac(this.epochKeys.resumeAuthKey, {
        sessionId: this.handoff.sessionId,
        epoch: nextEpoch,
        cNonce,
        clientEphemeralPub: ephemeral.publicKey,
        leaseHash,
      });

      if (
        this.currentState() !== 'RESUMING_AWAITING_R2' ||
        this.restRelay !== relay ||
        gen !== this.resumptionGeneration
      ) {
        return;
      }

      this.pendingEphemeral?.dispose();
      this.pendingEphemeral = ephemeral;
      this.wipeBufferRef('resumeCNonce');
      this.resumeCNonce = cNonce;
      this.wipeBufferRef('resumeLeaseEnvelope');
      this.resumeLeaseEnvelope = leaseSnapshot;
      ownershipTransferred = true;

      const r1Frame = encodeResumptionInit({
        sessionId: this.handoff.sessionId,
        epoch: nextEpoch,
        cNonce,
        eC: ephemeral.publicKey,
        leaseEnvelope: leaseSnapshot,
        macR1,
      });
      relay.sendBinary(r1Frame);
      this.r1SentMonoSec = this.nowMonoSec();
      this.recordSafely('resume_r1', 'sent');
    } catch (err) {
      if (gen !== this.resumptionGeneration || this.isEnded()) return;
      this.handlePreDiscardResumptionRetry(
        err instanceof Error ? err.message : 'Failed to send ResumptionInit',
      );
    } finally {
      if (!ownershipTransferred) {
        ephemeral?.dispose();
        if (cNonce) wipeBytes(cNonce);
        if (leaseSnapshot) wipeBytes(leaseSnapshot);
      }
    }
  }

  private async handleResumptionResponseFrame(
    relay: SupportRelayClient,
    frame: Uint8Array<ArrayBuffer>,
  ): Promise<void> {
    const abortCode = decodeHandshakeAbort(frame);
    if (abortCode !== null) {
      this.teardown(
        `resumption_abort_0x${abortCode.toString(16)}`,
        `Resumption rejected by host (0x${abortCode.toString(16)})`,
      );
      return;
    }

    this.recordSafely('resume_r2', `${Math.round((this.frameArrivedMonoSec - this.r1SentMonoSec) * 1000)}ms after R1`);
    // Synchronously claim single R2 response transition before any await.
    const gen = this.resumptionGeneration;
    const ephemeral = this.pendingEphemeral;
    const cNonce = this.resumeCNonce;
    const leaseSnapshot = this.resumeLeaseEnvelope;
    const prevKeys = this.epochKeys;
    const tHash = this.tHash;
    this.pendingEphemeral = null;
    this.resumeCNonce = null;
    this.resumeLeaseEnvelope = null;

    if (!ephemeral || !cNonce || !leaseSnapshot || !prevKeys || !tHash) {
      ephemeral?.dispose();
      this.teardown('resumption_state_error', 'Missing staged resumption state');
      return;
    }

    let msg;
    try {
      msg = decodeResumptionResponse(frame);
    } catch (err) {
      ephemeral.dispose();
      wipeBytes(cNonce);
      wipeBytes(leaseSnapshot);
      this.teardown(
        'malformed_r2',
        err instanceof Error ? err.message : 'Malformed ResumptionResponse',
      );
      return;
    }

    const nextEpoch = this.epoch + 1;
    try {
      const leaseHash = await sha256(leaseSnapshot);
      if (
        this.state !== 'RESUMING_AWAITING_R2' ||
        this.restRelay !== relay ||
        gen !== this.resumptionGeneration
      ) {
        return;
      }

      const rHash = await computeResumptionTranscriptHash({
        sessionId: this.handoff.sessionId,
        epoch: nextEpoch,
        tHash,
        cNonce,
        sNonce: msg.sNonce,
        clientEphemeralPub: ephemeral.publicKey,
        serverEphemeralPub: msg.eS,
        leaseHash,
      });
      if (
        this.state !== 'RESUMING_AWAITING_R2' ||
        this.restRelay !== relay ||
        gen !== this.resumptionGeneration
      ) {
        return;
      }

      const derived = await ephemeral.deriveKeys(
        prevKeys.resumptionSecret,
        msg.eS,
        rHash,
      );

      if (
        this.state !== 'RESUMING_AWAITING_R2' ||
        this.restRelay !== relay ||
        gen !== this.resumptionGeneration
      ) {
        return;
      }

      // Verify KC_A_N BEFORE discarding epoch N-1 secrets (Spec Section 4.1).
      const kcANOk = await verifyResumptionKeyConfirmationA(derived.kcKeyA, rHash, msg.kcAN);
      if (
        this.state !== 'RESUMING_AWAITING_R2' ||
        this.restRelay !== relay ||
        gen !== this.resumptionGeneration
      ) {
        return;
      }
      if (!kcANOk) {
        this.teardown('kc_a_n_failed', 'Resumption KC_A_N verification failed');
        return;
      }

      // Check combined deadline BEFORE point of no return.
      const remaining = this.getCombinedResumptionDeadlineMonoSec() - this.nowMonoSec();
      if (remaining <= 0) {
        this.teardown('reconnect_deadline_expired', 'Combined resumption deadline elapsed at R2');
        return;
      }

      // POINT OF NO RETURN (Spec Section 4.1 step 5):
      // Discard epoch N-1 secrets, compute KC_B_N, send R3, switch rid_rest to epoch N AEAD.
      this.hasDiscardedPriorState = true;
      this.epochKeys = toActiveEpochSecrets(derived);

      const kcBN = await computeResumptionKeyConfirmationB(derived.kcKeyB, rHash);
      if (this.isEnded() || this.restRelay !== relay || gen !== this.resumptionGeneration) {
        return;
      }

      this.restAead = new AssistAeadChannel({
        sendKey: derived.restC2h,
        recvKey: derived.restH2c,
        sessionId: this.handoff.sessionId,
        leg: AssistLeg.REST,
        sendDir: AssistDir.CLIENT_TO_HOST,
        recvDir: AssistDir.HOST_TO_CLIENT,
        epoch: nextEpoch,
      });
      this.liveAead = new AssistAeadChannel({
        sendKey: derived.liveC2h,
        recvKey: derived.liveH2c,
        sessionId: this.handoff.sessionId,
        leg: AssistLeg.LIVE,
        sendDir: AssistDir.CLIENT_TO_HOST,
        recvDir: AssistDir.HOST_TO_CLIENT,
        epoch: nextEpoch,
      });

      this.transition('RESUMING_AWAITING_ACK');

      // Readiness timer bounded by min(10s, remaining_combined_deadline).
      this.clearStageTimer();
      const ackTimeoutSec = Math.min(RESUME_STAGE_TIMEOUT_SEC, remaining);
      this.stageTimer = this.armTimer('ack_wait', Math.ceil(ackTimeoutSec * 1000), () => {
        this.stageTimer = null;
        if (gen !== this.resumptionGeneration || this.state !== 'RESUMING_AWAITING_ACK') return;
        this.teardown('resume_ack_timeout', 'Timed out waiting for sealed resume_ack');
      });

      // Send R3. Any send error after discarding prior state -> immediate terminal teardown.
      relay.sendBinary(encodeResumptionFinish(kcBN));
      this.r3SentMonoSec = this.nowMonoSec();
    } catch (err) {
      if (gen !== this.resumptionGeneration || this.state === 'ENDED') return;
      this.teardown(
        'resumption_r2_error',
        err instanceof Error ? err.message : 'Resumption R2/R3 failed',
      );
    } finally {
      ephemeral.dispose();
      wipeBytes(cNonce);
      wipeBytes(leaseSnapshot);
    }
  }

  private async handleResumeAck(
    relay: SupportRelayClient,
    obj: Record<string, unknown>,
  ): Promise<void> {
    this.recordSafely('resume_ack', `${Math.round((this.frameArrivedMonoSec - this.r3SentMonoSec) * 1000)}ms after R3`);
    // Re-check combined deadline at final readiness (readiness at 59s succeeds vs 61s terminates).
    if (this.nowMonoSec() >= this.getCombinedResumptionDeadlineMonoSec()) {
      this.teardown('reconnect_deadline_expired', 'Combined deadline elapsed at resume_ack');
      return;
    }

    const expectedEpoch = this.epoch + 1;
    let ackEpoch: number;
    try {
      ackEpoch = requireSafeInt(obj.epoch, 'resume_ack.epoch');
      if (ackEpoch !== expectedEpoch) {
        throw new Error(`resume_ack epoch mismatch (expected ${expectedEpoch}, got ${ackEpoch})`);
      }
    } catch (err) {
      this.teardown(
        'invalid_resume_ack',
        err instanceof Error ? err.message : 'Malformed resume_ack',
      );
      return;
    }

    try {
      await this.sendSealedRestFrame(serializeResumeClientReady(expectedEpoch), false);
    } catch (err) {
      this.teardown(
        'resume_client_ready_failed',
        err instanceof Error ? err.message : 'Failed to send resume_client_ready',
      );
      return;
    }

    if (this.state !== 'RESUMING_AWAITING_ACK' || this.restRelay !== relay) {
      return;
    }

    this.epoch = expectedEpoch;
    this.enterActiveConnected(false);
  }

  // --- Lease Renewal Loop (Spec Sections 5.1-5.3) ---

  private startLeaseRenewalLoop(): void {
    if (this.renewalStarted || this.state === 'ENDED') return;
    this.renewalStarted = true;

    const remainingLeaseSec = this.leaseDeadlineMonoSec - this.nowMonoSec();
    if (remainingLeaseSec < LEASE_IMMEDIATE_RENEW_THRESHOLD_SEC) {
      void this.triggerLeaseRenewal();
    }
    this.scheduleNextRenewalTick();
  }

  private scheduleNextRenewalTick(): void {
    if (this.renewalTimer) {
      clearTimeout(this.renewalTimer);
      this.renewalTimer = null;
    }
    if (this.state === 'ENDED' || this.ending) return;
    this.renewalTimer = this.armTimer('lease_renewal', LEASE_RENEWAL_INTERVAL_SEC * 1000, () => {
      this.renewalTimer = null;
      if (this.state === 'ENDED' || this.ending) return;
      void this.triggerLeaseRenewal().finally(() => {
        if (this.state !== 'ENDED' && !this.ending) {
          this.scheduleNextRenewalTick();
        }
      });
    });
  }

  /**
   * Executes a single serialized K_con-signed lease renewal, with lost-response
   * recovery via fetchLeaseRenewChallenge and dual delivery to relay + PC.
   */
  triggerLeaseRenewal(): Promise<void> {
    const run = async (): Promise<void> => {
      if (this.state === 'ENDED' || this.ending) return;
      if (this.nowMonoSec() >= this.getAuthDeadlineMonoSec()) {
        this.teardown('lease_expired', 'Lease expired before renewal');
        return;
      }

      const monoBefore = this.nowMonoSec();
      let renewResp;
      try {
        renewResp = await this.handoff.renewLease(this.leaseSeq + 1, this.nextRenewChallenge);
      } catch (err) {
        if (this.isEnded() || this.ending) return;
        this.trail.record('lease_renewal_failed', err instanceof Error ? err.message : String(err));
        if (
          err instanceof ConsoleApiError &&
          (err.status === 403 || err.status === 404 || err.status === 409 || err.status === 410)
        ) {
          this.teardown('lease_renewal_rejected', err.message);
          return;
        }
        // Lost HTTP response or transient error: recover via /lease/challenge (Spec Section 5.1).
        if (!this.handoff.fetchLeaseRenewChallenge) {
          return;
        }
        if (this.nowMonoSec() >= this.getAuthDeadlineMonoSec()) {
          this.teardown('lease_expired', 'Lease expired during renewal retry');
          return;
        }
        try {
          const fresh = await this.handoff.fetchLeaseRenewChallenge();
          if (this.isEnded() || this.ending) return;
          this.nextRenewChallenge = fresh.renew_challenge;
          const retrySeq = Math.max(this.leaseSeq, fresh.lease_seq) + 1;
          renewResp = await this.handoff.renewLease(retrySeq, fresh.renew_challenge);
        } catch (retryErr) {
          if (this.isEnded() || this.ending) return;
          if (
            retryErr instanceof ConsoleApiError &&
            (retryErr.status === 403 ||
              retryErr.status === 404 ||
              retryErr.status === 409 ||
              retryErr.status === 410)
          ) {
            this.teardown('lease_renewal_rejected', retryErr.message);
          }
          return;
        }
      }

      if (this.isEnded() || this.ending) return;

      // The renewed lease must continue this session (Spec Section 5.3).
      try {
        const estNow = this.getEstimatedServerNowSec();
        const renewed = parseEnvelope(renewResp.lease);
        const p = renewed.payload;
        if (requireSafeInt(p.v, 'lease.v') !== 3) throw new Error('lease.v must equal 3');
        const sid = requireNonEmptyString(p.session_id, 'lease.session_id', 64);
        if (!isCanonicalUuid(sid) || sid !== this.handoff.sessionId) {
          throw new Error('Renewed lease session_id mismatch');
        }
        if (requireNonEmptyString(p.brand_id, 'lease.brand_id', 64) !== this.handoff.brandId) {
          throw new Error('Renewed lease brand_id mismatch');
        }
        if (requireNonEmptyString(p.rep_id, 'lease.rep_id', 64) !== this.handoff.repId) {
          throw new Error('Renewed lease rep_id mismatch');
        }
        const devFp = requireNonEmptyString(p.device_key_fp, 'lease.device_key_fp', 64);
        const conFp = requireNonEmptyString(p.console_key_fp, 'lease.console_key_fp', 64);
        if (
          !isCanonicalHex64(devFp) ||
          devFp !== this.handoff.deviceKeyFpHex ||
          !isCanonicalHex64(conFp) ||
          conFp !== this.handoff.consoleKeyFpHex
        ) {
          throw new Error('Renewed lease key fingerprint mismatch');
        }
        if (
          requireNonEmptyString(p.rid_rest, 'lease.rid_rest', 32) !== this.handoff.ridRest ||
          requireNonEmptyString(p.rid_live, 'lease.rid_live', 32) !== this.handoff.ridLive
        ) {
          throw new Error('Renewed lease rid mismatch');
        }
        const newSeq = requireSafeInt(p.seq, 'lease.seq');
        if (newSeq <= this.leaseSeq) {
          throw new Error(`Non-monotonic renewed lease seq (${newSeq} <= ${this.leaseSeq})`);
        }
        const newIat = requireSafeInt(p.iat, 'lease.iat');
        const newExp = requireSafeInt(p.exp, 'lease.exp');
        const newMaxSessionExp = requireSafeInt(p.max_session_exp, 'lease.max_session_exp');
        const newMaxBytes = requireSafeInt(p.max_bytes, 'lease.max_bytes');
        if (newMaxBytes <= 0 || newMaxBytes !== this.leaseMaxBytes) {
          throw new Error(
            `Renewed lease max_bytes continuity violation (expected ${this.leaseMaxBytes}, got ${newMaxBytes})`,
          );
        }

        const lifetime = newExp - newIat;
        if (lifetime <= 0 || lifetime > MAX_LEASE_LIFETIME_SEC) {
          throw new Error('Renewed lease lifetime out of bounds (1..180s)');
        }
        if (newExp > newMaxSessionExp) {
          throw new Error('Renewed lease exp exceeds max_session_exp');
        }
        if (newIat > estNow + MAX_CLOCK_SKEW_SEC || newExp <= estNow) {
          throw new Error('Renewed lease timestamps outside valid window');
        }

        // Ceiling continuity check (Spec Section 5.3).
        if (newMaxSessionExp !== this.maxSessionExp) {
          if (
            this.extended ||
            newMaxSessionExp <= this.maxSessionExp ||
            newMaxSessionExp > this.initialMaxSessionExp + MAX_EXTENSION_INCREMENT_SEC ||
            newMaxSessionExp - this.initialLeaseIat > HARD_SESSION_CAP_SEC
          ) {
            throw new Error('Renewed lease max_session_exp violates extension ceiling bounds');
          }
          this.extended = true;
          this.maxSessionExp = newMaxSessionExp;
          this.maxSessionDeadlineMonoSec =
            monoBefore + Math.min(HARD_SESSION_CAP_SEC, Math.max(0, newMaxSessionExp - estNow));
        }

        // Install renewed lease.
        const newEnvelope = copyBytes(renewed.envelopeBytes);
        wipeBytes(this.activeLeaseEnvelope);
        this.activeLeaseEnvelope = newEnvelope;
        this.leaseSeq = newSeq;
        this.leaseExp = newExp;
        this.trail.record('lease_renewed', `seq ${newSeq}`);
        this.nextRenewChallenge = renewResp.next_renew_challenge;
        this.leaseDeadlineMonoSec = Math.min(
          monoBefore + Math.min(MAX_LEASE_LIFETIME_SEC, Math.max(0, newExp - estNow)),
          this.maxSessionDeadlineMonoSec,
        );
        this.scheduleExpiryTimer();
        this.emitState();

        // Deliver renewed lease to nexus-relay (in-band TEXT control).
        if (this.restRelay?.isGreeted) {
          try {
            this.restRelay.sendLeaseControl(this.activeLeaseEnvelope);
          } catch {
            // Relay delivery is best-effort if socket is closing.
          }
        }
        // Deliver renewed lease to nexus-service (sealed rid_rest control).
        if (this.state === 'ACTIVE_CONNECTED' && !this.ending) {
          try {
            await this.sendSealedRestFrame(serializeLeaseUpdate(this.activeLeaseEnvelope), false);
          } catch {
            // PC delivery will also occur via R1 on resumption if socket dropped.
          }
        }
      } catch (err) {
        if (this.isEnded() || this.ending) return;
        this.teardown(
          'invalid_renewed_lease',
          err instanceof Error ? err.message : 'Renewed lease verification failed',
        );
      }
    };

    const next = this.renewalChain.then(run, run);
    this.renewalChain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }
}
