import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setWingmanScanning, wingmanAskFinished, wingmanAskStarted } from '../lib/wingmanActivity';
import { addSeenKeys, clearSeenKeys } from '../lib/wingmanSeen';
import { FIXTURE_FINDINGS } from '../components/views/WingmanPage/scan/scanFixtures';

const h = vi.hoisted(() => ({
  access: { status: 'loading' } as unknown,
  scan: { kind: 'loading' } as unknown,
  pageExists: true,
  refresh: vi.fn(),
}));
vi.mock('../lib/appBilling', () => ({ useAppBilling: () => ({ access: h.access }) }));
vi.mock('../components/views/WingmanPage/scan/useScanFindings', () => ({ useScanFindings: () => ({ load: h.scan, refresh: h.refresh }) }));
const status = vi.hoisted(() => ({ running: false, unavailable: false, calls: 0 }));
vi.mock('../api/wingmanScan', () => ({ fetchScanStatus: async () => { status.calls += 1; return status.unavailable ? { running: false, unavailable: true } : { running: status.running }; } }));
vi.mock('./sidebarApps', () => ({ getSidebarAppMeta: () => (h.pageExists ? { icon: null, i18nKey: 'wingman.title' } : null) }));

import { useWingmanFooter } from './useWingmanFooter';

const on = (features: string[], used?: number) => ({ status: 'on', me: { features, wingmanCloud: used === undefined ? null : { usedPercent: used, resetsAt: null, exhausted: false } } });

beforeEach(() => {
  h.access = on(['wingman_cloud'], 41.6);
  h.scan = { kind: 'ok', data: { ...FIXTURE_FINDINGS, items: [...FIXTURE_FINDINGS.items, ...[1, 2, 3].map(n => ({ ...FIXTURE_FINDINGS.items[6], key: `n${n}`, flagged: true }))] } };
  h.pageExists = true;
  h.refresh.mockReset();
  clearSeenKeys();
});

