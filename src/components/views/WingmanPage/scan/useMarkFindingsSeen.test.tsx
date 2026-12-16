import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FIXTURE_FINDINGS, FIXTURE_ITEMS } from './scanFixtures';
import { getScanLoad, refreshScanFindings, resetScanFindingsStore } from './scanFindingsStore';
import { useMarkFindingsSeen } from './useMarkFindingsSeen';
import type { ScanItem } from '../../../../api/wingmanScan';

const api = vi.hoisted(() => ({ markScanSeen: vi.fn(), scanSeenSupported: vi.fn(() => true), fetchScanFindings: vi.fn() }));
vi.mock('../../../../api/wingmanScan', () => ({ ...api, seenKeyPostable: (k: string) => k.length > 0 && k.length <= 512 }));

const unseenItem = (key: string, over: Partial<ScanItem> = {}): ScanItem => ({ ...FIXTURE_ITEMS[2], key, flagged: true, isNew: true, unseen: true, recommended: undefined, ...over });
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const unseenOf = (key: string) => { const l = getScanLoad(); return l.kind === 'ok' ? l.data.items.find(i => i.key === key)?.unseen : undefined; };
const serve = (...items: ScanItem[]) => api.fetchScanFindings.mockResolvedValue({ kind: 'ok', data: { ...FIXTURE_FINDINGS, items } });
type Args = Parameters<typeof useMarkFindingsSeen>[0];
const args = (keys: string[], over: Partial<Args> = {}): Args => ({ keys, loadedHidden: false, refresh: vi.fn().mockResolvedValue(undefined), ...over });

beforeEach(async () => {
  api.markScanSeen.mockReset().mockResolvedValue({ result: 'ok', unmarked: [] });
  api.scanSeenSupported.mockReset().mockReturnValue(true);
  api.fetchScanFindings.mockReset();
  resetScanFindingsStore();
  serve(unseenItem('a'), unseenItem('b'));
  await refreshScanFindings();
});
afterEach(() => vi.restoreAllMocks());

