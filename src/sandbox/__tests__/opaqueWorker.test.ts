// Opaque-origin sandboxed worker bridge tests (audit H6):
// Verifies the worker is hosted in a hidden `<iframe sandbox="allow-scripts" src="/sandbox.html">`
// with NO `allow-same-origin`, receives its boot payload + MessagePort on load,
// forwards messages and sandbox errors, and tears down cleanly on terminate().

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSandboxWorker, SANDBOX_IFRAME_PATH } from '../opaqueWorker';

type PortListener = (ev: { data: unknown }) => void;

class FakePort {
  listeners: PortListener[] = [];
  posted: Array<{ data: unknown; transfer: unknown[] }> = [];
  started = false;
  closed = false;
  peer?: FakePort;
  addEventListener(type: string, cb: PortListener) {
    if (type === 'message') this.listeners.push(cb);
  }
  start() { this.started = true; }
  close() { this.closed = true; }
  postMessage(data: unknown, transfer: unknown[] = []) {
    this.posted.push({ data, transfer });
  }
  receive(data: unknown) {
    for (const cb of [...this.listeners]) cb({ data });
  }
}

class FakeMessageChannel {
  static last: FakeMessageChannel;
  port1 = new FakePort();
  port2 = new FakePort();
  constructor() {
    this.port1.peer = this.port2;
    this.port2.peer = this.port1;
    FakeMessageChannel.last = this;
  }
}

