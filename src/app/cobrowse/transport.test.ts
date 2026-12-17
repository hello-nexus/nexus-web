import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CB_MAX_FRAME_BYTES, CbReceiver, CbSender, encodeCb, type CbMessage } from '../../assist/shared/cobrowseCodec';
import { openCobrowseTransport, type SocketLike } from './transport';

class FakeSocket implements SocketLike {
  binaryType = 'blob';
  bufferedAmount = 0;
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: { code: number }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  sent: CbMessage[] = [];
  closed = false;
  raw: Uint8Array[] = [];
  private readonly rx = new CbReceiver();
  send(data: Uint8Array) {
    this.raw.push(data);
    const msg = this.rx.push(data);
    if (msg) this.sent.push(msg);
  }
  close() { this.closed = true; }
}

const canvas = (nodeId: number, seq: number): CbMessage => ({ type: 'canvas', nodeId, w: 1, h: 1, seq, bytes: new Uint8Array([seq]) });
const flushPromises = () => Promise.resolve().then(() => Promise.resolve());

describe('cobrowse transport', () => {
  let sockets: FakeSocket[];
  let ended: ReturnType<typeof vi.fn>;
  let overflow: ReturnType<typeof vi.fn>;
  let received: CbMessage[];

  beforeEach(() => {
    vi.useFakeTimers();
    sockets = [];
    ended = vi.fn();
    overflow = vi.fn();
    received = [];
  });
  afterEach(() => vi.useRealTimers());

  const open = async () => {
    const t = openCobrowseTransport({
      openSocket: () => { const s = new FakeSocket(); sockets.push(s); return Promise.resolve(s); },
      onMessage: (m) => received.push(m),
      onEnded: ended,
      onOverflow: overflow,
    });
    await flushPromises();
    sockets.at(-1)!.onopen?.({});
    return t;
  };

  it('answers a snapshot over the codec limit with a too-large error instead of throwing', async () => {
    const t = await open();
    const huge = 'x'.repeat(16 * 1024 * 1024 + 1);
    expect(() => t.send({ type: 'snap', seq: 1, viewport: { w: 1, h: 1, dpr: 1 }, events: [huge] })).not.toThrow();
    await vi.advanceTimersByTimeAsync(100);
    expect(sockets[0].sent).toEqual([{ type: 'error', code: 'snapshot-too-large' }]);
  });

  it('holds frames until the socket opens, then sends them by priority', async () => {
    const t = openCobrowseTransport({ openSocket: () => { const s = new FakeSocket(); sockets.push(s); return Promise.resolve(s); }, onMessage: () => {}, onEnded: ended, onOverflow: overflow });
    await flushPromises();
    t.send({ type: 'asset', hash: 'h', mime: 'image/png', bytes: new Uint8Array([1]) });
    t.send(canvas(1, 0));
    t.send({ type: 'mut', seq: 1, events: [] });
    expect(sockets[0].sent).toHaveLength(0);
    sockets[0].onopen?.({});
    expect(sockets[0].sent.map((m) => m.type)).toEqual(['mut', 'canvas', 'asset']);
  });

  it('keeps only the newest queued canvas frame per canvas', async () => {
    const t = await open();
    sockets[0].bufferedAmount = 300 * 1024;
    t.send(canvas(1, 0));
    t.send(canvas(1, 1));
    t.send(canvas(2, 2));
    t.send(canvas(1, 3));
    sockets[0].bufferedAmount = 0;
    vi.advanceTimersByTime(100);
    expect(sockets[0].sent.map((m) => (m as { seq: number }).seq).sort()).toEqual([2, 3]);
  });

  it('lets the DOM stream through ahead of canvas and files when the socket is backed up', async () => {
    const t = await open();
    sockets[0].bufferedAmount = 300 * 1024;
    t.send(canvas(1, 0));
    t.send({ type: 'mut', seq: 1, events: [] });
    expect(sockets[0].sent.map((m) => m.type)).toEqual(['mut']);
    expect(t.canSendBulk()).toBe(false);
    sockets[0].bufferedAmount = 0;
    vi.advanceTimersByTime(100);
    expect(sockets[0].sent.map((m) => m.type)).toEqual(['mut', 'canvas']);
    expect(t.canSendBulk()).toBe(true);
  });

  it('drops queued updates when a snapshot supersedes them', async () => {
    const t = openCobrowseTransport({ openSocket: () => { const s = new FakeSocket(); sockets.push(s); return Promise.resolve(s); }, onMessage: () => {}, onEnded: ended, onOverflow: overflow });
    await flushPromises();
    t.send({ type: 'mut', seq: 1, events: [] });
    t.send({ type: 'snap', seq: 2, viewport: { w: 1, h: 1, dpr: 1 }, events: [] });
    sockets[0].onopen?.({});
    expect(sockets[0].sent.map((m) => m.type)).toEqual(['snap']);
  });

  it('splits a snapshot larger than one frame so every socket message fits the service cap', async () => {
    const t = await open();
    const snap: CbMessage = { type: 'snap', seq: 1, viewport: { w: 1, h: 1, dpr: 1 }, events: [{ pad: 'x'.repeat(600_000) }] };
    t.send(snap);
    const s = sockets[0];
    expect(s.raw.length).toBeGreaterThan(1);
    for (const frame of s.raw) expect(frame.length).toBeLessThanOrEqual(CB_MAX_FRAME_BYTES);
    expect(s.sent).toEqual([snap]);
  });

  it('skips canvas frames while the socket is backed up and keeps every ordered message', async () => {
    const t = await open();
    const s = sockets[0];
    s.bufferedAmount = 600 * 1024;
    t.send(canvas(1, 0));
    t.send({ type: 'mut', seq: 1, events: [] });
    t.send({ type: 'asset', hash: 'h', mime: 'image/png', bytes: new Uint8Array([1]) });
    t.send({ type: 'cursor', x: 1, y: 2 });
    expect(s.sent.map((m) => m.type)).toEqual(['mut', 'cursor']);
    s.bufferedAmount = 0;
    vi.advanceTimersByTime(100);
    expect(s.sent.map((m) => m.type)).toEqual(['mut', 'cursor', 'asset']);
    t.send(canvas(1, 1));
    expect(s.sent.at(-1)).toMatchObject({ type: 'canvas', seq: 1 });
  });

  it('refuses fragmented, oversized and rep-forbidden inbound messages', async () => {
    await open();
    const s = sockets[0];
    const big: CbMessage = { type: 'snap', seq: 2, viewport: { w: 1, h: 1, dpr: 1 }, events: [{ pad: 'y'.repeat(500_000) }] };
    for (const frame of new CbSender().encode(big)) s.onmessage?.({ data: frame.slice().buffer });
    s.onmessage?.({ data: encodeCb({ type: 'mut', seq: 1, events: [] }).buffer });
    s.onmessage?.({ data: encodeCb({ type: 'file', id: 'f', name: 'n', mime: 'a/b', size: 1, offset: 0, bytes: new Uint8Array([1]) }).buffer });
    expect(received).toEqual([]);
    const ok: CbMessage = { type: 'input', input: { kind: 'text', text: 'hi' } };
    s.onmessage?.({ data: encodeCb(ok).buffer });
    s.onmessage?.({ data: encodeCb({ type: 'resync', lastSeq: 1 }).buffer });
    expect(received).toEqual([ok, { type: 'resync', lastSeq: 1 }]);
  });

  it('decodes frames from the rep and ignores malformed ones', async () => {
    await open();
    const s = sockets[0];
    s.onmessage?.({ data: encodeCb({ type: 'cursor', x: 3, y: 4 }).buffer });
    s.onmessage?.({ data: new Uint8Array([99, 1, 0]).buffer });
    s.onmessage?.({ data: 'text' });
    expect(received).toEqual([{ type: 'cursor', x: 3, y: 4 }]);
  });

  it('reconnects after a network drop and ends for good on an application close code', async () => {
    await open();
    sockets[0].onclose?.({ code: 1006 });
    vi.advanceTimersByTime(600);
    await flushPromises();
    expect(sockets).toHaveLength(2);
    expect(ended).not.toHaveBeenCalled();
    sockets[1].onopen?.({});
    sockets[1].onclose?.({ code: 4001 });
    vi.advanceTimersByTime(60_000);
    await flushPromises();
    expect(sockets).toHaveLength(2);
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it('reconnects after a rep-overflow close (4005) instead of ending', async () => {
    await open();
    sockets[0].onclose?.({ code: 4005 });
    vi.advanceTimersByTime(600);
    await flushPromises();
    expect(sockets).toHaveLength(2);
    expect(ended).not.toHaveBeenCalled();
  });

  it('keeps reconnecting with capped backoff while the service stays unreachable', async () => {
    await open();
    sockets[0].onclose?.({ code: 1006 });
    for (let i = 0; i < 12; i++) {
      vi.advanceTimersByTime(8100);
      await flushPromises();
      sockets.at(-1)!.onclose?.({ code: 1006 });
    }
    expect(sockets.length).toBeGreaterThan(10);
    expect(ended).not.toHaveBeenCalled();
  });

  it('closes the socket and stops sending after close', async () => {
    const t = await open();
    t.close();
    expect(sockets[0].closed).toBe(true);
    t.send({ type: 'mut', seq: 1, events: [] });
    expect(sockets[0].sent).toHaveLength(0);
  });
});
