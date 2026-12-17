// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  CB_MAX_PAYLOAD_BYTES,
  CB_TYPE_BYTE,
  CbCodecError,
  decodeCb,
  encodeCb,
  type CbMessage,
} from './cobrowseCodec';

const bytes = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 7) & 0xff);

const samples: CbMessage[] = [
  {
    type: 'snap',
    seq: 1,
    viewport: { w: 1280, h: 720, dpr: 1.5 },
    events: [{ type: 4, data: { href: 'x', width: 1280, height: 720 } }, { type: 2, data: {} }],
  },
  { type: 'mut', seq: 2, events: [{ type: 3, data: { source: 0 } }] },
  { type: 'asset', hash: 'abc123', mime: 'image/png', bytes: bytes(300) },
  { type: 'asset', hash: 'def456', mime: 'image/svg+xml', url: 'http://127.0.0.1:9400/a/b.svg', bytes: bytes(12) },
  { type: 'canvas', nodeId: 42, w: 320, h: 200, seq: 9, bytes: bytes(5000) },
  { type: 'file', id: 'f1', name: 'logs.zip', mime: 'application/zip', size: 70000, offset: 65536, bytes: bytes(10) },
  { type: 'input', input: { kind: 'down', x: 10, y: 20, button: 0, buttons: 1, mods: 3 } },
  { type: 'input', input: { kind: 'keydown', key: 'a', code: 'KeyA', mods: 0 } },
  { type: 'input', input: { kind: 'text', text: 'héllo' } },
  { type: 'input', input: { kind: 'wheel', x: 5, y: 6, dx: 0, dy: -120 } },
  { type: 'cursor', x: 1, y: 2 },
  { type: 'ping', x: 300, y: 400 },
  { type: 'resync', lastSeq: 17 },
];

describe('cobrowseCodec', () => {
  it.each(samples.map((s) => [s.type, s] as const))('round-trips %s', (_n, msg) => {
    expect(decodeCb(encodeCb(msg))).toEqual(msg);
  });

  it('puts the type byte first and a varint length second', () => {
    const frame = encodeCb({ type: 'resync', lastSeq: 1 });
    expect(frame[0]).toBe(CB_TYPE_BYTE.resync);
    expect(frame[1]).toBe(frame.length - 2);
  });

  it('uses a multi-byte length for large payloads', () => {
    const msg: CbMessage = { type: 'asset', hash: 'h', mime: 'm', bytes: bytes(200_000) };
    const frame = encodeCb(msg);
    expect(frame[1] & 0x80).toBe(0x80);
    expect(decodeCb(frame)).toEqual(msg);
  });

  it('rejects truncated, padded, and mismatched frames', () => {
    const frame = encodeCb({ type: 'cursor', x: 1, y: 2 });
    expect(() => decodeCb(frame.subarray(0, frame.length - 1))).toThrow(CbCodecError);
    expect(() => decodeCb(new Uint8Array([...frame, 0]))).toThrow(CbCodecError);
    expect(() => decodeCb(new Uint8Array([CB_TYPE_BYTE.cursor]))).toThrow(CbCodecError);
  });

  it('rejects an unknown type and an oversized length', () => {
    expect(() => decodeCb(new Uint8Array([99, 0]))).toThrow(CbCodecError);
    const big = new Uint8Array([CB_TYPE_BYTE.mut, 0x80, 0x80, 0x80, 0x80, 0x01]);
    expect(() => decodeCb(big)).toThrow(CbCodecError);
    expect(CB_MAX_PAYLOAD_BYTES).toBeGreaterThan(0);
  });

  it('rejects non-canonical lengths', () => {
    const frame = new Uint8Array([CB_TYPE_BYTE.resync, 0x80, 0x00]);
    expect(() => decodeCb(frame)).toThrow(CbCodecError);
  });

  it('rejects malformed payload fields', () => {
    const enc = new TextEncoder();
    const raw = (type: number, json: string) => {
      const p = enc.encode(json);
      return new Uint8Array([type, p.length, ...p]);
    };
    expect(() => decodeCb(raw(CB_TYPE_BYTE.cursor, '{"x":"1","y":2}'))).toThrow(CbCodecError);
    expect(() => decodeCb(raw(CB_TYPE_BYTE.input, '{"kind":"explode"}'))).toThrow(CbCodecError);
    expect(() => decodeCb(raw(CB_TYPE_BYTE.input, '{"kind":"move","x":null}'))).toThrow(CbCodecError);
    expect(() => decodeCb(raw(CB_TYPE_BYTE.mut, '{"seq":1,"events":{}}'))).toThrow(CbCodecError);
    expect(() => decodeCb(raw(CB_TYPE_BYTE.snap, '{"seq":1,"viewport":{"w":0,"h":1,"dpr":1},"events":[]}'))).toThrow(CbCodecError);
    expect(() => decodeCb(raw(CB_TYPE_BYTE.resync, '[1]'))).toThrow(CbCodecError);
    expect(() => decodeCb(raw(CB_TYPE_BYTE.resync, 'nope'))).toThrow(CbCodecError);
  });

  it('drops unknown input fields instead of passing them on', () => {
    const p = new TextEncoder().encode('{"kind":"move","x":1,"y":2,"evil":"x"}');
    const out = decodeCb(new Uint8Array([CB_TYPE_BYTE.input, p.length, ...p]));
    expect(out).toEqual({ type: 'input', input: { kind: 'move', x: 1, y: 2 } });
  });
});
