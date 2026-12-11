import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectPoseStream } from './poseTransport';

class FakeSocket {
  static all: FakeSocket[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  closed = false;
  constructor(readonly url: string) { FakeSocket.all.push(this); }
  close() { this.closed = true; }
}
class FakeSource {
  static all: FakeSource[] = [];
  onmessage: ((e: { data: unknown }) => void) | null = null;
  closed = false;
  constructor(readonly url: string) { FakeSource.all.push(this); }
  close() { this.closed = true; }
}

const deps = (csp: boolean) => ({
  createSocket: (url: string) => new FakeSocket(url) as unknown as WebSocket,
  createEventSource: (url: string) => new FakeSource(url) as unknown as EventSource,
  pageHasCsp: async () => csp,
});
const frame = JSON.stringify({ seq: 1, ts: 1, q: [0, 0, 0, 1] });

describe('connectPoseStream', () => {
  beforeEach(() => { FakeSocket.all = []; FakeSource.all = []; vi.useFakeTimers(); });
  afterEach(() => vi.useRealTimers());

  it('reads frames from the WebSocket', () => {
    const got: unknown[] = [];
    connectPoseStream(f => got.push(f.q), deps(true));
    const ws = FakeSocket.all[0];
    expect(ws.url).toBe('ws://127.0.0.1:47902/pose');
    ws.onopen?.();
    ws.onmessage?.({ data: frame });
    ws.onmessage?.({ data: 'garbage' });
    expect(got).toEqual([[0, 0, 0, 1]]);
  });

  it('reconnects the WebSocket after it drops', () => {
    connectPoseStream(() => {}, deps(true));
    FakeSocket.all[0].onopen?.();
    FakeSocket.all[0].onclose?.();
    vi.advanceTimersByTime(1600);
    expect(FakeSocket.all).toHaveLength(2);
  });

  it('backs off between failed attempts and starts over after a successful open', async () => {
    connectPoseStream(() => {}, deps(true));
    FakeSocket.all[0].onclose?.();
    await vi.advanceTimersByTimeAsync(1500);
    expect(FakeSocket.all).toHaveLength(2);
    FakeSocket.all[1].onclose?.();
    await vi.advanceTimersByTimeAsync(1500);
    expect(FakeSocket.all).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1500);
    expect(FakeSocket.all).toHaveLength(3);
    FakeSocket.all[2].onopen?.();
    FakeSocket.all[2].onclose?.();
    await vi.advanceTimersByTimeAsync(1500);
    expect(FakeSocket.all).toHaveLength(4);
  });

  it('caps the wait at thirty seconds', async () => {
    connectPoseStream(() => {}, deps(true));
    for (let i = 0; i < 12; i++) {
      FakeSocket.all[FakeSocket.all.length - 1].onclose?.();
      await vi.advanceTimersByTimeAsync(30000);
    }
    expect(FakeSocket.all).toHaveLength(13);
  });

  it('under a CSP never falls back to SSE, and keeps retrying the WebSocket', async () => {
    connectPoseStream(() => {}, deps(true));
    FakeSocket.all[0].onclose?.();
    await vi.advanceTimersByTimeAsync(1600);
    expect(FakeSource.all).toHaveLength(0);
    expect(FakeSocket.all).toHaveLength(2);
  });

  it('without a CSP falls back to SSE when the WebSocket never opens', async () => {
    const got: unknown[] = [];
    connectPoseStream(f => got.push(f.q), deps(false));
    FakeSocket.all[0].onclose?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(FakeSource.all[0]?.url).toBe('http://127.0.0.1:47901/pose-stream');
    FakeSource.all[0].onmessage?.({ data: frame });
    expect(got).toHaveLength(1);
  });

  it('stops everything when closed', async () => {
    const { stop } = connectPoseStream(() => {}, deps(true));
    const ws = FakeSocket.all[0];
    stop();
    expect(ws.closed).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(FakeSocket.all).toHaveLength(1);
  });
});
