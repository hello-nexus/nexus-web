// Universal request tunnel over the sealed Nexus Assist session: every HTTP
// request the rep dashboard makes is a stream (req / res / chunk / end /
// cancel / credit) with per-stream credit flow control, plus the ui_nav and
// ui_state mirror frames. Wire details: remote-assist-plan 97-universal-remote-protocol.md.
// Never imports relayHttp.ts, relayChannel.ts, or relayCrypto.ts.

import { MAX_FRAME_PLAINTEXT_BYTES, utf8 } from '../crypto';
import type {
  AssistStreamRequestLike,
  AssistTransportLike,
  AssistUiFrameLike,
  AssistUiOutboundLike,
} from '../../api/assistTransport';

/** The typed surface the dashboard bundle plugs into. */
export type AssistDashboardTransport = AssistTransportLike;

export const STREAM_CHUNK_RAW_BYTES = 96 * 1024;
export const STREAM_INITIAL_CREDIT = 8;
export const MAX_CONCURRENT_STREAMS = 64;
const MAX_UI_VALUE_CHARS = 65_536;
const MAX_ROUTE_CHARS = 512;

export interface SupportStreamClientDeps {
  readonly isActiveConnected: () => boolean;
  readonly send: (plaintext: Uint8Array) => Promise<void>;
}

interface Stream {
  readonly id: number;
  resolveResponse: ((res: Response) => void) | null;
  rejectResponse: ((err: Error) => void) | null;
  queue: Uint8Array<ArrayBuffer>[];
  nextSeq: number;
  ended: boolean;
  failure: Error | null;
  wake: (() => void) | null;
  /** Credit the service has granted for this request's body chunks. */
  sendCredit: number;
  creditWake: (() => void) | null;
  finished: boolean;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(b64) || b64.length % 4 !== 0) {
    throw new Error('Invalid base64 in stream frame');
  }
  const binary = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

