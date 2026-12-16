import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearSeenKeys, getSeenKeys } from '../../../../lib/wingmanSeen';
import { FIXTURE_FINDINGS, FIXTURE_ITEMS } from './scanFixtures';
import { useMarkFindingsSeen } from './useMarkFindingsSeen';
import type { ScanFindings, ScanItem } from '../../../../api/wingmanScan';

const api = vi.hoisted(() => ({ markScanSeen: vi.fn(), scanSeenSupported: vi.fn(() => true) }));
vi.mock('../../../../api/wingmanScan', () => api);

const unseenItem = (key: string, over: Partial<ScanItem> = {}): ScanItem => ({ ...FIXTURE_ITEMS[2], key, flagged: true, isNew: true, unseen: true, recommended: undefined, ...over });
const findings = (items: ScanItem[], over: Partial<ScanFindings> = {}): ScanFindings => ({ ...FIXTURE_FINDINGS, items, seenUtcMs: 0, ...over });
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

beforeEach(() => {
  api.markScanSeen.mockReset().mockResolvedValue('ok');
  api.scanSeenSupported.mockReset().mockReturnValue(true);
  clearSeenKeys();
});
afterEach(() => vi.restoreAllMocks());

describe('useMarkFindingsSeen', () => {
  it('tells the service once for a visit, however often the findings are read again', async () => {
    const a = unseenItem('a');
    const { rerender } = renderHook(({ f }) => useMarkFindingsSeen(f), { initialProps: { f: findings([a]) } });
    await flush();
    rerender({ f: findings([a]) });
    rerender({ f: findings([{ ...a }]) });
    await flush();
    expect(api.markScanSeen).toHaveBeenCalledTimes(1);
  });

  it('makes the badge keys local at once, before the service answers', () => {
    api.markScanSeen.mockReturnValue(new Promise(() => undefined));
    renderHook(() => useMarkFindingsSeen(findings([unseenItem('a'), unseenItem('b')])));
    expect([...getSeenKeys()].sort()).toEqual(['a', 'b']);
  });

  it('does nothing while the data has not loaded, failed to load, or nothing is unseen', async () => {
    renderHook(() => useMarkFindingsSeen(null));
    renderHook(() => useMarkFindingsSeen(findings([unseenItem('a', { unseen: false, isNew: false })])));
    renderHook(() => useMarkFindingsSeen(findings([unseenItem('a', { status: 'gone' })])));
    renderHook(() => useMarkFindingsSeen(findings([unseenItem('a')], { supported: false })));
    await flush();
    expect(api.markScanSeen).not.toHaveBeenCalled();
  });

  it('waits while the window is hidden and tells the service when it is visible again', async () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    renderHook(() => useMarkFindingsSeen(findings([unseenItem('a')])));
    await flush();
    expect(api.markScanSeen).not.toHaveBeenCalled();
    expect(getSeenKeys().size).toBe(0);
    visibility.mockReturnValue('visible');
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await flush();
    expect(api.markScanSeen).toHaveBeenCalledTimes(1);
  });

  it('counts a finding that arrives while the page is open as unseen, and tells the service again once it is shown', async () => {
    const a = unseenItem('a');
    const { rerender } = renderHook(({ f }) => useMarkFindingsSeen(f), { initialProps: { f: findings([a]) } });
    await flush();
    expect(api.markScanSeen).toHaveBeenCalledTimes(1);
    expect(getSeenKeys().has('b')).toBe(false);
    rerender({ f: findings([{ ...a, unseen: false }, unseenItem('b')]) });
    await flush();
    expect(api.markScanSeen).toHaveBeenCalledTimes(2);
    expect([...getSeenKeys()].sort()).toEqual(['a', 'b']);
  });

  it('takes the keys back and does not retry in the visit when the call fails', async () => {
    api.markScanSeen.mockResolvedValue('failed');
    const f = findings([unseenItem('a')]);
    const { rerender } = renderHook(({ x }) => useMarkFindingsSeen(x), { initialProps: { x: f } });
    await flush();
    rerender({ x: findings([unseenItem('a')]) });
    await flush();
    expect(api.markScanSeen).toHaveBeenCalledTimes(1);
    expect(getSeenKeys().size).toBe(0);
  });

  it('never calls an older service: no record on the findings, or a route that answered 404', async () => {
    renderHook(() => useMarkFindingsSeen(findings([unseenItem('a', { unseen: undefined })], { seenUtcMs: undefined })));
    api.scanSeenSupported.mockReturnValue(false);
    renderHook(() => useMarkFindingsSeen(findings([unseenItem('a')])));
    await flush();
    expect(api.markScanSeen).not.toHaveBeenCalled();
    expect(getSeenKeys().size).toBe(0);
  });

  it('drops the local keys when the service answers 404 once, and does not repeat the call in the visit', async () => {
    api.markScanSeen.mockResolvedValue('unsupported');
    const { rerender } = renderHook(({ x }) => useMarkFindingsSeen(x), { initialProps: { x: findings([unseenItem('a')]) } });
    await flush();
    rerender({ x: findings([unseenItem('a')]) });
    await flush();
    expect(api.markScanSeen).toHaveBeenCalledTimes(1);
    expect(getSeenKeys().size).toBe(0);
  });
});
