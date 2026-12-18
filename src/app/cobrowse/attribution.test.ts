import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACTOR_HEADER, getInputSource, holdRepSave, markRepInput, saveActor, shouldRefuseRepRequest, startAttribution } from './attribution';

const own = new Set(['http://localhost:3000']);

describe('shouldRefuseRepRequest', () => {
  it('lets requests to the service through', () => {
    expect(shouldRefuseRepRequest(new URL('http://localhost:3000/x'), 'POST', own)).toBe(false);
  });

  it('refuses writes that leave the service', () => {
    expect(shouldRefuseRepRequest(new URL('https://cloud.example/anything'), 'POST', own)).toBe(true);
  });

  it('refuses reads of account, auth and billing routes but not other reads', () => {
    expect(shouldRefuseRepRequest(new URL('https://cloud.example/billing/portal'), 'GET', own)).toBe(true);
    expect(shouldRefuseRepRequest(new URL('https://cloud.example/auth/me'), 'GET', own)).toBe(true);
    expect(shouldRefuseRepRequest(new URL('https://cloud.example/benchmarks/leaderboard'), 'GET', own)).toBe(false);
  });
});

describe('request attribution', () => {
  const trusted = new WeakSet<Event>();
  let calls: Array<{ url: string; actor: string | null }>;
  let stop: () => void;
  let baseFetch: typeof window.fetch;

  beforeEach(() => {
    calls = [];
    baseFetch = window.fetch;
    window.fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), actor: new Headers(init?.headers).get(ACTOR_HEADER) });
      return Promise.resolve(new Response('{}'));
    }) as unknown as typeof window.fetch;
    stop = startAttribution({ isTrusted: (e) => trusted.has(e), refusalMessage: () => 'localized refusal' });
  });

  afterEach(() => {
    stop();
    window.fetch = baseFetch;
    vi.useRealTimers();
  });

  it('adds nothing before any rep input', async () => {
    await fetch('/a');
    expect(calls[0].actor).toBeNull();
  });

  it('marks fetches after rep input, including one fired from a timer later', async () => {
    vi.useFakeTimers();
    markRepInput();
    setTimeout(() => { void fetch('/delayed'); }, 500);
    await fetch('/now');
    vi.advanceTimersByTime(600);
    expect(calls.map((c) => c.actor)).toEqual(['rep', 'rep']);
  });

  it('stops marking at the customer\'s own trusted pointerdown', async () => {
    markRepInput();
    const down = new MouseEvent('pointerdown', { bubbles: true });
    trusted.add(down);
    document.body.dispatchEvent(down);
    expect(getInputSource()).toBe('customer');
    await fetch('/after');
    expect(calls[0].actor).toBeNull();
  });

  it('ignores untrusted input events, which is what replayed rep input is', async () => {
    markRepInput();
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'a' }));
    expect(getInputSource()).toBe('rep');
  });

  it('also stops at a trusted keydown', () => {
    markRepInput();
    const key = new KeyboardEvent('keydown', { bubbles: true, key: 'a' });
    trusted.add(key);
    document.body.dispatchEvent(key);
    expect(getInputSource()).toBe('customer');
  });

  it('refuses a rep-marked cross-origin write with a 403 and never sends it', async () => {
    markRepInput();
    const res = await fetch('https://cloud.example/billing/update', { method: 'POST' });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: true, msg: 'localized refusal' });
    expect(calls).toHaveLength(0);
  });

  it('refuses window.open for the rep', () => {
    markRepInput();
    expect(window.open('https://example.com')).toBeNull();
  });
});

describe('teardown', () => {
  it('restores fetch, window.open and the XHR methods and clears the mark', () => {
    const originals = { fetch: window.fetch, open: window.open, send: XMLHttpRequest.prototype.send };
    const stop = startAttribution();
    markRepInput();
    stop();
    expect(window.fetch).toBe(originals.fetch);
    expect(window.open).toBe(originals.open);
    expect(XMLHttpRequest.prototype.send).toBe(originals.send);
    expect(getInputSource()).toBe('customer');
  });
});

describe('xhr attribution', () => {
  it('adds the header to a same-origin rep request and fails a cross-origin write like a network error', async () => {
    const sent: Array<{ headers: Array<[string, string]>; aborted: boolean }> = [];
    const proto = XMLHttpRequest.prototype;
    const saved = { open: proto.open, send: proto.send, set: proto.setRequestHeader, abort: proto.abort };
    let current: { headers: Array<[string, string]>; aborted: boolean } | null = null;
    const events: string[] = [];
    proto.open = function open() { current = { headers: [], aborted: false }; sent.push(current); };
    proto.send = function send() {};
    proto.setRequestHeader = function set(name: string, value: string) { current?.headers.push([name, value]); };
    proto.abort = function abort() { if (current) current.aborted = true; };
    const stop = startAttribution();
    try {
      markRepInput();
      const local = new XMLHttpRequest();
      local.open('POST', '/local');
      local.send();
      expect(sent[0].headers).toEqual([[ACTOR_HEADER, 'rep']]);
      const remote = new XMLHttpRequest();
      remote.open('POST', 'https://cloud.example/x');
      remote.addEventListener('error', () => events.push('error'));
      remote.addEventListener('loadend', () => events.push('loadend'));
      remote.send();
      await Promise.resolve();
      expect(sent[1].headers).toEqual([]);
      expect(events).toEqual(['error', 'loadend']);
    } finally {
      stop();
      proto.open = saved.open;
      proto.send = saved.send;
      proto.setRequestHeader = saved.set;
      proto.abort = saved.abort;
    }
  });
});

describe('holdRepSave', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('marks saves as the rep until the held save settles', async () => {
    const stop = startAttribution({ isTrusted: () => false });
    let settle: () => void = () => {};
    holdRepSave(new Promise<void>(resolve => { settle = resolve; }));
    expect(saveActor()).toBe('rep');
    settle();
    await Promise.resolve();
    await Promise.resolve();
    expect(saveActor()).toBe('customer');
    stop();
  });

  it('stops marking after its bound when the service never answers', () => {
    vi.useFakeTimers();
    const stop = startAttribution({ isTrusted: () => false });
    holdRepSave(new Promise(() => {}));
    expect(saveActor()).toBe('rep');
    vi.advanceTimersByTime(9_000);
    expect(saveActor()).toBe('rep');
    vi.advanceTimersByTime(1_000);
    expect(saveActor()).toBe('customer');
    stop();
  });

  it('ends every hold when the session ends', () => {
    const stop = startAttribution({ isTrusted: () => false });
    holdRepSave(new Promise(() => {}));
    holdRepSave(new Promise(() => {}));
    expect(saveActor()).toBe('rep');
    stop();
    expect(saveActor()).toBe('customer');
    expect(saveActor('rep')).toBe('rep');
  });
});
