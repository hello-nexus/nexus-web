// Remote Assist co-browse wire format. One `cb` session frame carries exactly
// one message: a type byte, an unsigned LEB128 payload length, then the payload.
// The service forwards the bytes opaque; only the two web ends parse them.
//
// A session frame carries at most CB_MAX_FRAME_BYTES, so CbSender.encode()
// splits a larger message into fragment frames (type byte 10) and CbReceiver
// puts them back together. Small messages are a single frame, identical to
// encodeCb() output.

export const CB_MAX_PAYLOAD_BYTES = 16 * 1024 * 1024;
/** Largest cb frame the service accepts; it must still fit one sealed frame once base64 wrapped. */
export const CB_MAX_FRAME_BYTES = 190_000;
/** Message bytes carried per fragment frame; leaves room for the fragment header. */
export const CB_FRAGMENT_BYTES = 180 * 1024;
const CB_MAX_FRAGMENTS = Math.ceil((CB_MAX_PAYLOAD_BYTES + 64) / CB_FRAGMENT_BYTES) + 1;
const CB_MAX_OPEN_ASSEMBLIES = 8;
/** A fragmented message that stops growing for this long is dropped. */
const CB_ASSEMBLY_IDLE_MS = 30_000;
const CB_FRAGMENT_TYPE_BYTE = 10;

export type CbViewport = { w: number; h: number; dpr: number };

export type CbInputKind =
  | 'move'
  | 'down'
  | 'up'
  | 'click'
  | 'contextmenu'
  | 'wheel'
  | 'keydown'
  | 'keyup'
  | 'text';

export interface CbInput {
  kind: CbInputKind;
  x?: number;
  y?: number;
  button?: number;
  buttons?: number;
  key?: string;
  code?: string;
  /** Modifier bitmask: 1 alt, 2 ctrl, 4 meta, 8 shift. */
  mods?: number;
  text?: string;
  dx?: number;
  dy?: number;
}

export type CbMessage =
  | { type: 'snap'; seq: number; viewport: CbViewport; events: unknown[] }
  | { type: 'mut'; seq: number; events: unknown[] }
  /** url is the customer-origin URL the bytes answer, so the rep can map references to a local blob. */
  | { type: 'asset'; hash: string; mime: string; url?: string; bytes: Uint8Array }
  | { type: 'canvas'; nodeId: number; w: number; h: number; seq: number; bytes: Uint8Array }
  | {
      type: 'file';
      id: string;
      name: string;
      mime: string;
      size: number;
      offset: number;
      bytes: Uint8Array;
    }
  | { type: 'input'; input: CbInput }
  | { type: 'cursor'; x: number; y: number }
  | { type: 'ping'; x: number; y: number }
  | { type: 'resync'; lastSeq: number }
  /** customer to rep: the stream cannot be produced; the rep stops asking until the session resumes. */
  | { type: 'error'; code: CbErrorCode };

export type CbErrorCode = 'snapshot-too-large';

export const CB_TYPE_BYTE = {
  snap: 1,
  mut: 2,
  asset: 3,
  canvas: 4,
  file: 5,
  input: 6,
  cursor: 7,
  ping: 8,
  resync: 9,
  error: 11,
} as const;

const INPUT_KINDS: ReadonlySet<string> = new Set<CbInputKind>([
  'move',
  'down',
  'up',
  'click',
  'contextmenu',
  'wheel',
  'keydown',
  'keyup',
  'text',
]);

export class CbCodecError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CbCodecError';
  }
}

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

function writeVarint(value: number): number[] {
  if (!Number.isInteger(value) || value < 0 || value > CB_MAX_PAYLOAD_BYTES) {
    throw new CbCodecError('length out of range');
  }
  const out: number[] = [];
  let v = value;
  while (v >= 0x80) {
    out.push((v & 0x7f) | 0x80);
    v = Math.floor(v / 128);
  }
  out.push(v);
  return out;
}

