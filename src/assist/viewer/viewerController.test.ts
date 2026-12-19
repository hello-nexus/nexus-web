// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CbSender, type CbMessage } from '../shared/cobrowseCodec';
import type { CobrowseTransport } from '../shared/cobrowseTransport';

vi.mock('./replayHost', () => ({
  ReplayHost: class {
    applySnap() {}
    applyMut() {}
    assetArrived() {}
    setCanvasFrame() {}
    destroy() {}
  },
}));

import { ViewerController } from './viewerController';

function fakeTransport() {
  let frame: (b: Uint8Array<ArrayBuffer>) => void = () => {};
  let suspend: () => void = () => {};
  let resume: () => void = () => {};
  let sent = 0;
  const transport: CobrowseTransport = {
    sessionId: 's', brandId: 'b', brandName: 'Brand',
    sendFrame: () => { sent += 1; return Promise.resolve(); },
    onFrame: (l) => { frame = l; return () => {}; },
    onResume: (l) => { resume = l; return () => {}; },
    onSuspend: (l) => { suspend = l; return () => {}; },
    endSession: () => Promise.resolve(),
    clock: () => null,
  };
  return {
    transport,
    sentCount: () => sent,
    push: (msg: CbMessage) => { for (const f of new CbSender().encode(msg)) frame(f.slice() as Uint8Array<ArrayBuffer>); },
    suspend: () => suspend(),
    resume: () => resume(),
  };
}

const file = (id: string, offset: number, size: number, n: number): CbMessage => ({
  type: 'file', id, name: 'a.zip', mime: 'application/zip', size, offset, bytes: new Uint8Array(n),
});

describe('ViewerController', () => {
  let done: Array<{ name: string }>;
  let refused: number;
  let reconnecting: boolean[];
  let controller: ViewerController;
  let t: ReturnType<typeof fakeTransport>;

  beforeEach(() => {
    vi.useFakeTimers();
    done = [];
    refused = 0;
    reconnecting = [];
    t = fakeTransport();
    controller = new ViewerController(t.transport, {} as HTMLElement, {
      onViewport: () => {}, onWaiting: () => {}, onFile: (f) => done.push(f), onFileRefused: () => { refused += 1; }, onReconnecting: (r) => reconnecting.push(r),
    });
  });
  afterEach(() => { controller.dispose(); vi.useRealTimers(); });

  it('drops a file nobody asked for, and takes one right after the rep clicked', () => {
    t.push(file('f1', 0, 4, 4));
    expect(done).toHaveLength(0);
    controller.sendInput({ kind: 'click', x: 1, y: 1 });
    t.push(file('f2', 0, 4, 4));
    expect(done).toHaveLength(1);
    t.push(file('f3', 0, 4, 4));
    expect(done).toHaveLength(1);
  });

  it('reports a refused file type once per click and takes none of it', () => {
    t.push({ ...file('f0', 0, 4, 4), name: 'report.html' } as CbMessage);
    expect(refused).toBe(0);
    controller.sendInput({ kind: 'click', x: 1, y: 1 });
    t.push({ ...file('f1', 0, 8, 4), name: 'report.html' } as CbMessage);
    t.push({ ...file('f1', 4, 8, 4), name: 'report.html' } as CbMessage);
    expect(refused).toBe(1);
    expect(done).toHaveLength(0);
  });

  it('drops a file that arrives long after the click', () => {
    controller.sendInput({ kind: 'click', x: 1, y: 1 });
    vi.advanceTimersByTime(11_000);
    t.push(file('f1', 0, 4, 4));
    expect(done).toHaveLength(0);
  });

  it('refuses a file over 64 MB', () => {
    controller.sendInput({ kind: 'click', x: 1, y: 1 });
    t.push(file('big', 0, 64 * 1024 * 1024 + 1, 4));
    expect(done).toHaveLength(0);
  });

  it('sends nothing while the live leg is down and reports the state both ways', () => {
    const before = t.sentCount();
    t.suspend();
    controller.sendInput({ kind: 'move', x: 1, y: 1 });
    expect(t.sentCount()).toBe(before);
    expect(reconnecting).toEqual([true]);
    t.resume();
    expect(reconnecting).toEqual([true, false]);
  });

  it('stops re-asking for a snapshot after the customer reports one too large, until the session resumes', () => {
    const tooLarge: boolean[] = [];
    controller.dispose();
    t = fakeTransport();
    controller = new ViewerController(t.transport, {} as HTMLElement, {
      onViewport: () => {}, onWaiting: () => {}, onFile: () => {}, onFileRefused: () => {}, onReconnecting: () => {}, onTooLarge: (v) => tooLarge.push(v),
    });
    t.push({ type: 'error', code: 'snapshot-too-large' });
    const before = t.sentCount();
    vi.advanceTimersByTime(10_000);
    expect(t.sentCount()).toBe(before);
    expect(tooLarge).toEqual([true]);
    t.resume();
    expect(tooLarge).toEqual([true, false]);
    expect(t.sentCount()).toBeGreaterThan(before);
  });

  it('applies a snapshot larger than the old 8 MB cap', () => {
    const applied: number[] = [];
    controller.dispose();
    t = fakeTransport();
    controller = new ViewerController(t.transport, {} as HTMLElement, {
      onViewport: () => {}, onWaiting: (w) => applied.push(w ? 1 : 0), onFile: () => {}, onFileRefused: () => {}, onReconnecting: () => {},
    });
    t.push({ type: 'snap', seq: 1, viewport: { w: 1, h: 1, dpr: 1 }, events: ['x'.repeat(9 * 1024 * 1024)] });
    expect(applied.at(-1)).toBe(0);
  });
});
