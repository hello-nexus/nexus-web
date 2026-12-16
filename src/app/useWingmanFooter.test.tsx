import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setWingmanScanning, wingmanAskFinished, wingmanAskStarted } from '../lib/wingmanActivity';
import { addOptimisticSeen, refreshScanFindings, resetScanFindingsStore } from '../components/views/WingmanPage/scan/scanFindingsStore';
import { FIXTURE_FINDINGS } from '../components/views/WingmanPage/scan/scanFixtures';

const h = vi.hoisted(() => ({
  access: { status: 'loading' } as unknown,
  scan: { kind: 'loading' } as unknown,
  pageExists: true,
}));
vi.mock('../lib/appBilling', () => ({ useAppBilling: () => ({ access: h.access }) }));
const reads = vi.hoisted(() => ({ count: 0 }));
const slow = vi.hoisted(() => ({ next: null as Promise<unknown> | null }));
const status = vi.hoisted(() => ({ running: false, unavailable: false, calls: 0 }));
vi.mock('../api/wingmanScan', () => ({ fetchScanFindings: async () => { reads.count += 1; if (slow.next) { const p = slow.next; slow.next = null; return p; } return h.scan; }, fetchScanStatus: async () => { status.calls += 1; return status.unavailable ? { running: false, unavailable: true } : { running: status.running }; } }));
vi.mock('./sidebarApps', () => ({ getSidebarAppMeta: () => (h.pageExists ? { icon: null, i18nKey: 'wingman.title' } : null) }));

import { useWingmanFooter } from './useWingmanFooter';

const on = (features: string[], used?: number) => ({ status: 'on', me: { features, wingmanCloud: used === undefined ? null : { usedPercent: used, resetsAt: null, exhausted: false } } });

beforeEach(() => {
  h.access = on(['wingman_cloud'], 41.6);
  h.scan = { kind: 'ok', data: { ...FIXTURE_FINDINGS, items: [...FIXTURE_FINDINGS.items, ...[1, 2, 3].map(n => ({ ...FIXTURE_FINDINGS.items[6], key: `n${n}`, flagged: true }))] } };
  h.pageExists = true;
  reads.count = 0;
  slow.next = null;
  resetScanFindingsStore();
});

// The footer reads the shared findings on mount; let that read land before asserting on the badge.
const settle = () => act(async () => { for (let n = 0; n < 30; n += 1) await Promise.resolve(); });
const item = (key: string, over: Record<string, unknown> = {}) => ({ ...FIXTURE_FINDINGS.items[6], key, flagged: true, isNew: true, unseen: true, ...over });