function readVarint(buf: Uint8Array, start: number): { value: number; next: number } {
  let value = 0;
  let shift = 1;
  let i = start;
  for (; i < start + 4; i++) {
    if (i >= buf.length) throw new CbCodecError('truncated length');
    const b = buf[i];
    value += (b & 0x7f) * shift;
    if ((b & 0x80) === 0) {
      if (i > start && b === 0) throw new CbCodecError('non-canonical length');
      return { value, next: i + 1 };
    }
    shift *= 128;
  }
  throw new CbCodecError('length too long');
}

function jsonBytes(value: unknown): Uint8Array {
  return encoder.encode(JSON.stringify(value));
}

function parseJson(bytes: Uint8Array): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(decoder.decode(bytes));
  } catch {
    throw new CbCodecError('bad json');
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new CbCodecError('bad json');
  }
  return parsed as Record<string, unknown>;
}

function withBytes(header: unknown, bytes: Uint8Array): Uint8Array {
  const head = jsonBytes(header);
  const len = writeVarint(head.length);
  const out = new Uint8Array(len.length + head.length + bytes.length);
  out.set(len, 0);
  out.set(head, len.length);
  out.set(bytes, len.length + head.length);
  return out;
}

function splitBytes(payload: Uint8Array): { header: Record<string, unknown>; bytes: Uint8Array } {
  const { value, next } = readVarint(payload, 0);
  if (next + value > payload.length) throw new CbCodecError('truncated header');
  return {
    header: parseJson(payload.subarray(next, next + value)),
    bytes: payload.slice(next + value),
  };
}

function num(v: unknown, what: string, opts: { int?: boolean; min?: number } = {}): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new CbCodecError(`bad ${what}`);
  if (opts.int && !Number.isInteger(v)) throw new CbCodecError(`bad ${what}`);
  if (opts.min !== undefined && v < opts.min) throw new CbCodecError(`bad ${what}`);
  return v;
}

function str(v: unknown, what: string, maxLen = 1024): string {
  if (typeof v !== 'string' || v.length > maxLen) throw new CbCodecError(`bad ${what}`);
  return v;
}

function arr(v: unknown, what: string): unknown[] {
  if (!Array.isArray(v)) throw new CbCodecError(`bad ${what}`);
  return v;
}

function optNum(o: Record<string, unknown>, k: string): number | undefined {
  return o[k] === undefined ? undefined : num(o[k], k);
}

function optStr(o: Record<string, unknown>, k: string, maxLen?: number): string | undefined {
  return o[k] === undefined ? undefined : str(o[k], k, maxLen);
}

export function encodeCb(msg: CbMessage): Uint8Array {
  let payload: Uint8Array;
  switch (msg.type) {
    case 'snap':
      payload = jsonBytes({ seq: msg.seq, viewport: msg.viewport, events: msg.events });
      break;
    case 'mut':
      payload = jsonBytes({ seq: msg.seq, events: msg.events });
      break;
    case 'asset':
      payload = withBytes({ hash: msg.hash, mime: msg.mime, url: msg.url }, msg.bytes);
      break;
    case 'canvas':
      payload = withBytes(
        { nodeId: msg.nodeId, w: msg.w, h: msg.h, seq: msg.seq },
        msg.bytes,
      );
      break;
    case 'file':
      payload = withBytes(
        { id: msg.id, name: msg.name, mime: msg.mime, size: msg.size, offset: msg.offset },
        msg.bytes,
      );
      break;
    case 'input':
      payload = jsonBytes(msg.input);
      break;
    case 'cursor':
    case 'ping':
      payload = jsonBytes({ x: msg.x, y: msg.y });
      break;
    case 'resync':
      payload = jsonBytes({ lastSeq: msg.lastSeq });
      break;
    case 'error':
      payload = jsonBytes({ code: msg.code });
      break;
  }
  const len = writeVarint(payload.length);
  const out = new Uint8Array(1 + len.length + payload.length);
  out[0] = CB_TYPE_BYTE[msg.type];
  out.set(len, 1);
  out.set(payload, 1 + len.length);
  return out;
}

