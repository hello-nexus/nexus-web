// The customer page's one local socket to its service: every binary message is one
// encoded `cb` frame, in both directions. Sends are prioritized so the rep's pointer
// and the DOM stream are never stuck behind canvas frames or files.

import { CB_TYPE_BYTE, CbCodecError, CbSender, decodeCb, type CbMessage } from '../../assist/shared/cobrowseCodec';

/** Lower runs first. */
const PRIORITY = { snap: 1, mut: 1, input: 0, cursor: 0, ping: 0, resync: 0, error: 0, canvas: 2, asset: 3, file: 3 } as const;

/** The socket buffer above which only control and DOM frames go out; bulk waits in the queue. */
const HIGH_WATER_BYTES = 256 * 1024;
/** Above this the service has stopped reading (relay credits spent); canvas samples are skipped, the next one replaces them. */
const CANVAS_SKIP_BYTES = 512 * 1024;
/** Pending DOM updates beyond this are dropped in favor of a fresh snapshot. */
const MAX_QUEUED_STREAM_BYTES = 24 * 1024 * 1024;
const PUMP_RETRY_MS = 40;
const RECONNECT_BASE_MS = 500;
const RECONNECT_MAX_MS = 8000;
/** The rep sends only small control messages, so anything larger is refused. */
const MAX_INBOUND_BYTES = 16 * 1024;
const INBOUND_TYPES: ReadonlySet<number> = new Set([CB_TYPE_BYTE.input, CB_TYPE_BYTE.cursor, CB_TYPE_BYTE.ping, CB_TYPE_BYTE.resync]);

/** The service dropped this socket because the rep's messages overflowed its queue; the session lives on. */
const CLOSE_REP_OVERFLOW = 4005;

/** Application-range close codes mean the service ended this host on purpose; no retry, except the rep overflow. */
function isDeliberateClose(code: number): boolean {
  return code >= 4000 && code <= 4999 && code !== CLOSE_REP_OVERFLOW;
}

export interface SocketLike {
  binaryType: string;
  readonly bufferedAmount: number;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: { code: number }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  send(data: Uint8Array): void;
  close(): void;
}

export interface TransportOptions {
  openSocket: () => Promise<SocketLike>;
  onMessage: (msg: CbMessage) => void;
  /** The service closed this host for good. */
  onEnded: () => void;
  /** The stream queue overflowed and its DOM updates were discarded; send a fresh snapshot. */
  onOverflow: () => void;
}

export interface CobrowseTransport {
  send(msg: CbMessage): void;
  /** True while the socket is open and not backed up; bulk producers check it before encoding. */
  canSendBulk(): boolean;
  close(): void;
}

interface Queued {
  msg: CbMessage;
  frames: Uint8Array[];
  size: number;
}

export function openCobrowseTransport(opts: TransportOptions): CobrowseTransport {
  let socket: SocketLike | null = null;
  let open = false;
  let closed = false;
  let attempts = 0;
  let pumpTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  const queues: Queued[][] = [[], [], [], []];
  let streamBytes = 0;
  const sender = new CbSender();

  const schedulePump = () => {
    if (pumpTimer !== null || closed) return;
    pumpTimer = setTimeout(() => { pumpTimer = null; pump(); }, PUMP_RETRY_MS);
  };

  const pump = () => {
    if (!socket || !open) return;
    for (let level = 0; level < queues.length; level++) {
      const q = queues[level];
      while (q.length > 0) {
        if (level > 1 && socket.bufferedAmount > HIGH_WATER_BYTES) { schedulePump(); return; }
        const item = q.shift()!;
        if (level === 1) streamBytes -= item.size;
        for (const frame of item.frames) socket.send(frame);
      }
    }
  };

  const scheduleReconnect = () => {
    const delay = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** Math.min(attempts, 10));
    attempts += 1;
    reconnectTimer = setTimeout(() => { reconnectTimer = null; connect(); }, delay);
  };

  const connect = () => {
    void opts.openSocket().then((ws) => {
      if (closed) { ws.close(); return; }
      socket = ws;
      ws.binaryType = 'arraybuffer';
      ws.onopen = () => { attempts = 0; open = true; pump(); };
      ws.onmessage = (ev) => {
        if (!(ev.data instanceof ArrayBuffer)) return;
        if (ev.data.byteLength > MAX_INBOUND_BYTES) return;
        const frame = new Uint8Array(ev.data);
        if (!INBOUND_TYPES.has(frame[0])) return;
        try {
          opts.onMessage(decodeCb(frame));
        } catch {
          // A malformed frame is dropped; the rep's next resync repairs any gap.
        }
      };
      ws.onerror = () => { try { ws.close(); } catch { /* already closed */ } };
      ws.onclose = (ev) => {
        if (socket === ws) { socket = null; open = false; }
        if (closed) return;
        if (isDeliberateClose(ev.code)) { closed = true; opts.onEnded(); return; }
        scheduleReconnect();
      };
    }, () => {
      if (closed) return;
      scheduleReconnect();
    });
  };
  connect();

  const api: CobrowseTransport = {
    send(msg) {
      if (closed) return;
      const level = PRIORITY[msg.type];
      if (msg.type === 'canvas') {
        if (socket && socket.bufferedAmount > CANVAS_SKIP_BYTES) return;
        // Latest frame per canvas wins; an older one still waiting is dropped.
        const q = queues[level];
        const stale = q.findIndex((item) => item.msg.type === 'canvas' && item.msg.nodeId === msg.nodeId);
        if (stale >= 0) q.splice(stale, 1);
      }
      let frames: Uint8Array[];
      try {
        frames = sender.encode(msg);
      } catch (e) {
        if (msg.type !== 'snap' || !(e instanceof CbCodecError)) throw e;
        api.send({ type: 'error', code: 'snapshot-too-large' });
        return;
      }
      const size = frames.reduce((n, f) => n + f.length, 0);
      if (msg.type === 'snap') {
        // A snapshot supersedes every DOM update still queued behind it.
        queues[1].length = 0;
        streamBytes = 0;
      }
      queues[level].push({ msg, frames, size });
      if (level === 1) {
        streamBytes += size;
        if (streamBytes > MAX_QUEUED_STREAM_BYTES) {
          queues[1].length = 0;
          streamBytes = 0;
          opts.onOverflow();
        }
      }
      pump();
    },
    canSendBulk() {
      return !closed && socket !== null && open && socket.bufferedAmount <= HIGH_WATER_BYTES;
    },
    close() {
      closed = true;
      if (pumpTimer !== null) clearTimeout(pumpTimer);
      if (reconnectTimer !== null) clearTimeout(reconnectTimer);
      for (const q of queues) q.length = 0;
      try { socket?.close(); } catch { /* already closed */ }
      socket = null;
      open = false;
    },
  };
  return api;
}
