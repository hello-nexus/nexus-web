import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FIXTURE_FINDINGS } from './scanFixtures';
import { READ_TIMEOUT_MS, getScanLoad, refreshScanFindings, resetScanFindingsStore, subscribeReadFailure } from './scanFindingsStore';
import { useScanFindings } from './useScanFindings';

const api = vi.hoisted(() => ({ fetchScanFindings: vi.fn(), fetchScanStatus: vi.fn(), runScan: vi.fn() }));
vi.mock('../../../../api/wingmanScan', () => api);

const ok = { kind: 'ok', data: FIXTURE_FINDINGS };
const settle = () => act(async () => { for (let n = 0; n < 10; n += 1) await Promise.resolve(); });

beforeEach(() => { api.fetchScanFindings.mockReset(); resetScanFindingsStore(); });

describe('scan findings store', () => {
  it('keeps the last good copy for every surface when a later read fails', async () => {
    api.fetchScanFindings.mockResolvedValueOnce(ok);
    const home = renderHook(() => useScanFindings(true));
    const footer = renderHook(() => useScanFindings(false));
    await settle();
    expect(home.result.current.load.kind).toBe('ok');
    api.fetchScanFindings.mockResolvedValueOnce({ kind: 'failed' });
    await act(async () => { await footer.result.current.refresh(); });
    expect(home.result.current.load.kind).toBe('ok');
    expect(footer.result.current.load.kind).toBe('ok');
  });

  it('shows the failure when there is no data yet', async () => {
    api.fetchScanFindings.mockResolvedValueOnce({ kind: 'failed' });
    const { result } = renderHook(() => useScanFindings(true));
    await settle();
    expect(result.current.load.kind).toBe('failed');
  });

  it('answers concurrent background reads with one request, and a read after a write with a new one', async () => {
    let release: (v: unknown) => void = () => undefined;
    api.fetchScanFindings.mockReturnValue(new Promise(r => { release = r; }));
    const a = refreshScanFindings();
    const b = refreshScanFindings();
    expect(api.fetchScanFindings).toHaveBeenCalledTimes(1);
    const c = refreshScanFindings(true);
    expect(api.fetchScanFindings).toHaveBeenCalledTimes(2);
    release(ok);
    await Promise.all([a, b, c]);
  });

  it('abandons a read that never answers, so the next trigger reads again', async () => {
    vi.useFakeTimers();
    try {
      api.fetchScanFindings.mockReturnValue(new Promise(() => undefined));
      const first = refreshScanFindings();
      await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS + 10);
      await first;
      api.fetchScanFindings.mockResolvedValue(ok);
      await refreshScanFindings();
      expect(api.fetchScanFindings).toHaveBeenCalledTimes(2);
      expect(getScanLoad().kind).toBe('ok');
    } finally {
      vi.useRealTimers();
    }
  });

  it('tells listeners when a read after a write failed, and keeps the data; a background failure stays quiet', async () => {
    api.fetchScanFindings.mockResolvedValueOnce(ok);
    await refreshScanFindings();
    const seen = vi.fn();
    const off = subscribeReadFailure(seen);
    api.fetchScanFindings.mockResolvedValueOnce({ kind: 'failed' });
    await refreshScanFindings();
    expect(seen).not.toHaveBeenCalled();
    api.fetchScanFindings.mockResolvedValueOnce({ kind: 'failed' });
    await refreshScanFindings(true);
    expect(seen).toHaveBeenCalledTimes(1);
    expect(getScanLoad().kind).toBe('ok');
    off();
  });

  it('applies a slow successful read even when a newer read failed first', async () => {
    let slow: (v: unknown) => void = () => undefined;
    const newer = { kind: 'ok', data: { ...FIXTURE_FINDINGS, lastScanUtcMs: 111 } };
    api.fetchScanFindings.mockReturnValueOnce(new Promise(r => { slow = r; }));
    const older = refreshScanFindings();
    api.fetchScanFindings.mockResolvedValueOnce({ kind: 'failed' });
    await refreshScanFindings(true);
    slow(newer);
    await older;
    const load = getScanLoad();
    expect(load.kind === 'ok' && load.data.lastScanUtcMs).toBe(111);
  });

  it('does not let an older success overwrite a newer success that was already applied', async () => {
    let slow: (v: unknown) => void = () => undefined;
    api.fetchScanFindings.mockReturnValueOnce(new Promise(r => { slow = r; }));
    const older = refreshScanFindings();
    api.fetchScanFindings.mockResolvedValueOnce({ kind: 'ok', data: { ...FIXTURE_FINDINGS, lastScanUtcMs: 222 } });
    await refreshScanFindings(true);
    slow({ kind: 'ok', data: { ...FIXTURE_FINDINGS, lastScanUtcMs: 1 } });
    await older;
    const load = getScanLoad();
    expect(load.kind === 'ok' && load.data.lastScanUtcMs).toBe(222);
  });
});