export function decodeCb(frame: Uint8Array): CbMessage {
  if (frame.length < 2) throw new CbCodecError('truncated frame');
  const typeByte = frame[0];
  const { value: length, next } = readVarint(frame, 1);
  if (length > CB_MAX_PAYLOAD_BYTES) throw new CbCodecError('payload too large');
  if (next + length !== frame.length) throw new CbCodecError('length mismatch');
  const payload = frame.subarray(next);

  switch (typeByte) {
    case CB_TYPE_BYTE.snap: {
      const o = parseJson(payload);
      const vp = o.viewport as Record<string, unknown> | null;
      if (vp === null || typeof vp !== 'object') throw new CbCodecError('bad viewport');
      return {
        type: 'snap',
        seq: num(o.seq, 'seq', { int: true, min: 0 }),
        viewport: {
          w: num(vp.w, 'w', { min: 1 }),
          h: num(vp.h, 'h', { min: 1 }),
          dpr: num(vp.dpr, 'dpr', { min: 0.1 }),
        },
        events: arr(o.events, 'events'),
      };
    }
    case CB_TYPE_BYTE.mut: {
      const o = parseJson(payload);
      return {
        type: 'mut',
        seq: num(o.seq, 'seq', { int: true, min: 0 }),
        events: arr(o.events, 'events'),
      };
    }
    case CB_TYPE_BYTE.asset: {
      const { header, bytes } = splitBytes(payload);
      const url = optStr(header, 'url', 8192);
      const asset: CbMessage = { type: 'asset', hash: str(header.hash, 'hash', 128), mime: str(header.mime, 'mime', 128), bytes };
      if (url !== undefined) asset.url = url;
      return asset;
    }
    case CB_TYPE_BYTE.canvas: {
      const { header, bytes } = splitBytes(payload);
      return {
        type: 'canvas',
        nodeId: num(header.nodeId, 'nodeId', { int: true, min: 0 }),
        w: num(header.w, 'w', { int: true, min: 1 }),
        h: num(header.h, 'h', { int: true, min: 1 }),
        seq: num(header.seq, 'seq', { int: true, min: 0 }),
        bytes,
      };
    }
    case CB_TYPE_BYTE.file: {
      const { header, bytes } = splitBytes(payload);
      return {
        type: 'file',
        id: str(header.id, 'id', 128),
        name: str(header.name, 'name', 512),
        mime: str(header.mime, 'mime', 128),
        size: num(header.size, 'size', { int: true, min: 0 }),
        offset: num(header.offset, 'offset', { int: true, min: 0 }),
        bytes,
      };
    }
    case CB_TYPE_BYTE.input: {
      const o = parseJson(payload);
      const kind = str(o.kind, 'kind', 32);
      if (!INPUT_KINDS.has(kind)) throw new CbCodecError('bad kind');
      const input: CbInput = { kind: kind as CbInputKind };
      for (const k of ['x', 'y', 'button', 'buttons', 'mods', 'dx', 'dy'] as const) {
        const v = optNum(o, k);
        if (v !== undefined) input[k] = v;
      }
      for (const [k, max] of [['key', 64], ['code', 64], ['text', 4096]] as const) {
        const v = optStr(o, k, max);
        if (v !== undefined) input[k] = v;
      }
      return { type: 'input', input };
    }
    case CB_TYPE_BYTE.cursor:
    case CB_TYPE_BYTE.ping: {
      const o = parseJson(payload);
      return {
        type: typeByte === CB_TYPE_BYTE.cursor ? 'cursor' : 'ping',
        x: num(o.x, 'x'),
        y: num(o.y, 'y'),
      };
    }
    case CB_TYPE_BYTE.resync: {
      const o = parseJson(payload);
      return { type: 'resync', lastSeq: num(o.lastSeq, 'lastSeq', { int: true, min: 0 }) };
    }
    case CB_TYPE_BYTE.error: {
      const o = parseJson(payload);
      if (o.code !== 'snapshot-too-large') throw new CbCodecError('bad code');
      return { type: 'error', code: o.code };
    }
    default:
      throw new CbCodecError('unknown type');
  }
}