beforeEach(() => {
  vi.stubGlobal('MessageChannel', FakeMessageChannel);
  document.body.innerHTML = '';
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('createSandboxWorker (H6 opaque-origin isolation)', () => {
  it('mounts a hidden sandboxed iframe with allow-scripts only (no allow-same-origin)', () => {
    const w = createSandboxWorker({
      name: 'sdk:com.test.app',
      bootPrefix: '/* boot */',
      modules: [new Blob(['export {}'], { type: 'text/javascript' })],
      errorMsgType: 'nexus.error',
    });

    const iframe = document.querySelector('iframe');
    expect(iframe).not.toBeNull();
    expect(iframe?.getAttribute('sandbox')).toBe('allow-scripts');
    expect(iframe?.getAttribute('sandbox')).not.toContain('allow-same-origin');
    expect(iframe?.getAttribute('src')).toBe(SANDBOX_IFRAME_PATH);
    expect(iframe?.getAttribute('aria-hidden')).toBe('true');

    w.terminate();
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('posts nexus.sandbox.boot with controlPort to the iframe once loaded', async () => {
    const mod = new Blob(['export default 1;'], { type: 'text/javascript' });
    const w = createSandboxWorker({
      name: 'sdk:com.test.app',
      bootPrefix: '// prefix',
      modules: [mod],
      errorMsgType: 'nexus.error',
    });

    const iframe = document.querySelector('iframe')!;
    const postSpy = vi.fn();
    Object.defineProperty(iframe, 'contentWindow', {
      value: { postMessage: postSpy },
      configurable: true,
    });

    iframe.dispatchEvent(new Event('load'));
    await Promise.resolve();
    await Promise.resolve();

    expect(postSpy).toHaveBeenCalledTimes(1);
    const [payload, targetOrigin, transfer] = postSpy.mock.calls[0];
    expect(targetOrigin).toBe('*');
    expect(payload).toMatchObject({
      type: 'nexus.sandbox.boot',
      name: 'sdk:com.test.app',
      bootPrefix: '// prefix',
      errorMsgType: 'nexus.error',
    });
    expect(payload.modules).toEqual([mod]);
    expect(transfer).toEqual([FakeMessageChannel.last.port2]);

    w.terminate();
  });

  it('routes worker messages and __nexusSandboxError envelopes to listeners', () => {
    const w = createSandboxWorker({
      name: 'sdk:com.test.app',
      bootPrefix: '',
      modules: [],
      errorMsgType: 'nexus.error',
    });

    const msgs: unknown[] = [];
    const errs: unknown[] = [];
    w.addEventListener('message', (ev) => msgs.push(ev.data));
    w.addEventListener('error', (ev) => errs.push(ev));

    FakeMessageChannel.last.port1.receive({ __nexusSandboxMsg: { type: 'nexus.pong' } });
    // Spoofed __nexusSandboxError inside a worker message stays a regular message, never an error event.
    FakeMessageChannel.last.port1.receive({ __nexusSandboxMsg: { __nexusSandboxError: { message: 'spoofed' } } });
    FakeMessageChannel.last.port1.receive({
      __nexusSandboxError: { message: 'boom', filename: 'blob:null/x', lineno: 3 },
    });

    expect(msgs).toEqual([
      { type: 'nexus.pong' },
      { __nexusSandboxError: { message: 'spoofed' } },
    ]);
    expect(errs).toEqual([{ message: 'boom', filename: 'blob:null/x', lineno: 3 }]);

    w.postMessage({ type: 'nexus.ping' });
    expect(FakeMessageChannel.last.port1.posted).toContainEqual({
      data: { type: 'nexus.ping' },
      transfer: [],
    });

    w.terminate();
    expect(FakeMessageChannel.last.port1.closed).toBe(true);
    expect(FakeMessageChannel.last.port2.closed).toBe(true);
  });

  it('does not boot if terminated before iframe load completes', async () => {
    const w = createSandboxWorker({
      name: 'sdk:com.test.app',
      bootPrefix: '',
      modules: [],
      errorMsgType: 'nexus.error',
    });
    const iframe = document.querySelector('iframe')!;
    const postSpy = vi.fn();
    Object.defineProperty(iframe, 'contentWindow', {
      value: { postMessage: postSpy },
      configurable: true,
    });

    w.terminate();
    iframe.dispatchEvent(new Event('load'));
    await Promise.resolve();
    await Promise.resolve();

    expect(postSpy).not.toHaveBeenCalled();
  });

  describe('with a canvas host', () => {
    const create = (canvasHost: HTMLElement) => createSandboxWorker({
      name: 'canvas:com.test.app', bootPrefix: '', modules: [], errorMsgType: 'error', canvasHost,
    });
    const load = async (iframe: HTMLIFrameElement) => {
      iframe.dispatchEvent(new Event('load'));
      await Promise.resolve();
      await Promise.resolve();
    };

    it('shows the frame inside the host and asks it for a canvas of its own', async () => {
      const host = document.createElement('div');
      document.body.appendChild(host);
      const w = create(host);
      const iframe = host.querySelector('iframe')!;
      expect(iframe.getAttribute('sandbox')).toBe('allow-scripts');
      expect(iframe.style.display).toBe('block');
      expect(iframe.style.pointerEvents).toBe('none');
      const postSpy = vi.fn();
      Object.defineProperty(iframe, 'contentWindow', { value: { postMessage: postSpy }, configurable: true });
      await load(iframe);
      expect(postSpy.mock.calls[0][0]).toMatchObject({ type: 'nexus.sandbox.boot', canvas: true });

      w.postWithFrameCanvas({ type: 'init' });
      expect(FakeMessageChannel.last.port1.posted).toContainEqual({ data: { __nexusSandboxCmd: 'canvas', message: { type: 'init' } }, transfer: [] });
      w.terminate();
      expect(host.querySelector('iframe')).toBeNull();
    });

    it('reports a reload of the shown frame, which ended its worker', async () => {
      const host = document.createElement('div');
      document.body.appendChild(host);
      const w = create(host);
      const errs: unknown[] = [];
      w.addEventListener('error', (ev) => errs.push(ev));
      const iframe = host.querySelector('iframe')!;
      Object.defineProperty(iframe, 'contentWindow', { value: { postMessage: vi.fn() }, configurable: true });
      await load(iframe);
      expect(errs).toEqual([]);
      await load(iframe);
      expect(errs).toEqual([{ message: 'sandbox frame reloaded', reloaded: true }]);
      w.terminate();
    });
  });

  it('a hidden frame boots without a canvas and ignores a second load', async () => {
    const w = createSandboxWorker({ name: 'sdk:com.test.app', bootPrefix: '', modules: [], errorMsgType: 'nexus.error' });
    const errs: unknown[] = [];
    w.addEventListener('error', (ev) => errs.push(ev));
    const iframe = document.querySelector('iframe')!;
    const postSpy = vi.fn();
    Object.defineProperty(iframe, 'contentWindow', { value: { postMessage: postSpy }, configurable: true });
    iframe.dispatchEvent(new Event('load'));
    await Promise.resolve();
    await Promise.resolve();
    iframe.dispatchEvent(new Event('load'));
    expect(postSpy.mock.calls[0][0]).toMatchObject({ canvas: false });
    expect(errs).toEqual([]);
    w.terminate();
  });
});
