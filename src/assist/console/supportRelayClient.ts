// Dedicated Nexus Assist v3 WebSocket relay client for rid_rest and rid_live
// (Spec Section 5.3, relay-host-wire.md).
//
// Never shares code paths with relayHttp.ts, relayChannel.ts, or relayCrypto.ts.
// - Connects only to a K_dir-allowlisted wss:// URL with subprotocol "nexus-assist-v3".
// - Verifies negotiated subprotocol on open.
// - Waits for {"e":"challenge","nonce":"<16B base64url>"} as the first frame.
// - Authenticates with K_con_priv client_pop over exact Section 5.3 preimage (no "v" field).
// - Enforces MAX_FRAME_BYTES = 262,144 on both inbound and outbound binary frames.

import { ascii, concatBytes, lv16, MAX_FRAME_BYTES, utf8, wipeBytes } from '../crypto';
import { isRelayUrlAllowed, resolveActiveApiKey, type VerifiedBrandDirectory } from '../shared/directory';
import { base64UrlToBytes, bytesToBase64Url } from '../shared/encoding';
import {
  ASSIST_DOMAIN_SEPARATORS,
  parseAndVerifyEnvelope,
  requireNonEmptyString,
  requireSafeInt,
} from '../shared/envelope';
import { parseStrictJsonObject } from './handshakeWire';

export const SUPPORT_RELAY_SUBPROTOCOL = 'nexus-assist-v3';
export const RELAY_CLIENT_POP_DOMAIN = 'nexus-assist-relay-client-v3';
export const RELAY_NONCE_BYTES = 16;

export const WS_CLOSE_MESSAGE_TOO_BIG = 1009;
export const WS_CLOSE_POLICY_VIOLATION = 1008;
export const WS_CLOSE_NORMAL = 1000;
export const WS_CLOSE_LEASE_EXPIRED_OR_REVOKED = 4403;

export interface RelaySocketLike {
  readonly readyState: number;
  readonly protocol: string;
  binaryType: string;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: { code: number; reason?: string }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  send(data: string | ArrayBuffer | Uint8Array): void;
  close(code?: number, reason?: string): void;
}

export type RelayWebSocketFactory = (url: string, protocols: string[]) => RelaySocketLike;

export interface SupportRelayClientOptions {
  readonly relayUrl: string;
  readonly sessionId: string;
  readonly rid: string;
  readonly directory: VerifiedBrandDirectory;
  readonly consoleKeySpkiDer: Uint8Array<ArrayBuffer>;
  readonly getLeaseEnvelope: () => Uint8Array<ArrayBuffer>;
  readonly signWithConsoleKey: (
    message: Uint8Array<ArrayBuffer>,
  ) => Promise<Uint8Array<ArrayBuffer>>;
  readonly getEstimatedServerNowSec: () => number;
  readonly webSocketFactory?: RelayWebSocketFactory;
  readonly onPeerUp?: () => void;
  readonly onPeerDown?: () => void;
  readonly onBinaryFrame?: (frame: Uint8Array<ArrayBuffer>) => void;
  readonly onRevoke?: (reason: string) => void;
  readonly onClose?: (code: number, reason: string) => void;
  readonly onError?: (err: Error) => void;
}

const WS_OPEN = 1;

/**
 * Builds the exact Spec Section 5.3 client_pop preimage:
 *   ascii("nexus-assist-relay-client-v3")
 *   || lv16(utf8(session_id))
 *   || lv16(utf8(rid))
 *   || relay_nonce (16 raw bytes)
 */
export function buildRelayClientPopPreimage(input: {
  sessionId: string;
  rid: string;
  relayNonce: Uint8Array;
}): Uint8Array<ArrayBuffer> {
  if (input.relayNonce.length !== RELAY_NONCE_BYTES) {
    throw new Error('relay_nonce must be exactly 16 bytes');
  }
  return concatBytes(
    ascii(RELAY_CLIENT_POP_DOMAIN),
    lv16(utf8(input.sessionId)),
    lv16(utf8(input.rid)),
    input.relayNonce,
  );
}

/**
 * Builds the exact JSON client hello frame matching nexus-relay/src/support/support-relay-server.ts
 * (no "v" field, exact keys: role, rid, lease, console_key_spki_der, client_pop).
 */