describe('useWingmanFooter', () => {
  it('shows for an account with the Wingman Pro feature, with the unreviewed count', async () => {
    const { result } = renderHook(() => useWingmanFooter(true, false));
    await settle();
    expect(result.current).toEqual({ show: true, working: false, badge: 3, badgeTracked: false });
  });

  it('counts only findings the service says are unseen', async () => {
    h.scan = { kind: 'ok', data: { ...FIXTURE_FINDINGS, items: [...FIXTURE_FINDINGS.items, item('u1'), item('u2'), item('s1', { unseen: false })] } };
    const { result } = renderHook(() => useWingmanFooter(true, false));
    await settle();
    expect(result.current.badge).toBe(2);
  });

  it('drops the badge as soon as the page reports what it showed, without leaving the page', async () => {
    h.scan = { kind: 'ok', data: { ...FIXTURE_FINDINGS, items: [...FIXTURE_FINDINGS.items, item('u1'), item('u2')] } };
    const { result } = renderHook(() => useWingmanFooter(true, true));
    await settle();
    expect(result.current.badge).toBe(2);
    act(() => addOptimisticSeen(['u1']));
    expect(result.current.badge).toBe(1);
    act(() => addOptimisticSeen(['u2']));
    expect(result.current.badge).toBe(0);
  });

  it('follows a refresh made by another surface, so a stale footer copy cannot keep the badge up', async () => {
    h.scan = { kind: 'ok', data: { ...FIXTURE_FINDINGS, items: [...FIXTURE_FINDINGS.items, item('u1'), item('u2')] } };
    const { result } = renderHook(() => useWingmanFooter(true, true));
    await settle();
    expect(result.current.badge).toBe(2);
    // Home reads the shared store; one of the items is gone by then.
    h.scan = { kind: 'ok', data: { ...FIXTURE_FINDINGS, items: [...FIXTURE_FINDINGS.items, item('u1')] } };
    await act(async () => { await refreshScanFindings(); });
    expect(result.current.badge).toBe(1);
  });

  it('makes one findings read when the Wingman page opens, not one per trigger', async () => {
    renderHook(() => useWingmanFooter(true, true));
    await settle();
    expect(reads.count).toBe(1);
  });

  it('shows without the feature, while billing loads, or when billing is off, with no badge and no scan reads', async () => {
    h.scan = { kind: 'ok', data: { ...FIXTURE_FINDINGS, items: [...FIXTURE_FINDINGS.items, item('u1'), item('u2')] } };
    for (const access of [on(['other']), { status: 'loading' }, { status: 'off' }]) {
      h.access = access;
      reads.count = 0;
      status.calls = 0;
      const { result, unmount } = renderHook(() => useWingmanFooter(true, true));
      await settle();
      expect(result.current).toEqual({ show: true, working: false, badge: 0, badgeTracked: false });
      expect(reads.count).toBe(0);
      expect(status.calls).toBe(0);
      unmount();
    }
  });

  it('shows no badge from findings another surface already loaded when the account has no Wingman Pro', async () => {
    h.access = on(['other']);
    h.scan = { kind: 'ok', data: { ...FIXTURE_FINDINGS, items: [...FIXTURE_FINDINGS.items, item('u1')] } };
    await act(async () => { await refreshScanFindings(); });
    const { result } = renderHook(() => useWingmanFooter(true, false));
    await settle();
    expect(result.current.badge).toBe(0);
  });

  it('stays off in a build with no Wingman page', () => {
    h.pageExists = false;
    expect(renderHook(() => useWingmanFooter(true, false)).result.current.show).toBe(false);
  });

  it('has no badge when Scan is unavailable or unread', async () => {
    h.access = on(['wingman_cloud']);
    h.scan = { kind: 'unavailable' };
    const { result } = renderHook(() => useWingmanFooter(true, false));
    await settle();
    expect(result.current).toEqual({ show: true, working: false, badge: 0, badgeTracked: false });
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

  it('reads the findings again when the user leaves the Wingman page, and when it opens', async () => {
    const { rerender } = renderHook(({ active }) => useWingmanFooter(true, active), { initialProps: { active: false } });
    await settle();
    reads.count = 0;
    rerender({ active: true });
    await settle();
    expect(reads.count).toBe(1);
    rerender({ active: false });
    await settle();
    expect(reads.count).toBe(2);
  });

  it('raises the badge when a scan finishes while the user is on another page', async () => {
    h.scan = { kind: 'ok', data: FIXTURE_FINDINGS };
    const { result } = renderHook(() => useWingmanFooter(true, false));
    await settle();
    expect(result.current.badge).toBe(0);
    // The scan finds something; the footer's own poll reports it over, and that edge is what reads the findings.
    h.scan = { kind: 'ok', data: { ...FIXTURE_FINDINGS, items: [...FIXTURE_FINDINGS.items, item('found')] } };
    act(() => setWingmanScanning(true));
    await settle();
    act(() => setWingmanScanning(false));
    await settle();
    expect(result.current.badge).toBe(1);
  });

  it('applies post-scan data even when a footer read was already in flight as the scan finished', async () => {
    h.scan = { kind: 'ok', data: FIXTURE_FINDINGS };
    const { result } = renderHook(() => useWingmanFooter(true, false));
    await settle();
    status.running = true;
    act(() => setWingmanScanning(true));
    await settle();
    // A slow pre-scan read is under way when the scan ends; the post-scan read must still win.
    let pre: (v: unknown) => void = () => undefined;
    slow.next = new Promise(r => { pre = r; });
    act(() => { void refreshScanFindings(); });
    h.scan = { kind: 'ok', data: { ...FIXTURE_FINDINGS, items: [...FIXTURE_FINDINGS.items, item('post')] } };
    status.running = false;
    act(() => setWingmanScanning(false));
    await settle();
    await act(async () => { pre({ kind: 'ok', data: FIXTURE_FINDINGS }); });
    await settle();
    expect(result.current.badge).toBe(1);
  });

  it('reads the findings again when the window becomes visible', async () => {
    h.scan = { kind: 'ok', data: FIXTURE_FINDINGS };
    const { result } = renderHook(() => useWingmanFooter(true, false));
    await settle();
    h.scan = { kind: 'ok', data: { ...FIXTURE_FINDINGS, items: [...FIXTURE_FINDINGS.items, item('late')] } };
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(result.current.badge).toBe(1);
  });

  it('reads the findings while a clean-up runs, so the quick poll ends when the job does', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      h.scan = { kind: 'ok', data: { ...FIXTURE_FINDINGS, activeCleanupJobId: 'j1' } };
      renderHook(() => useWingmanFooter(true, true));
      await vi.advanceTimersByTimeAsync(100);
      const before = status.calls;
      reads.count = 0;
      await vi.advanceTimersByTimeAsync(5200);
      expect(reads.count).toBeGreaterThan(0);
      expect(status.calls).toBeGreaterThan(before);
      // The job is over: the next reads are the slow ones, with no findings read and no 5 s cadence.
      h.scan = { kind: 'ok', data: { ...FIXTURE_FINDINGS, activeCleanupJobId: undefined } };
      await act(async () => { await refreshScanFindings(); });
      await vi.advanceTimersByTimeAsync(100);
      reads.count = 0;
      const calls = status.calls;
      await vi.advanceTimersByTimeAsync(30_000);
      expect(reads.count).toBe(0);
      expect(status.calls).toBe(calls);
    } finally {
      vi.useRealTimers();
    }
  });
});