function validatePath(path: string): void {
  if (!path || !path.startsWith('/') || path.includes('\\')) {
    throw new Error('Invalid request path');
  }
  for (let i = 0; i < path.length; i += 1) {
    const code = path.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) throw new Error('Request path contains control characters');
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const NULL_BODY_STATUSES = new Set([204, 205, 304]);

export class SupportStreamClient {
  private readonly deps: SupportStreamClientDeps;
  private nextId = 1;
  private readonly streams = new Map<number, Stream>();
  private slotWaiters: Array<() => void> = [];
  private uiSeq = 0;
  private readonly lastPeerSeq = { ui_nav: 0, ui_state: 0 };
  private readonly uiListeners = new Set<(frame: AssistUiFrameLike) => void>();

  constructor(deps: SupportStreamClientDeps) {
    this.deps = deps;
  }

  /** Aborts every open stream; called on freeze and teardown. */
  cancelAll(reason: string): void {
    const err = new Error(reason);
    for (const stream of Array.from(this.streams.values())) this.fail(stream, err, false);
    for (const wake of this.slotWaiters.splice(0)) wake();
  }

  private async acquireSlot(): Promise<void> {
    while (this.streams.size >= MAX_CONCURRENT_STREAMS) {
      await new Promise<void>((resolve) => this.slotWaiters.push(resolve));
    }
  }

  private releaseSlot(): void {
    this.slotWaiters.shift()?.();
  }

  private sendJson(obj: Record<string, unknown>): Promise<void> {
    const bytes = utf8(JSON.stringify(obj));
    if (bytes.byteLength > MAX_FRAME_PLAINTEXT_BYTES) {
      return Promise.reject(new Error(`Frame exceeds MAX_FRAME_PLAINTEXT_BYTES (${MAX_FRAME_PLAINTEXT_BYTES})`));
    }
    return this.deps.send(bytes);
  }

  async request(req: AssistStreamRequestLike): Promise<Response> {
    if (!this.deps.isActiveConnected()) throw new Error('Session is not active');
    validatePath(req.path);
    if (req.signal?.aborted) throw new Error('Request aborted');
    await this.acquireSlot();
    if (!this.deps.isActiveConnected()) {
      this.releaseSlot();
      throw new Error('Session is not active');
    }

    const id = this.nextId++;
    const stream: Stream = {
      id,
      resolveResponse: null,
      rejectResponse: null,
      queue: [],
      nextSeq: 0,
      ended: false,
      failure: null,
      wake: null,
      sendCredit: STREAM_INITIAL_CREDIT,
      creditWake: null,
      finished: false,
    };
    this.streams.set(id, stream);

    const response = new Promise<Response>((resolve, reject) => {
      stream.resolveResponse = resolve;
      stream.rejectResponse = reject;
    });

    const onAbort = () => this.cancelStream(stream, new Error('Request aborted'));
    req.signal?.addEventListener('abort', onAbort, { once: true });
    void response.then(
      () => undefined,
      () => undefined,
    ).finally(() => {
      if (stream.finished) req.signal?.removeEventListener('abort', onAbort);
    });

    const payload = typeof req.body === 'string' ? utf8(req.body) : req.body ?? null;
    const head: Record<string, unknown> = {
      t: 'req',
      id,
      method: (req.method || 'GET').toUpperCase(),
      path: req.path,
    };
    if (req.headers && Object.keys(req.headers).length > 0) head.headers = req.headers;

    const send = async () => {
      if (!payload || payload.byteLength === 0) {
        await this.sendJson({ ...head, end: true });
        return;
      }
      if (payload.byteLength <= STREAM_CHUNK_RAW_BYTES) {
        await this.sendJson({ ...head, body: bytesToBase64(payload), end: true });
        return;
      }
      await this.sendJson({ ...head, bodyLen: payload.byteLength });
      let seq = 0;
      for (let off = 0; off < payload.byteLength; off += STREAM_CHUNK_RAW_BYTES) {
        while (stream.sendCredit <= 0) {
          if (stream.finished) return;
          await new Promise<void>((resolve) => { stream.creditWake = resolve; });
        }
        if (stream.finished) return;
        stream.sendCredit -= 1;
        const chunk = payload.subarray(off, off + STREAM_CHUNK_RAW_BYTES);
        await this.sendJson({ t: 'chunk', id, seq, data: bytesToBase64(chunk) });
        seq += 1;
        // Lets a queued control or ui frame go ahead of the next body chunk.
        await Promise.resolve();
      }
      await this.sendJson({ t: 'end', id });
    };
    send().catch((err) => this.fail(stream, err instanceof Error ? err : new Error(String(err)), false));
    return response;
  }

  private cancelStream(stream: Stream, err: Error): void {
    if (stream.finished) return;
    this.fail(stream, err, true);
  }

  private fail(stream: Stream, err: Error, notifyPeer: boolean): void {
    if (stream.finished) return;
    stream.finished = true;
    stream.failure = err;
    this.streams.delete(stream.id);
    this.releaseSlot();
    stream.rejectResponse?.(err);
    stream.resolveResponse = null;
    stream.rejectResponse = null;
    stream.wake?.();
    stream.creditWake?.();
    if (notifyPeer && this.deps.isActiveConnected()) {
      void this.sendJson({ t: 'cancel', id: stream.id }).catch(() => undefined);
    }
  }

  private complete(stream: Stream): void {
    stream.ended = true;
    stream.wake?.();
    if (!stream.finished && stream.queue.length === 0) this.finish(stream);
  }

  private finish(stream: Stream): void {
    stream.finished = true;
    this.streams.delete(stream.id);
    this.releaseSlot();
    stream.creditWake?.();
  }

  /** Routes one inbound control frame; false means the frame is not a stream or ui frame. */
  handleFrame(type: string, obj: Record<string, unknown>): boolean {
    switch (type) {
      case 'res':
        this.onRes(obj);
        return true;
      case 'chunk':
        this.onChunk(obj);
        return true;
      case 'end':
        this.withStream(obj, (s) => this.complete(s));
        return true;
      case 'cancel':
        this.withStream(obj, (s) => this.fail(s, new Error(typeof obj.reason === 'string' ? obj.reason : 'Cancelled by host'), false));
        return true;
      case 'credit':
        this.withStream(obj, (s) => {
          const n = typeof obj.n === 'number' && Number.isSafeInteger(obj.n) && obj.n > 0 ? obj.n : 0;
          s.sendCredit += n;
          s.creditWake?.();
        });
        return true;
      case 'ui_nav':
      case 'ui_state':
        this.onUi(type, obj);
        return true;
      case 'cb':
        if (typeof obj.d === 'string') this.emitUi({ t: 'cb', d: obj.d });
        return true;
      default:
        return false;
    }
  }

  private withStream(obj: Record<string, unknown>, fn: (s: Stream) => void): void {
    const id = obj.id;
    if (typeof id !== 'number') return;
    const stream = this.streams.get(id);
    if (stream) fn(stream);
  }

  private onRes(obj: Record<string, unknown>): void {
    this.withStream(obj, (stream) => {
      if (!stream.resolveResponse) {
        this.cancelStream(stream, new Error('Duplicate res frame'));
        return;
      }
      const status = obj.status;
      if (typeof status !== 'number' || !Number.isSafeInteger(status) || status < 200 || status > 599) {
        this.cancelStream(stream, new Error('Invalid res status'));
        return;
      }
      const headers = new Headers();
      if (isRecord(obj.headers)) {
        for (const [k, v] of Object.entries(obj.headers)) {
          if (typeof v !== 'string') continue;
          try { headers.set(k, v); } catch { /* skip a header the platform rejects */ }
        }
      }
      try {
        if (typeof obj.body === 'string' && obj.body.length > 0) stream.queue.push(base64ToBytes(obj.body));
      } catch (err) {
        this.cancelStream(stream, err instanceof Error ? err : new Error('Invalid res body'));
        return;
      }
      const resolve = stream.resolveResponse;
      stream.resolveResponse = null;
      stream.rejectResponse = null;
      const nullBody = NULL_BODY_STATUSES.has(status);
      const body = nullBody ? null : this.bodyStream(stream);
      if (nullBody) stream.queue = [];
      resolve(new Response(body, { status, headers }));
      if (obj.end === true || nullBody) this.complete(stream);
    });
  }

  private onChunk(obj: Record<string, unknown>): void {
    this.withStream(obj, (stream) => {
      try {
        if (stream.resolveResponse) throw new Error('chunk before res');
        if (obj.seq !== stream.nextSeq) throw new Error('Out-of-order chunk');
        if (stream.queue.length >= STREAM_INITIAL_CREDIT + 1) throw new Error('Chunk exceeds granted credit');
        if (typeof obj.data !== 'string') throw new Error('chunk.data must be a string');
        const bytes = base64ToBytes(obj.data);
        if (bytes.byteLength > STREAM_CHUNK_RAW_BYTES * 2) throw new Error('chunk too large');
        stream.nextSeq += 1;
        stream.queue.push(bytes);
        stream.wake?.();
      } catch (err) {
        this.cancelStream(stream, err instanceof Error ? err : new Error('Invalid chunk'));
      }
    });
  }

  private bodyStream(stream: Stream): ReadableStream<Uint8Array<ArrayBuffer>> {
    return new ReadableStream<Uint8Array<ArrayBuffer>>(
      {
        pull: async (controller) => {
          while (stream.queue.length === 0 && !stream.ended && !stream.failure) {
            await new Promise<void>((resolve) => { stream.wake = resolve; });
            stream.wake = null;
          }
          const next = stream.queue.shift();
          if (next) {
            controller.enqueue(next);
            if (!stream.finished && this.deps.isActiveConnected()) {
              void this.sendJson({ t: 'credit', id: stream.id, n: 1 }).catch(() => undefined);
            }
            if (stream.ended && stream.queue.length === 0) this.finish(stream);
            return;
          }
          if (stream.failure) {
            controller.error(stream.failure);
            return;
          }
          this.finish(stream);
          controller.close();
        },
        cancel: () => {
          if (!stream.ended) this.cancelStream(stream, new Error('Body cancelled'));
          else this.finish(stream);
        },
      },
      { highWaterMark: 0 },
    );
  }

  // --- ui_nav / ui_state ---

  async sendUi(frame: AssistUiOutboundLike): Promise<void> {
    if (!this.deps.isActiveConnected()) throw new Error('Session is not active');
    this.uiSeq += 1;
    await this.sendJson({ ...frame, from: 'rep', seq: this.uiSeq });
  }

  onUiFrame(listener: (frame: AssistUiFrameLike) => void): () => void {
    this.uiListeners.add(listener);
    return () => {
      this.uiListeners.delete(listener);
    };
  }

  private onUi(type: 'ui_nav' | 'ui_state', obj: Record<string, unknown>): void {
    const seq = obj.seq;
    if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || typeof obj.from !== 'string' || obj.from === 'rep') return;
    if (seq <= this.lastPeerSeq[type]) return;
    let frame: AssistUiFrameLike;
    if (type === 'ui_nav') {
      if (typeof obj.route !== 'string' || !obj.route.startsWith('/') || obj.route.length > MAX_ROUTE_CHARS) return;
      frame = { t: 'ui_nav', route: obj.route, from: obj.from, seq };
    } else if (isRecord(obj.snapshot)) {
      const snapshot: Record<string, string> = {};
      for (const [k, v] of Object.entries(obj.snapshot)) {
        if (typeof v === 'string' && v.length <= MAX_UI_VALUE_CHARS) snapshot[k] = v;
      }
      frame = { t: 'ui_state', snapshot, from: obj.from, seq };
    } else {
      const value = obj.value;
      if (typeof obj.key !== 'string' || obj.key.length === 0 || obj.key.length > 256) return;
      if (value !== null && (typeof value !== 'string' || value.length > MAX_UI_VALUE_CHARS)) return;
      frame = { t: 'ui_state', key: obj.key, value, from: obj.from, seq };
    }
    this.lastPeerSeq[type] = seq;
    this.emitUi(frame);
  }

  private emitUi(frame: AssistUiFrameLike): void {
    for (const listener of this.uiListeners) {
      try {
        listener(frame);
      } catch {
        // A faulty subscriber must not stall the session.
      }
    }
  }
}