export function buildRelayClientHelloJson(input: {
  rid: string;
  leaseEnvelope: Uint8Array;
  consoleKeySpkiDer: Uint8Array;
  clientPopSig: Uint8Array;
}): string {
  return JSON.stringify({
    role: 'client',
    rid: input.rid,
    lease: bytesToBase64Url(input.leaseEnvelope),
    console_key_spki_der: bytesToBase64Url(input.consoleKeySpkiDer),
    client_pop: bytesToBase64Url(input.clientPopSig),
  });
}

function defaultWebSocketFactory(url: string, protocols: string[]): RelaySocketLike {
  return new WebSocket(url, protocols) as unknown as RelaySocketLike;
}

export class SupportRelayClient {
  private readonly opts: SupportRelayClientOptions;
  private ws: RelaySocketLike | null = null;
  private state: 'idle' | 'connecting' | 'awaiting_challenge' | 'authenticating' | 'greeted' | 'closed' =
    'idle';
  private socketClosed = false;
  private generation = 0;
  private recvQueue: Promise<void> = Promise.resolve();

  constructor(opts: SupportRelayClientOptions) {
    if (!isRelayUrlAllowed(opts.directory, opts.relayUrl)) {
      throw new Error(`Relay URL "${opts.relayUrl}" is not in verified K_dir relay_allowlist`);
    }
    this.opts = opts;
  }

  get isGreeted(): boolean {
    return (
      this.state === 'greeted' &&
      !this.socketClosed &&
      this.ws !== null &&
      this.ws.readyState === WS_OPEN
    );
  }

  get isClosed(): boolean {
    return this.state === 'closed';
  }

  connect(): void {
    if (this.state !== 'idle') {
      throw new Error(`Cannot connect SupportRelayClient in state "${this.state}"`);
    }
    this.state = 'connecting';
    this.socketClosed = false;
    const gen = ++this.generation;
    const factory = this.opts.webSocketFactory ?? defaultWebSocketFactory;
    const ws = factory(this.opts.relayUrl, [SUPPORT_RELAY_SUBPROTOCOL]);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    ws.onopen = () => {
      if (gen !== this.generation || this.state !== 'connecting' || this.socketClosed) return;
      if (ws.protocol !== SUPPORT_RELAY_SUBPROTOCOL) {
        this.failClosed(
          WS_CLOSE_POLICY_VIOLATION,
          'Missing or mismatched nexus-assist-v3 subprotocol',
          new Error(`Relay failed to negotiate subprotocol "${SUPPORT_RELAY_SUBPROTOCOL}"`),
        );
        return;
      }
      this.state = 'awaiting_challenge';
    };

    ws.onmessage = (ev) => {
      if (gen !== this.generation || this.state === 'closed') return;
      const data = ev.data;
      this.recvQueue = this.recvQueue
        .then(() => this.handleMessage(gen, data))
        .catch(() => {
          // Unexpected errors are handled fail-closed inside handleMessage.
        });
    };

    ws.onerror = () => {
      if (gen !== this.generation || this.state === 'closed') return;
      this.opts.onError?.(new Error('Support relay WebSocket transport error'));
    };

    ws.onclose = (ev) => {
      if (gen !== this.generation) return;
      this.socketClosed = true;
      this.ws = null;
      const code = ev.code;
      const reason = ev.reason ?? '';
      // Serialize close notification behind any already-queued inbound frames
      // so a revoke control frame immediately followed by 4403 close is verified
      // and delivered before onClose runs (Spec Section 5.4).
      this.recvQueue = this.recvQueue.then(() => {
        if (gen !== this.generation || this.state === 'closed') return;
        this.state = 'closed';
        this.opts.onClose?.(code, reason);
      });
    };
  }

  sendBinary(frame: Uint8Array): void {
    if (!this.isGreeted || !this.ws) {
      throw new Error('Cannot send binary frame: relay socket is not greeted/open');
    }
    if (frame.byteLength > MAX_FRAME_BYTES) {
      throw new Error(`Outbound frame exceeds MAX_FRAME_BYTES (${frame.byteLength} > ${MAX_FRAME_BYTES})`);
    }
    this.ws.send(frame);
  }