describe('useMarkFindingsSeen', () => {
  it('posts exactly the keys it is given, once, however often it renders', async () => {
    const { rerender } = renderHook(({ a }) => useMarkFindingsSeen(a), { initialProps: { a: args(['a']) } });
    await flush();
    rerender({ a: args(['a']) });
    await flush();
    expect(api.markScanSeen).toHaveBeenCalledTimes(1);
    expect(api.markScanSeen).toHaveBeenCalledWith(['a']);
    expect(unseenOf('b')).toBe(true);
  });

  it('drops the badge at once, before the service answers', () => {
    api.markScanSeen.mockReturnValue(new Promise(() => undefined));
    renderHook(() => useMarkFindingsSeen(args(['a', 'b'])));
    expect(unseenOf('a')).toBe(false);
    expect(unseenOf('b')).toBe(false);
  });

  it('posts nothing when nothing is given', async () => {
    renderHook(() => useMarkFindingsSeen(args([])));
    await flush();
    expect(api.markScanSeen).not.toHaveBeenCalled();
  });

  it('waits while the window is hidden and posts when it is visible again', async () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    renderHook(() => useMarkFindingsSeen(args(['a'])));
    await flush();
    expect(api.markScanSeen).not.toHaveBeenCalled();
    expect(unseenOf('a')).toBe(true);
    visibility.mockReturnValue('visible');
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await flush();
    expect(api.markScanSeen).toHaveBeenCalledTimes(1);
  });

  it('reads a copy that was loaded while hidden again, and posts only after that', async () => {
    const refresh = vi.fn().mockResolvedValue(undefined);
    const { rerender } = renderHook(({ a }) => useMarkFindingsSeen(a), { initialProps: { a: args(['a'], { loadedHidden: true, refresh }) } });
    await flush();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(api.markScanSeen).not.toHaveBeenCalled();
    rerender({ a: args(['b'], { loadedHidden: false, refresh }) });
    await flush();
    expect(api.markScanSeen).toHaveBeenCalledTimes(1);
    expect(api.markScanSeen).toHaveBeenCalledWith(['b']);
  });

  it('posts a finding that arrives while the page is open, and not the ones already posted', async () => {
    const { rerender } = renderHook(({ a }) => useMarkFindingsSeen(a), { initialProps: { a: args(['a']) } });
    await flush();
    rerender({ a: args(['a', 'b']) });
    await flush();
    expect(api.markScanSeen).toHaveBeenCalledTimes(2);
    expect(api.markScanSeen).toHaveBeenLastCalledWith(['b']);
  });

  it('hands the keys back and does not retry in the visit when the call fails', async () => {
    api.markScanSeen.mockImplementation(async (keys: string[]) => ({ result: 'failed', unmarked: keys }));
    const { rerender } = renderHook(({ a }) => useMarkFindingsSeen(a), { initialProps: { a: args(['a']) } });
    await flush();
    rerender({ a: args(['a']) });
    await flush();
    expect(api.markScanSeen).toHaveBeenCalledTimes(1);
    expect(unseenOf('a')).toBe(true);
  });

  it('never calls the service once the route is known to be missing', async () => {
    api.scanSeenSupported.mockReturnValue(false);
    renderHook(() => useMarkFindingsSeen(args(['a'])));
    await flush();
    expect(api.markScanSeen).not.toHaveBeenCalled();
    expect(unseenOf('a')).toBe(true);
  });

  it('hands the keys back and does not repeat the call when the service answers 404 once', async () => {
    api.markScanSeen.mockImplementation(async (keys: string[]) => ({ result: 'unsupported', unmarked: keys }));
    const { rerender } = renderHook(({ a }) => useMarkFindingsSeen(a), { initialProps: { a: args(['a']) } });
    await flush();
    rerender({ a: args(['a']) });
    await flush();
    expect(api.markScanSeen).toHaveBeenCalledTimes(1);
    expect(unseenOf('a')).toBe(true);
  });
});

describe('useMarkFindingsSeen partial failure and long keys', () => {
  it('hands back only the keys of the batch that failed', async () => {
    api.markScanSeen.mockResolvedValue({ result: 'failed', unmarked: ['b'] });
    renderHook(() => useMarkFindingsSeen(args(['a', 'b'])));
    await flush();
    expect(unseenOf('a')).toBe(false);
    expect(unseenOf('b')).toBe(true);
  });

  it('never posts or drops a key over the service limit', async () => {
    const long = 'x'.repeat(513);
    renderHook(() => useMarkFindingsSeen(args(['a', long])));
    await flush();
    expect(api.markScanSeen).toHaveBeenCalledWith(['a']);
  });
});

describe('shared findings store', () => {
  it('lets a fresh read that confirms the keys release them, and one that still lists them keep them', async () => {
    renderHook(() => useMarkFindingsSeen(args(['a'])));
    await flush();
    expect(unseenOf('a')).toBe(false);
    serve(unseenItem('a'), unseenItem('b'));
    await refreshScanFindings();
    // The service still says unseen (its write has not landed): the local drop holds.
    expect(unseenOf('a')).toBe(false);
    serve(unseenItem('a', { unseen: false }), unseenItem('b'));
    await refreshScanFindings();
    expect(unseenOf('a')).toBe(false);
    serve(unseenItem('a'), unseenItem('b'));
    await refreshScanFindings();
    // The service confirmed the drop earlier, so a later unseen item with that key is a new arrival.
    expect(unseenOf('a')).toBe(true);
  });

  it('drops an item that is gone in a fresh read', async () => {
    serve(unseenItem('b'));
    await refreshScanFindings();
    const l = getScanLoad();
    expect(l.kind === 'ok' && l.data.items.some(i => i.key === 'a')).toBe(false);
  });
});
