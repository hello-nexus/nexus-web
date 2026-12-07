import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setActiveTransport } from '../api/service';
import { useMonitoringRetentionDays } from './useMonitoringRetentionDays';

beforeEach(() => {
  localStorage.setItem('nexus_token', 'test-token');
  setActiveTransport('lan');
});

afterEach(() => {
  vi.unstubAllGlobals();
  setActiveTransport(null);
});

describe('useMonitoringRetentionDays', () => {
  it('starts at 7 days and takes the retention the service reports', async () => {
    const body = { supported: true, retentionDays: 90, stepSeconds: 1, series: [] };
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => body }) as unknown as Response);
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useMonitoringRetentionDays());
    expect(result.current).toBe(7);
    await waitFor(() => expect(result.current).toBe(90));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