describe('useWingmanFooter', () => {
  it('shows for an account with the Wingman Pro feature, with the unreviewed count', () => {
    const { result } = renderHook(() => useWingmanFooter(true, false));
    expect(result.current).toEqual({ show: true, working: false, badge: 3 });
  });

  it('counts only findings the service says are unseen', () => {
    const items = FIXTURE_FINDINGS.items;
    h.scan = { kind: 'ok', data: { ...FIXTURE_FINDINGS, items: [...items, ...['u1', 'u2'].map(key => ({ ...items[6], key, flagged: true, isNew: true, unseen: true })), { ...items[6], key: 's1', flagged: true, isNew: true, unseen: false }] } };
    expect(renderHook(() => useWingmanFooter(true, false)).result.current.badge).toBe(2);
  });

  it('drops the badge as soon as the page reports what it showed, without leaving the page', () => {
    h.scan = { kind: 'ok', data: { ...FIXTURE_FINDINGS, items: [...FIXTURE_FINDINGS.items, ...['u1', 'u2'].map(key => ({ ...FIXTURE_FINDINGS.items[6], key, flagged: true, isNew: true, unseen: true }))] } };
    const { result } = renderHook(() => useWingmanFooter(true, true));
    expect(result.current.badge).toBe(2);
    act(() => addSeenKeys(['u1']));
    expect(result.current.badge).toBe(1);
    act(() => addSeenKeys(['u2']));
    expect(result.current.badge).toBe(0);
  });

  it('stays off without the feature, while billing loads, or when billing is off', () => {
    for (const access of [on(['other']), { status: 'loading' }, { status: 'off' }]) {
      h.access = access;
      expect(renderHook(() => useWingmanFooter(true, false)).result.current.show).toBe(false);
    }
  });

  it('stays off in a build with no Wingman page', () => {
    h.pageExists = false;
    expect(renderHook(() => useWingmanFooter(true, false)).result.current.show).toBe(false);
  });

  it('has no badge when Scan is unavailable or unread, ', () => {
    h.access = on(['wingman_cloud']);
    h.scan = { kind: 'unavailable' };
    expect(renderHook(() => useWingmanFooter(true, false)).result.current).toEqual({ show: true, working: false, badge: 0 });
  });

  it('is working while a chat reply or widget build is in flight, and while a scan runs, and idle otherwise', () => {
    const { result } = renderHook(() => useWingmanFooter(true, false));
    expect(result.current.working).toBe(false);
    act(() => wingmanAskStarted());
    expect(result.current.working).toBe(true);
    act(() => wingmanAskFinished());
    expect(result.current.working).toBe(false);
    act(() => setWingmanScanning(true));
    expect(result.current.working).toBe(true);
    act(() => setWingmanScanning(false));
    expect(result.current.working).toBe(false);
  });

  it('follows the scan status by itself, on any page, so a scan the Scan tab no longer watches ends the spinner', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      status.running = true;
      const { result } = renderHook(() => useWingmanFooter(true, true));
      await vi.advanceTimersByTimeAsync(100);
      expect(result.current.working).toBe(true);
      status.running = false;
      await vi.advanceTimersByTimeAsync(5500);
      expect(result.current.working).toBe(false);
    } finally {
      vi.useRealTimers();
      status.running = false;
    }
  });

  it('polls slowly when idle, quickly while a scan runs, and stops for good when Scan is unavailable', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      status.calls = 0;
      status.running = false;
      renderHook(() => useWingmanFooter(true, false));
      await vi.advanceTimersByTimeAsync(30_000);
      expect(status.calls).toBeLessThanOrEqual(2);
      status.calls = 0;
      status.running = true;
      act(() => setWingmanScanning(true));
      await vi.advanceTimersByTimeAsync(30_000);
      expect(status.calls).toBeGreaterThanOrEqual(5);
      status.unavailable = true;
      await vi.advanceTimersByTimeAsync(12_000);
      status.calls = 0;
      await vi.advanceTimersByTimeAsync(120_000);
      expect(status.calls).toBe(0);
    } finally {
      vi.useRealTimers();
      status.unavailable = false;
      status.running = false;
      act(() => setWingmanScanning(false));
    }
  });

  it('does not poll while the window is hidden and reads again when it comes back', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const visibility = vi.spyOn(document, 'visibilityState', 'get');
    try {
      visibility.mockReturnValue('hidden');
      status.calls = 0;
      renderHook(() => useWingmanFooter(true, false));
      await vi.advanceTimersByTimeAsync(130_000);
      expect(status.calls).toBe(0);
      visibility.mockReturnValue('visible');
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(100);
      expect(status.calls).toBe(1);
    } finally {
      visibility.mockRestore();
      vi.useRealTimers();
    }
  });

  it('reads the findings again when the user leaves the Wingman page', () => {
    const { rerender } = renderHook(({ active }) => useWingmanFooter(true, active), { initialProps: { active: true } });
    h.refresh.mockReset();
    rerender({ active: false });
    expect(h.refresh).toHaveBeenCalled();
  });

  it('reads the findings while a clean-up runs, so the quick poll ends when the job does', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      h.scan = { kind: 'ok', data: { ...FIXTURE_FINDINGS, activeCleanupJobId: 'j1' } };
      const { rerender } = renderHook(() => useWingmanFooter(true, true));
      await vi.advanceTimersByTimeAsync(100);
      const before = status.calls;
      h.refresh.mockClear();
      await vi.advanceTimersByTimeAsync(5200);
      expect(h.refresh).toHaveBeenCalled();
      expect(status.calls).toBeGreaterThan(before);
      // The job is over: the next reads are the slow ones, with no findings read and no 5 s cadence.
      h.scan = { kind: 'ok', data: { ...FIXTURE_FINDINGS, activeCleanupJobId: undefined } };
      rerender();
      await vi.advanceTimersByTimeAsync(100);
      h.refresh.mockClear();
      const calls = status.calls;
      await vi.advanceTimersByTimeAsync(30_000);
      expect(h.refresh).not.toHaveBeenCalled();
      expect(status.calls).toBe(calls);
    } finally {
      vi.useRealTimers();
    }
  });
});
