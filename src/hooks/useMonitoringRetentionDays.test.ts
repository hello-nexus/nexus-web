import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setActiveTransport } from '../api/service';

// The retention cache and the shared in-flight request are module state, so
// each test loads a fresh copy of the hook and the API module.
async function load() {
  vi.resetModules();
  const { setActiveTransport: setTransport } = await import('../api/service');
  setTransport('lan');
  return import('./useMonitoringRetentionDays');
}

const okResponse = (body: unknown, status = 200) =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;

beforeEach(() => {
  localStorage.setItem('nexus_token', 'test-token');
  setActiveTransport('lan');
});

afterEach(() => {
  vi.unstubAllGlobals();
  setActiveTransport(null);
});

describe('useMonitoringRetention', () => {
  it('starts at the legacy 7 days, unsettled, and takes the retention the service reports', async () => {
    const body = { supported: true, retentionDays: 90, stepSeconds: 1, series: [] };
    const fetchMock = vi.fn(async () => okResponse(body));
    vi.stubGlobal('fetch', fetchMock);
    const { useMonitoringRetention } = await load();
    const { result } = renderHook(() => useMonitoringRetention());
    expect(result.current).toEqual({ days: 7, settled: false });
    await waitFor(() => expect(result.current).toEqual({ days: 90, settled: true }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('settles on the legacy 7 days when the route is missing (404)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => okResponse(null, 404)));
    const { useMonitoringRetention } = await load();
    const { result } = renderHook(() => useMonitoringRetention());
    await waitFor(() => expect(result.current.settled).toBe(true));
    expect(result.current.days).toBe(7);
  });

  it('settles on the legacy 7 days when the request fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network down'); }));
    const { useMonitoringRetention } = await load();
    const { result } = renderHook(() => useMonitoringRetention());
    await waitFor(() => expect(result.current.settled).toBe(true));
    expect(result.current.days).toBe(7);
  });

  it('keeps 7 days when the response carries no retentionDays', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => okResponse({ supported: true, stepSeconds: 1, series: [] })));
    const { useMonitoringRetention } = await load();
    const { result } = renderHook(() => useMonitoringRetention());
    await waitFor(() => expect(result.current.settled).toBe(true));
    expect(result.current.days).toBe(7);
  });

  it('shares one request between two mounts at once', async () => {
    const body = { supported: true, retentionDays: 30, stepSeconds: 1, series: [] };
    const fetchMock = vi.fn(async () => okResponse(body));
    vi.stubGlobal('fetch', fetchMock);
    const { useMonitoringRetention } = await load();
    const a = renderHook(() => useMonitoringRetention());
    const b = renderHook(() => useMonitoringRetention());
    await waitFor(() => expect(a.result.current.days).toBe(30));
    await waitFor(() => expect(b.result.current.days).toBe(30));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('starts settled from a retention an earlier response already cached', async () => {
    const body = { supported: true, retentionDays: 365, stepSeconds: 1, series: [] };
    vi.stubGlobal('fetch', vi.fn(async () => okResponse(body)));
    const { useMonitoringRetention } = await load();
    const first = renderHook(() => useMonitoringRetention());
    await waitFor(() => expect(first.result.current.days).toBe(365));
    const second = renderHook(() => useMonitoringRetention());
    expect(second.result.current).toEqual({ days: 365, settled: true });
  });
});
