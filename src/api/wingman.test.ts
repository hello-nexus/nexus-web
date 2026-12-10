import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askWingman, cancelWingmanAsk, clearWingmanStream, enableWingmanWithAllPermissions, fetchWingmanStatus, fetchWingmanStream, postWingmanConfig, type WingmanExchange, type WingmanStatus } from './wingman';
import { setActiveTransport } from './service';

function jsonResponse(status: number, body: unknown): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as unknown as Response;
}

const STATUS: WingmanStatus = {
  available: true,
  busy: false,
  provider: 'anthropic',
  model: 'm1',
  effort: 'medium',
  providers: [{ id: 'anthropic', label: 'Anthropic', available: true, models: [{ id: 'm1', label: 'Model 1' }] }],
};

const EXCHANGE: WingmanExchange = {
  id: 'e1',
  ts: '2026-11-04T10:00:00Z',
  question: 'q',
  answer: 'a',
  provider: 'anthropic',
  model: 'm1',
  effort: 'medium',
  actions: [],
  usage: { inputTokens: 1, outputTokens: 2, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0.01 },
  error: null,
  durationMs: 10,
};

beforeEach(() => {
  localStorage.setItem('nexus_token', 'test-token');
  setActiveTransport('lan');
});

afterEach(() => {
  vi.unstubAllGlobals();
  setActiveTransport(null);
});

describe('wingman status and config', () => {
  it('GETs /wingman/status', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(200, STATUS));
    vi.stubGlobal('fetch', fetchMock);

    expect(await fetchWingmanStatus()).toEqual(STATUS);
    expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toContain('/wingman/status');
  });

  it('POSTs only the patched fields to /wingman/config and resolves the fresh status', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(200, STATUS));
    vi.stubGlobal('fetch', fetchMock);

    expect(await postWingmanConfig({ effort: 'high' })).toEqual(STATUS);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/wingman/config');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ effort: 'high' });
  });
});

describe('fetchWingmanStream', () => {
  it('sends limit alone for the first page', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(200, { exchanges: [EXCHANGE], hasMore: true }));
    vi.stubGlobal('fetch', fetchMock);

    expect(await fetchWingmanStream()).toEqual({ exchanges: [EXCHANGE], hasMore: true });
    expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toMatch(/\/wingman\/stream\?limit=50$/);
  });

  it('adds before for an older page', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(200, { exchanges: [], hasMore: false }));
    vi.stubGlobal('fetch', fetchMock);

    await fetchWingmanStream('e1', 20);
    const url = (fetchMock.mock.calls[0] as unknown as [string])[0];
    expect(url).toContain('limit=20');
    expect(url).toContain('before=e1');
  });
});

describe('cancelWingmanAsk', () => {
  it('POSTs the id of the ask to stop', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(200, { error: false, msg: '' }));
    vi.stubGlobal('fetch', fetchMock);

    expect(await cancelWingmanAsk('ask-7')).toBe(true);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/wingman/ask/cancel');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ askId: 'ask-7' });
  });

  it('is false when the service is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network down'); }));
    expect(await cancelWingmanAsk('ask-7')).toBe(false);
  });
});

describe('askWingman', () => {
  it('POSTs the text and resolves the exchange', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(200, { exchange: EXCHANGE }));
    vi.stubGlobal('fetch', fetchMock);

    expect(await askWingman('hello')).toEqual({ kind: 'ok', exchange: EXCHANGE });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/wingman/ask');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ text: 'hello' });
  });

  it('sends the ask id so the ask can be cancelled by name', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(200, { exchange: EXCHANGE }));
    vi.stubGlobal('fetch', fetchMock);

    await askWingman('hello', 'ask-7');
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual({ text: 'hello', askId: 'ask-7' });
  });

  it('maps a 409 to busy', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(409, { error: true, msg: 'busy' })));
    expect(await askWingman('hello')).toEqual({ kind: 'busy' });
  });

  it('maps a 409 with a reason to unavailable, with the reset time of a used-up allowance when the service sends it', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(409, { error: true, msg: 'x', reason: 'allowance_exhausted', resetsAt: '2027-01-10T00:00:00Z' })));
    expect(await askWingman('hello')).toEqual({ kind: 'unavailable', reason: 'allowance_exhausted', resetsAt: '2027-01-10T00:00:00Z' });
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(409, { error: true, msg: 'x', reason: 'not_entitled' })));
    expect(await askWingman('hello')).toEqual({ kind: 'unavailable', reason: 'not_entitled', resetsAt: null });
  });

  it('maps other failures and an unreachable service to error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(500, {})));
    expect(await askWingman('hello')).toEqual({ kind: 'error' });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network down'); }));
    expect(await askWingman('hello')).toEqual({ kind: 'error' });
  });
});

describe('clearWingmanStream', () => {
  it('DELETEs /wingman/stream and treats 204 as success', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 204 }) as unknown as Response);
    vi.stubGlobal('fetch', fetchMock);

    expect(await clearWingmanStream()).toBe(true);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/wingman/stream');
    expect(init.method).toBe('DELETE');
  });

  it('reports failure on a non-ok answer', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(500, {})));
    expect(await clearWingmanStream()).toBe(false);
  });
});

describe('enableWingmanWithAllPermissions', () => {
  it('POSTs /ai/config turning the switch on with all six permissions', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(200, {}));
    vi.stubGlobal('fetch', fetchMock);

    await enableWingmanWithAllPermissions();

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/ai/config');
    expect(JSON.parse(init.body as string)).toEqual({
      enabled: true,
      capabilities: { telemetry: true, cooling: true, lighting: true, profiles: true, devices: true, history: true },
    });
  });
});