  sendLeaseControl(leaseEnvelope: Uint8Array): void {
    if (!this.isGreeted || !this.ws) {
      throw new Error('Cannot send lease control: relay socket is not greeted/open');
    }
    this.ws.send(
      JSON.stringify({
        c: 'lease',
        lease: bytesToBase64Url(leaseEnvelope),
      }),
    );
  }

  close(code = WS_CLOSE_NORMAL, reason = ''): void {
    if (this.state === 'closed') return;
    this.generation += 1;
    this.state = 'closed';
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onclose = null;
      ws.onerror = null;
      try {
        ws.close(code, reason);
      } catch {
        // Ignore close errors on already-closed sockets.
      }
    }
  }

  private failClosed(code: number, reason: string, err: Error): void {
    this.close(code, reason);
    this.opts.onError?.(err);
    this.opts.onClose?.(code, reason);
  }

  private async handleMessage(gen: number, data: unknown): Promise<void> {
    if (gen !== this.generation || this.state === 'closed') return;
    if (typeof data === 'string') {
      await this.handleTextFrame(gen, data);
      return;
    }
    if (this.socketClosed) return;

    let bytes: Uint8Array<ArrayBuffer>;
    if (data instanceof ArrayBuffer) {
      if (data.byteLength > MAX_FRAME_BYTES) {
        this.failClosed(
          WS_CLOSE_MESSAGE_TOO_BIG,
          'Frame exceeds MAX_FRAME_BYTES',
          new Error(`Inbound binary frame exceeds ${MAX_FRAME_BYTES} bytes`),
        );
        return;
      }
      bytes = new Uint8Array(data);
    } else if (data instanceof Uint8Array) {
      if (data.byteLength > MAX_FRAME_BYTES) {
        this.failClosed(
          WS_CLOSE_MESSAGE_TOO_BIG,
          'Frame exceeds MAX_FRAME_BYTES',
          new Error(`Inbound binary frame exceeds ${MAX_FRAME_BYTES} bytes`),
        );
        return;
      }
      const copied = new Uint8Array(new ArrayBuffer(data.byteLength));
      copied.set(data);
      bytes = copied;
    } else if (typeof Blob !== 'undefined' && data instanceof Blob) {
      if (data.size > MAX_FRAME_BYTES) {
        this.failClosed(
          WS_CLOSE_MESSAGE_TOO_BIG,
          'Frame exceeds MAX_FRAME_BYTES',
          new Error(`Inbound binary blob exceeds ${MAX_FRAME_BYTES} bytes`),
        );
        return;
      }
      const ab = await data.arrayBuffer();
      if (gen !== this.generation || this.isClosed || this.socketClosed) return;
      bytes = new Uint8Array(ab);
    } else {
      this.failClosed(
        WS_CLOSE_POLICY_VIOLATION,
        'Unsupported WebSocket frame type',
        new Error('Unsupported WebSocket frame type'),
      );
      return;
    }

    if (this.state !== 'greeted') {
      this.failClosed(
        WS_CLOSE_POLICY_VIOLATION,
        'Binary frame received before relay hello completed',
        new Error('Binary frame received before relay hello completed'),
      );
      return;
    }

    this.opts.onBinaryFrame?.(bytes);
  }

  private async handleTextFrame(gen: number, text: string): Promise<void> {
    const rawBytes = utf8(text);
    if (rawBytes.byteLength > MAX_FRAME_BYTES) {
      this.failClosed(
        WS_CLOSE_MESSAGE_TOO_BIG,
        'Text frame exceeds MAX_FRAME_BYTES',
        new Error('Inbound text frame exceeds MAX_FRAME_BYTES'),
      );
      return;
    }

    let obj: Record<string, unknown>;
    try {
      obj = parseStrictJsonObject(rawBytes);
    } catch (err) {
      this.failClosed(
        WS_CLOSE_POLICY_VIOLATION,
        'Malformed relay JSON',
        err instanceof Error ? err : new Error('Malformed relay JSON'),
      );
      return;
    }

    const ev = obj.e;
    if (typeof ev !== 'string' || ev.length === 0) {
      this.failClosed(
        WS_CLOSE_POLICY_VIOLATION,
        'Missing relay event type',
        new Error('Relay text frame missing "e" field'),
      );
      return;
    }

    if (this.state === 'awaiting_challenge') {
      if (this.socketClosed) return;
      if (ev !== 'challenge' || typeof obj.nonce !== 'string') {
        this.failClosed(
          WS_CLOSE_POLICY_VIOLATION,
          'First relay frame must be challenge',
          new Error(`Expected relay challenge frame, got "${ev}"`),
        );
        return;
      }
      let relayNonce: Uint8Array<ArrayBuffer>;
      try {
        relayNonce = base64UrlToBytes(obj.nonce, 'relay.nonce');
        if (relayNonce.length !== RELAY_NONCE_BYTES) {
          throw new Error('relay_nonce must be 16 bytes');
        }
      } catch (err) {
        this.failClosed(
          WS_CLOSE_POLICY_VIOLATION,
          'Invalid relay challenge nonce',
          err instanceof Error ? err : new Error('Invalid relay challenge nonce'),
        );
        return;
      }

      this.state = 'authenticating';
      try {
        const preimage = buildRelayClientPopPreimage({
          sessionId: this.opts.sessionId,
          rid: this.opts.rid,
          relayNonce,
        });
        const sig = await this.opts.signWithConsoleKey(preimage);
        if (gen !== this.generation || this.state !== 'authenticating' || this.socketClosed || !this.ws) {
          return;
        }
        const hello = buildRelayClientHelloJson({
          rid: this.opts.rid,
          leaseEnvelope: this.opts.getLeaseEnvelope(),
          consoleKeySpkiDer: this.opts.consoleKeySpkiDer,
          clientPopSig: sig,
        });
        this.ws.send(hello);
        this.state = 'greeted';
      } catch (err) {
        if (gen !== this.generation) return;
        this.failClosed(
          WS_CLOSE_POLICY_VIOLATION,
          'Failed to sign or send client hello',
          err instanceof Error ? err : new Error('Failed to sign or send client hello'),
        );
      } finally {
        wipeBytes(relayNonce);
      }
      return;
    }

    if (this.state !== 'greeted') {
      this.failClosed(
        WS_CLOSE_POLICY_VIOLATION,
        'Unexpected relay text frame during authentication',
        new Error(`Unexpected relay text frame "${ev}" in state "${this.state}"`),
      );
      return;
    }

    if (ev === 'peer-up') {
      if (this.socketClosed) return;
      this.opts.onPeerUp?.();
      return;
    }

    if (ev === 'peer-down') {
      if (this.socketClosed) return;
      this.opts.onPeerDown?.();
      return;
    }

    if (ev === 'revoke') {
      if (typeof obj.notice !== 'string') {
        return;
      }
      try {
        const nowSec = this.opts.getEstimatedServerNowSec();
        const verified = await parseAndVerifyEnvelope(
          obj.notice,
          ASSIST_DOMAIN_SEPARATORS.revoke,
          (kid) => resolveActiveApiKey(this.opts.directory, kid, 'revoke', nowSec),
        );
        if (gen !== this.generation || this.isClosed) return;
        const p = verified.payload;
        if (requireSafeInt(p.v, 'revoke.v') !== 3) {
          return;
        }
        const sid = requireNonEmptyString(p.session_id, 'revoke.session_id', 64);
        if (sid !== this.opts.sessionId) {
          return;
        }
        requireSafeInt(p.iat, 'revoke.iat');
        const reason = requireNonEmptyString(p.reason, 'revoke.reason', 128);
        this.close(WS_CLOSE_NORMAL, 'revoked');
        this.opts.onRevoke?.(reason);
      } catch {
        // Ignore unverified/forged revoke notices (Spec Section 5.4).
      }
      return;
    }

    if (this.socketClosed) return;

    // Ignore unknown control events? Spec Section 5.3 / relay-host-wire.md: fail closed on unexpected text frames.
    this.failClosed(
      WS_CLOSE_POLICY_VIOLATION,
      `Unknown relay control event: ${ev}`,
      new Error(`Unknown relay control event: ${ev}`),
    );
  }
}
