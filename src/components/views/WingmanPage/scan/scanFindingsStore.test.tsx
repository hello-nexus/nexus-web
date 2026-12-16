import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FIXTURE_FINDINGS } from './scanFixtures';
import { refreshScanFindings, resetScanFindingsStore } from './scanFindingsStore';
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
});
