import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useHomeInputs } from './useHomeInputs';

const api = vi.hoisted(() => ({
  apps: vi.fn(), temps: vi.fn(), tempApps: vi.fn(), guard: vi.fn(), sessions: vi.fn(), service: vi.fn(), boot: vi.fn(), system: vi.fn(), smart: vi.fn(),
}));
vi.mock('../../../api/monitoringHistoryApps', () => ({ fetchMonitoringHistoryApps: api.apps }));
vi.mock('../../../api/diagnostics', () => ({ fetchDiagnosticsTemperatures: api.temps, fetchDiagnosticsSystem: api.system, fetchDiagnosticsSmart: api.smart }));
vi.mock('../../../api/homeInsights', () => ({ fetchTemperatureApps: api.tempApps, fetchSystemBoot: api.boot }));
vi.mock('../../../api/cooling', () => ({ fetchGuard: api.guard }));
vi.mock('../../../api/fps', () => ({ fetchFpsSessionsInRange: api.sessions }));
vi.mock('../../../api/service', () => ({ fetchService: api.service }));

const system = { supported: true, pnpProblems: [], counts30d: { whea: 0, bugchecks: 0, dirtyShutdowns: 0, diskErrors: 0, tdrs: 0, appCrashes: 0 } };

beforeEach(() => {
  for (const f of Object.values(api)) f.mockReset();
  api.apps.mockResolvedValue({ data: { supported: true, apps: [{ name: 'Chrome', avg: 5, max: 9, points: [] }] }, mocked: false, unsupported: false });
  api.temps.mockResolvedValue({ data: { supported: true, bucketMinutes: 5, retentionDays: 30, series: [], episodes: [] }, mocked: false });
  api.tempApps.mockResolvedValue({ supported: true, bucketMinutes: 5, buckets: [] });
  api.guard.mockResolvedValue(null);
  api.sessions.mockResolvedValue({ sessions: [] });
  api.service.mockImplementation(async (path: string) => (path.includes('/day/') ? { date: 'd', totalMs: 0, pickups: 0, apps: [], hourlyMs: [] } : []));
  api.boot.mockResolvedValue({ bootId: '1000' });
  api.system.mockResolvedValue({ data: system, mocked: false });
  api.smart.mockResolvedValue({ data: { supported: true, drives: [] }, mocked: false });
});

describe('useHomeInputs', () => {
  it('fetches every source once and never polls', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { result } = renderHook(() => useHomeInputs(true));
      await waitFor(() => expect(result.current.bootId).toBe('1000'));
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(api.apps).toHaveBeenCalledTimes(1);
      expect(api.temps).toHaveBeenCalledTimes(1);
      expect(api.tempApps).toHaveBeenCalledTimes(1);
      expect(api.sessions).toHaveBeenCalledTimes(1);
      expect(api.service.mock.calls.filter(c => String(c[0]).includes('/day/'))).toHaveLength(7);
      expect(api.service.mock.calls.filter(c => String(c[0]).includes('/range?'))).toHaveLength(1);
      expect(result.current.apps).toEqual([{ name: 'Chrome', avg: 5, max: 9, points: [] }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('drops sample data and a failed source, keeping the rest', async () => {
    api.apps.mockResolvedValue({ data: { supported: true, apps: [{ name: 'Sample', avg: 5, max: 9, points: [] }] }, mocked: true, unsupported: false });
    api.temps.mockResolvedValue({ data: { supported: true, bucketMinutes: 5, retentionDays: 30, series: [], episodes: [] }, mocked: true });
    api.system.mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() => useHomeInputs(true));
    await waitFor(() => expect(result.current.bootId).toBe('1000'));
    expect(result.current.apps).toBeNull();
    expect(result.current.temps).toBeNull();
    expect(result.current.system).toBeNull();
    expect(result.current.smart).toEqual({ supported: true, drives: [] });
  });

  it('fetches nothing while the service is offline', () => {
    renderHook(() => useHomeInputs(false));
    expect(api.apps).not.toHaveBeenCalled();
    expect(api.service).not.toHaveBeenCalled();
  });
});
