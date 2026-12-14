import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ScanFindingsResult } from '../../../../api/wingmanScan';
import { useScanFindings } from './useScanFindings';

const api = vi.hoisted(() => ({ fetchScanFindings: vi.fn(), fetchScanStatus: vi.fn(), runScan: vi.fn() }));
vi.mock('../../../../api/wingmanScan', () => api);

const result = (lastScanUtcMs: number): ScanFindingsResult => ({ kind: 'ok', data: { lastScanUtcMs, supported: true, items: [], changes: [], firstScan: { completedUtcMs: 0, reviewed: false }, reclaimed: { memMb: 0, diskMb: 0, startupItems: 0, sinceUtcMs: 0 } } });

describe('useScanFindings refresh', () => {
  it('ignores a read that left earlier but lands after a newer one', async () => {
    const pending: ((r: ScanFindingsResult) => void)[] = [];
    api.fetchScanFindings.mockImplementation(() => new Promise<ScanFindingsResult>(resolve => { pending.push(resolve); }));
    const { result: hook } = renderHook(() => useScanFindings(false));
    let first!: Promise<void>;
    let second!: Promise<void>;
    act(() => { first = hook.current.refresh(); second = hook.current.refresh(); });
    await act(async () => { pending[1](result(2)); await second; });
    await act(async () => { pending[0](result(1)); await first; });
    expect(hook.current.load).toMatchObject({ kind: 'ok', data: { lastScanUtcMs: 2 } });
  });
});