function fragmentFrame(id: number, index: number, count: number, slice: Uint8Array): Uint8Array {
  const head = [...writeVarint(id), ...writeVarint(index), ...writeVarint(count)];
  const payload = new Uint8Array(head.length + slice.length);
  payload.set(head, 0);
  payload.set(slice, head.length);
  const len = writeVarint(payload.length);
  const out = new Uint8Array(1 + len.length + payload.length);
  out[0] = CB_FRAGMENT_TYPE_BYTE;
  out.set(len, 1);
  out.set(payload, 1 + len.length);
  return out;
}

/** Encodes messages into session frames, fragmenting any that exceed CB_MAX_FRAME_BYTES. */
export class CbSender {
  private nextId = 1;

  encode(msg: CbMessage): Uint8Array[] {
    const whole = encodeCb(msg);
    if (whole.length <= CB_MAX_FRAME_BYTES) return [whole];
    const id = this.nextId;
    this.nextId = this.nextId >= 0x0fffffff ? 1 : this.nextId + 1;
    const count = Math.ceil(whole.length / CB_FRAGMENT_BYTES);
    const frames: Uint8Array[] = [];
    for (let i = 0; i < count; i++) {
      frames.push(fragmentFrame(id, i, count, whole.subarray(i * CB_FRAGMENT_BYTES, (i + 1) * CB_FRAGMENT_BYTES)));
    }
    return frames;
  }
}

interface Assembly {
  count: number;
  parts: (Uint8Array | undefined)[];
  have: number;
  bytes: number;
  touchedAt: number;
}

export interface CbReceiverLimits {
  /** Partial messages held at once. */
  maxOpen?: number;
  /** Largest reassembled message. */
  maxPayloadBytes?: number;
}

/** Decodes session frames; returns null while a fragmented message is still incomplete. */
export class CbReceiver {
  private readonly open = new Map<number, Assembly>();
  private readonly maxOpen: number;
  private readonly maxPayloadBytes: number;

  constructor(limits: CbReceiverLimits = {}) {
    this.maxOpen = limits.maxOpen ?? CB_MAX_OPEN_ASSEMBLIES;
    this.maxPayloadBytes = limits.maxPayloadBytes ?? CB_MAX_PAYLOAD_BYTES;
  }

  push(frame: Uint8Array): CbMessage | null {
    if (frame.length < 2 || frame[0] !== CB_FRAGMENT_TYPE_BYTE) return decodeCb(frame);
    const now = Date.now();
    for (const [key, held] of this.open) if (now - held.touchedAt > CB_ASSEMBLY_IDLE_MS) this.open.delete(key);
    const { value: length, next } = readVarint(frame, 1);
    if (next + length !== frame.length) throw new CbCodecError('length mismatch');
    const id = readVarint(frame, next);
    const index = readVarint(frame, id.next);
    const count = readVarint(frame, index.next);
    if (count.value < 2 || count.value > CB_MAX_FRAGMENTS || index.value >= count.value) {
      throw new CbCodecError('bad fragment');
    }
    let asm = this.open.get(id.value);
    if (!asm || asm.count !== count.value) {
      asm = { count: count.value, parts: new Array<Uint8Array | undefined>(count.value), have: 0, bytes: 0, touchedAt: now };
      this.open.delete(id.value);
      this.open.set(id.value, asm);
      while (this.open.size > this.maxOpen) {
        const oldest = this.open.keys().next().value as number;
        this.open.delete(oldest);
      }
    }
    if (asm.parts[index.value]) throw new CbCodecError('duplicate fragment');
    asm.parts[index.value] = frame.slice(count.next);
    asm.have += 1;
    asm.touchedAt = now;
    asm.bytes += frame.length - count.next;
    if (asm.bytes > this.maxPayloadBytes + 64) {
      this.open.delete(id.value);
      throw new CbCodecError('payload too large');
    }
    if (asm.have < asm.count) return null;
    this.open.delete(id.value);
    const total = asm.bytes;
    const whole = new Uint8Array(total);
    let at = 0;
    for (const part of asm.parts) {
      whole.set(part!, at);
      at += part!.length;
    }
    return decodeCb(whole);
  }

  reset(): void {
    this.open.clear();
  }
}
