import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchPerfOverlay, patchPerfOverlay } from './perfOverlay';
import { setActiveTransport } from './service';

function jsonResponse(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body } as Response;
}

beforeEach(() => {
  localStorage.setItem('nexus_token', 'test-token');
  setActiveTransport('lan');
});

afterEach(() => {
  vi.unstubAllGlobals();
  setActiveTransport(null);
});

describe('perfOverlay api', () => {
  it('reads the state with a GET', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ supported: true }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await fetchPerfOverlay()).toEqual({ supported: true });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit | undefined];
    expect(url).toContain('/perf-overlay');
    expect(init?.method ?? 'GET').toBe('GET');
  });

  it('posts only the patched fields', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ enabled: true }));
    vi.stubGlobal('fetch', fetchMock);
    await patchPerfOverlay({ enabled: true, scalePercent: 150 });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/perf-overlay');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ enabled: true, scalePercent: 150 });
  });
});
