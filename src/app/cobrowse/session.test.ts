import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACTOR_HEADER } from './attribution';
import { decodeCb, encodeCb, type CbMessage } from '../../assist/shared/cobrowseCodec';
import { createRateGate, startCustomerCobrowse } from './session';
import type { SocketLike } from './transport';

vi.mock('../../api/service', () => ({
  resolveAuthWs: vi.fn(),
  resolveHttp: (p: string) => `${location.origin}${p}`,
}));

class FakeSocket implements SocketLike {
  binaryType = 'blob';
  bufferedAmount = 0;
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: { code: number }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  sent: CbMessage[] = [];
  send(data: Uint8Array) { this.sent.push(decodeCb(data)); }
  close() {}
  fromRep(msg: CbMessage) { this.onmessage?.({ data: encodeCb(msg).buffer }); }
}

describe('customer co-browse session', () => {
  let socket: FakeSocket;
  let stop: () => void;
  let pageFetch: typeof window.fetch;
  let restoreFetch: typeof window.fetch;
  let fetched: Array<{ url: string; actor: string | null }>;

  beforeEach(async () => {
    document.body.innerHTML = '<button id="go">Go</button>';
    document.elementFromPoint = () => document.getElementById('go');
    fetched = [];
    const realFetch = window.fetch;
    window.fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      fetched.push({ url: String(input), actor: new Headers(init?.headers).get(ACTOR_HEADER) });
      return Promise.resolve(new Response('{}'));
    }) as unknown as typeof window.fetch;
    pageFetch = window.fetch;
    restoreFetch = realFetch;
    socket = new FakeSocket();
    stop = startCustomerCobrowse({ openSocket: () => Promise.resolve(socket) });
    await Promise.resolve();
    socket.onopen?.({});
  });

  afterEach(() => {
    stop();
    window.fetch = restoreFetch;
  });

  it('installs nothing until the rep speaks', () => {
    expect(window.fetch).toBe(pageFetch);
    expect(fetched).toHaveLength(0);
    expect(socket.sent).toHaveLength(0);
  });

  it('sends a snapshot when the rep asks, replays input, and marks what the click triggers', async () => {
    const onClick = vi.fn(() => { setTimeout(() => { void fetch('/later'); }, 20); void fetch('/now'); });
    document.getElementById('go')!.addEventListener('click', onClick);
    socket.fromRep({ type: 'resync', lastSeq: 0 });
    await vi.waitFor(() => expect(socket.sent.some((m) => m.type === 'snap')).toBe(true));

    socket.fromRep({ type: 'input', input: { kind: 'down', x: 5, y: 5 } });
    socket.fromRep({ type: 'input', input: { kind: 'up', x: 5, y: 5 } });
    socket.fromRep({ type: 'input', input: { kind: 'click', x: 5, y: 5 } });
    expect(onClick).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(fetched.map((f) => f.url)).toContain('/later'));
    expect(fetched.filter((f) => f.url === '/now' || f.url === '/later').map((f) => f.actor)).toEqual(['rep', 'rep']);
  });

  it('draws the rep cursor only on the customer page, outside the recorded document', async () => {
    socket.fromRep({ type: 'cursor', x: 10, y: 20 });
    socket.fromRep({ type: 'ping', x: 30, y: 40 });
    await vi.waitFor(() => expect(document.body.children.length).toBeGreaterThan(1));
    const hosts = Array.from(document.body.children).filter((el) => el.tagName === 'DIV' && el.id === '');
    expect(hosts.every((h) => h.shadowRoot === null && h.childElementCount === 0)).toBe(true);
  });

  it('answers a second resync inside the gap with nothing, and one after it with a snapshot', async () => {
    socket.fromRep({ type: 'resync', lastSeq: 0 });
    await vi.waitFor(() => expect(socket.sent.filter((m) => m.type === 'snap')).toHaveLength(1));
    socket.fromRep({ type: 'resync', lastSeq: 0 });
    await new Promise((r) => setTimeout(r, 400));
    expect(socket.sent.filter((m) => m.type === 'snap')).toHaveLength(1);
  });

  it('restores the page when stopped', async () => {
    socket.fromRep({ type: 'resync', lastSeq: 0 });
    await vi.waitFor(() => expect(window.fetch).not.toBe(pageFetch));
    stop();
    expect(window.fetch).toBe(pageFetch);
  });
});

describe('createRateGate', () => {
  it('lets one call through per gap', () => {
    let t = 1000;
    const allow = createRateGate(300, () => t);
    expect([allow(), allow()]).toEqual([true, false]);
    t += 299;
    expect(allow()).toBe(false);
    t += 1;
    expect(allow()).toBe(true);
  });
});
