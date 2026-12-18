import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CbMessage } from '../../assist/shared/cobrowseCodec';
import { createCanvasSampler, hookAnimationFrames, OTHER_FPS, PRIMARY_FPS, type GrabbedFrame } from './canvasSampler';

function makeCanvas(width: number, height: number, ids: Map<HTMLCanvasElement, number>, id: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, right: width, bottom: height, width, height, x: 0, y: 0, toJSON() {} });
  document.body.append(canvas);
  ids.set(canvas, id);
  return canvas;
}

describe('canvas sampler', () => {
  let clock = 0;
  let sent: Array<Extract<CbMessage, { type: 'canvas' }>>;
  const ids = new Map<HTMLCanvasElement, number>();

  beforeEach(() => {
    document.body.innerHTML = '';
    ids.clear();
    clock = 0;
    sent = [];
    document.elementFromPoint = () => null;
  });

  const frame = (empty = false): GrabbedFrame => ({ w: 100, h: 50, empty, encode: () => Promise.resolve(new Uint8Array([1, 2, 3])) });

  const run = async (ms: number, sampler: ReturnType<typeof createCanvasSampler>, step = 16) => {
    for (let t = 0; t < ms; t += step) {
      clock += step;
      sampler.tick();
      await Promise.resolve();
    }
  };

  const build = (grab: (c: HTMLCanvasElement) => GrabbedFrame | null) => createCanvasSampler({
    now: () => clock,
    send: (m) => { if (m.type === 'canvas') sent.push(m); },
    canSend: () => true,
    nodeIdOf: (c) => ids.get(c) ?? -1,
    grab: (c) => grab(c),
    pointer: () => null,
  });

  it('keeps the largest canvas at the primary cap and the others at the secondary cap', async () => {
    const big = makeCanvas(800, 600, ids, 1);
    makeCanvas(100, 100, ids, 2);
    makeCanvas(120, 90, ids, 3);
    expect(big).toBeTruthy();
    const sampler = build(() => frame());
    await run(3000, sampler);
    const count = (id: number) => sent.filter((m) => m.nodeId === id).length;
    expect(count(1)).toBeLessThanOrEqual(PRIMARY_FPS * 3 + 1);
    expect(count(1)).toBeGreaterThan(OTHER_FPS * 3);
    expect(count(2)).toBeLessThanOrEqual(OTHER_FPS * 3 + 1);
    expect(count(3)).toBeLessThanOrEqual(OTHER_FPS * 3 + 1);
    expect(count(2)).toBeGreaterThan(0);
  });

  it('samples an announced canvas at its draw and leaves it out of the generic ticks', async () => {
    const canvas = makeCanvas(800, 600, ids, 1);
    const grabs: string[] = [];
    const sampler = build(() => { grabs.push('grab'); return frame(); });
    clock = 1000;
    sampler.drawn(canvas);
    expect(grabs).toHaveLength(1);
    await run(500, sampler);
    expect(grabs).toHaveLength(1);
    clock += 200;
    sampler.drawn(canvas);
    expect(grabs).toHaveLength(2);
  });

  describe('a draw that cannot go out at once', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    const advance = async (ms: number) => {
      clock += ms;
      await vi.advanceTimersByTimeAsync(ms);
    };

    it('sends the latest skipped draw on a trailing timer', async () => {
      const canvas = makeCanvas(800, 600, ids, 1);
      let version = 0;
      const sampler = build(() => { version += 1; const v = version; return { ...frame(), w: 100 + v }; });
      clock = 1000;
      sampler.drawn(canvas);
      await advance(1);
      sampler.drawn(canvas);
      sampler.drawn(canvas);
      await advance(500);
      expect(sent.map((m) => m.w)).toEqual([101, 103]);
    });

    it('holds a draw made before the recorder knows the canvas and sends it once known', async () => {
      const canvas = makeCanvas(800, 600, ids, 1);
      ids.delete(canvas);
      const sampler = build(() => frame());
      clock = 1000;
      sampler.drawn(canvas);
      await advance(200);
      expect(sent).toHaveLength(0);
      ids.set(canvas, 7);
      await advance(500);
      expect(sent.map((m) => m.nodeId)).toEqual([7]);
    });

    it('holds a draw whose read came back empty instead of dropping it', async () => {
      const canvas = makeCanvas(800, 600, ids, 1);
      const sampler = build(() => frame(true));
      clock = 1000;
      sampler.drawn(canvas);
      expect(sent).toHaveLength(0);
      await advance(500);
      expect(sent).toHaveLength(1);
    });

    it('never copies a masked canvas and sends nothing after destroy', async () => {
      const masked = makeCanvas(100, 100, ids, 1);
      const wrap = document.createElement('div');
      wrap.setAttribute('data-assist-mask', '');
      document.body.append(wrap);
      wrap.append(masked);
      const open = makeCanvas(100, 100, ids, 2);
      const grab = vi.fn(() => frame(true));
      const sampler = build(grab);
      clock = 1000;
      sampler.drawn(masked);
      expect(grab).not.toHaveBeenCalled();
      sampler.drawn(open);
      sampler.destroy();
      await advance(1000);
      expect(sent).toHaveLength(0);
    });
  });

  it('skips canvases that are offscreen, hidden, masked or unknown to the recorder', async () => {
    const off = makeCanvas(100, 100, ids, 1);
    off.getBoundingClientRect = () => ({ left: 0, top: -500, right: 100, bottom: -400, width: 100, height: 100, x: 0, y: -500, toJSON() {} });
    const masked = makeCanvas(100, 100, ids, 2);
    const wrap = document.createElement('div');
    wrap.setAttribute('data-assist-mask', '');
    document.body.append(wrap);
    wrap.append(masked);
    makeCanvas(100, 100, new Map(), 3);
    const sampler = build(() => frame());
    await run(1000, sampler);
    expect(sent).toHaveLength(0);
  });

  it('retries a canvas that reads empty and sends it once it has drawn', async () => {
    makeCanvas(300, 200, ids, 1);
    let calls = 0;
    const sampler = build(() => frame(++calls < 3));
    await run(400, sampler);
    expect(calls).toBeGreaterThanOrEqual(3);
    expect(sent.length).toBeGreaterThan(0);
  });

  it('sends a canvas that stays empty after a few reads, since it may just be sparse', async () => {
    makeCanvas(300, 200, ids, 1);
    const sampler = build(() => frame(true));
    await run(1000, sampler);
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.length).toBeLessThanOrEqual(PRIMARY_FPS);
  });

  it('does not start a new frame for a canvas whose last one is still encoding', async () => {
    makeCanvas(300, 200, ids, 1);
    let started = 0;
    const sampler = build(() => { started += 1; return { w: 1, h: 1, empty: false, encode: () => new Promise(() => {}) }; });
    await run(1000, sampler);
    expect(started).toBe(1);
  });

  it('numbers frames increasing and stops after destroy', async () => {
    makeCanvas(300, 200, ids, 1);
    const sampler = build(() => frame());
    await run(500, sampler);
    const seqs = sent.map((m) => m.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    const count = sent.length;
    sampler.destroy();
    await run(500, sampler);
    expect(sent).toHaveLength(count);
  });
});

describe('animation frame hook', () => {
  let originalRaf: typeof window.requestAnimationFrame;
  beforeEach(() => { originalRaf = window.requestAnimationFrame; });
  afterEach(() => { window.requestAnimationFrame = originalRaf; });

  it('runs the sampler right after each frame callback and restores the original on stop', () => {
    const order: string[] = [];
    window.requestAnimationFrame = ((cb: FrameRequestCallback) => { cb(0); return 1; }) as typeof window.requestAnimationFrame;
    const stub = window.requestAnimationFrame;
    const undo = hookAnimationFrames(() => order.push('sample'));
    window.requestAnimationFrame(() => order.push('draw'));
    expect(order).toEqual(['draw', 'sample']);
    undo();
    expect(window.requestAnimationFrame).toBe(stub);
  });

  it('samples even when the page callback throws', () => {
    window.requestAnimationFrame = ((cb: FrameRequestCallback) => { try { cb(0); } catch { /* the page's own error */ } return 1; }) as typeof window.requestAnimationFrame;
    const onFrame = vi.fn();
    const undo = hookAnimationFrames(onFrame);
    window.requestAnimationFrame(() => { throw new Error('boom'); });
    expect(onFrame).toHaveBeenCalledTimes(1);
    undo();
  });
});
