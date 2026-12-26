// useSdkBundle hands out one bundle URL per installed app version: switching the
// caller to another app never yields the previous app's bundle, and an app
// updated on disk resolves to a new URL.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';

const versions = new Map<string, string>();
const hashes = new Map<string, string>();
const consent = new Set<string>();
const listeners = new Set<() => void>();
let expiresInSeconds: number | undefined = 3600;
const postService = vi.fn(async (path: string) => ({ sessionId: 's', baseUrl: path.replace('/code-session', ''), expiresInSeconds }));
const fetchServiceBlob = vi.fn<(path?: string) => Promise<Blob | null>>(async () => new Blob(['export default 1;']));
let remoteOrigin = false;
let forceLan = false;

vi.mock('../../../api/service', () => ({
  postService: (path: string) => postService(path),
  fetchServiceBlob: (path: string) => fetchServiceBlob(path),
  get isRemoteOrigin() { return remoteOrigin; },
  isForceLanMode: () => forceLan,
}));
vi.mock('../../../widgets/marketplaceRegistry', () => ({
  getMarketplaceListing: (id: string) => (versions.has(id) ? { id, version: versions.get(id), contentHash: hashes.get(id) ?? null, consentRequired: consent.has(id) } : undefined),
  subscribeMarketplaceRegistry: (fn: () => void) => { listeners.add(fn); return () => listeners.delete(fn); },
}));

let minted = 0;
URL.createObjectURL = vi.fn(() => `blob:${++minted}`);

async function loadHook() {
  vi.resetModules();
  return (await import('./useSdkBundle')).useSdkBundle;
}

describe('useSdkBundle', () => {
  beforeEach(() => {
    versions.clear();
    hashes.clear();
    consent.clear();
    listeners.clear();
    postService.mockClear();
  });

  it('never hands a caller switched to another app the previous app bundle', async () => {
    const useSdkBundle = await loadHook();
    versions.set('com.x.hyte', '1.0.0');
    versions.set('com.x.ibp', '1.0.0');
    const { result, rerender } = renderHook(({ id }) => useSdkBundle(id), { initialProps: { id: 'com.x.hyte' } });
    await waitFor(() => expect(result.current.entryUrl).not.toBeNull());
    const hyte = result.current.entryUrl;

    rerender({ id: 'com.x.ibp' });
    expect(result.current.entryUrl).toBeNull();
    await waitFor(() => expect(result.current.entryUrl).not.toBeNull());
    expect(result.current.entryUrl).not.toBe(hyte);
  });

  it('retires shared Wingman blobs after the last user and reloads a recreated slug', async () => {
    const useSdkBundle = await loadHook();
    URL.revokeObjectURL = vi.fn();
    const id = 'local.wingman.cpu';
    versions.set(id, '1.0.0');
    hashes.set(id, 'first');
    const one = renderHook(() => useSdkBundle(id));
    const two = renderHook(() => useSdkBundle(id));
    await waitFor(() => expect(one.result.current.entryUrl).not.toBeNull());
    const original = one.result.current.entryUrl;
    expect(one.result.current.wingmanRevision).toBe('first');
    expect(two.result.current.entryUrl).toBe(original);
    expect(fetchServiceBlob).toHaveBeenCalledWith(expect.stringContaining('widget.mjs?revision=first'));
    one.unmount();
    await Promise.resolve();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    await act(async () => { versions.delete(id); for (const fn of listeners) fn(); });
    expect(two.result.current.entryUrl).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(original);
    act(() => { versions.set(id, '1.0.0'); hashes.set(id, 'second'); for (const fn of listeners) fn(); });
    await waitFor(() => expect(two.result.current.entryUrl).not.toBeNull());
    const recreated = two.result.current.entryUrl;
    expect(recreated).not.toBe(original);
    act(() => { hashes.set(id, 'edited'); for (const fn of listeners) fn(); });
    await waitFor(() => expect(two.result.current.entryUrl).not.toBeNull());
    expect(two.result.current.entryUrl).not.toBe(recreated);
    expect(two.result.current.wingmanRevision).toBe('edited');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(recreated);
    two.unmount();
    await Promise.resolve();
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(3);
  });

  it('discards an obsolete Wingman fetch even when it finishes after the edit', async () => {
    const useSdkBundle = await loadHook();
    const id = 'local.wingman.weather';
    versions.set(id, '1.0.0');
    hashes.set(id, 'slow');
    let release!: (blob: Blob) => void;
    fetchServiceBlob.mockReturnValueOnce(new Promise<Blob>(resolve => { release = resolve; }));
    const tile = renderHook(() => useSdkBundle(id));
    await waitFor(() => expect(fetchServiceBlob).toHaveBeenCalledWith(expect.stringContaining('revision=slow')));
    act(() => { hashes.set(id, 'new'); for (const fn of listeners) fn(); });
    await waitFor(() => expect(tile.result.current.entryUrl).not.toBeNull());
    const current = tile.result.current.entryUrl;
    const count = minted;
    await act(async () => { release(new Blob(['stale'])); });
    expect(tile.result.current.entryUrl).toBe(current);
    expect(minted).toBe(count);
  });

  it('resolves a new bundle when the installed version changes', async () => {
    const useSdkBundle = await loadHook();
    versions.set('com.x.app', '1.0.0');
    const { result } = renderHook(() => useSdkBundle('com.x.app'));
    await waitFor(() => expect(result.current.entryUrl).not.toBeNull());
    const v1 = result.current.entryUrl;

    act(() => { versions.set('com.x.app', '1.1.0'); for (const fn of listeners) fn(); });
    await waitFor(() => expect(result.current.entryUrl).not.toBeNull());
    expect(result.current.entryUrl).not.toBe(v1);
    expect(postService).toHaveBeenCalledTimes(2);
  });

  it('resolves a new bundle when only the content hash changes', async () => {
    const useSdkBundle = await loadHook();
    versions.set('com.x.app', '1.0.0');
    hashes.set('com.x.app', 'aaa');
    const { result } = renderHook(() => useSdkBundle('com.x.app'));
    await waitFor(() => expect(result.current.entryUrl).not.toBeNull());
    const first = result.current.entryUrl;

    act(() => { hashes.set('com.x.app', 'bbb'); for (const fn of listeners) fn(); });
    await waitFor(() => expect(result.current.entryUrl).not.toBeNull());
    expect(result.current.entryUrl).not.toBe(first);
    expect(postService).toHaveBeenCalledTimes(2);
  });

  it('fetches nothing for an app still waiting for approval', async () => {
    const useSdkBundle = await loadHook();
    versions.set('com.x.app', '1.0.0');
    consent.add('com.x.app');
    const { result } = renderHook(() => useSdkBundle('com.x.app'));
    await act(async () => { await Promise.resolve(); });
    expect(result.current.entryUrl).toBeNull();
    expect(postService).not.toHaveBeenCalled();

    act(() => { consent.delete('com.x.app'); for (const fn of listeners) fn(); });
    await waitFor(() => expect(result.current.entryUrl).not.toBeNull());
  });

  it('instances resolving one app version together share one bundle', async () => {
    const useSdkBundle = await loadHook();
    versions.set('com.x.app', '1.0.0');
    const a = renderHook(() => useSdkBundle('com.x.app'));
    const b = renderHook(() => useSdkBundle('com.x.app'));
    await waitFor(() => expect(a.result.current.entryUrl).not.toBeNull());
    await waitFor(() => expect(b.result.current.entryUrl).not.toBeNull());
    expect(b.result.current.entryUrl).toBe(a.result.current.entryUrl);
    expect(postService).toHaveBeenCalledTimes(1);
  });

  it('retries the bundle after a transient failure instead of latching', async () => {
    const useSdkBundle = await loadHook();
    versions.set('com.x.app', '1.0.0');
    fetchServiceBlob.mockReset().mockResolvedValue(null);
    vi.useFakeTimers();
    try {
      const { result } = renderHook(() => useSdkBundle('com.x.app'));
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(result.current.failed).toBe(true);
      fetchServiceBlob.mockReset().mockResolvedValue(new Blob(['export default 1;']));
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      expect(result.current.failed).toBe(false);
      expect(result.current.entryUrl).not.toBeNull();
    } finally {
      vi.useRealTimers();
      fetchServiceBlob.mockReset().mockResolvedValue(new Blob(['export default 1;']));
    }
  });

  it('backs off between retries of a permanent bundle failure', async () => {
    const useSdkBundle = await loadHook();
    versions.set('com.x.app', '1.0.0');
    fetchServiceBlob.mockReset().mockResolvedValue(null);
    vi.useFakeTimers();
    try {
      renderHook(() => useSdkBundle('com.x.app'));
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      const afterFirstRetry = postService.mock.calls.length;
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      expect(postService.mock.calls.length).toBe(afterFirstRetry);
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      expect(postService.mock.calls.length).toBeGreaterThan(afterFirstRetry);
      // The delay doubles until it reaches the cap, then stays there.
      // Each retry re-runs the effect, so time advances in steps React flushes between.
      const advance = async (ms: number) => { for (let i = 0; i < ms; i += 1000) await act(async () => { await vi.advanceTimersByTimeAsync(1000); }); };
      await advance(316_000 - 15_000);
      const afterCap = postService.mock.calls.length;
      await advance(58_000);
      expect(postService.mock.calls.length).toBe(afterCap);
      await advance(2_000);
      expect(postService.mock.calls.length).toBeGreaterThan(afterCap);
    } finally {
      vi.useRealTimers();
      fetchServiceBlob.mockReset().mockResolvedValue(new Blob(['export default 1;']));
    }
  });

  it('an instance backing off picks up the bundle a sibling loaded, without waiting for its own retry', async () => {
    const useSdkBundle = await loadHook();
    versions.set('com.x.app', '1.0.0');
    fetchServiceBlob.mockReset().mockResolvedValue(null);
    vi.useFakeTimers();
    try {
      const a = renderHook(() => useSdkBundle('com.x.app'));
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      // A has failed twice and is waiting on its timer.
      expect(a.result.current.failed).toBe(true);
      fetchServiceBlob.mockReset().mockResolvedValue(new Blob(['export default 1;']));
      const b = renderHook(() => useSdkBundle('com.x.app'));
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(b.result.current.entryUrl).not.toBeNull();
      expect(a.result.current.failed).toBe(false);
      expect(a.result.current.entryUrl).toBe(b.result.current.entryUrl);
    } finally {
      vi.useRealTimers();
      fetchServiceBlob.mockReset().mockResolvedValue(new Blob(['export default 1;']));
    }
  });

  it('stops retrying once the widget unmounts', async () => {
    const useSdkBundle = await loadHook();
    versions.set('com.x.app', '1.0.0');
    fetchServiceBlob.mockReset().mockResolvedValue(null);
    vi.useFakeTimers();
    try {
      const { unmount } = renderHook(() => useSdkBundle('com.x.app'));
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      unmount();
      expect(vi.getTimerCount()).toBe(0);
      const calls = postService.mock.calls.length;
      await act(async () => { await vi.advanceTimersByTimeAsync(120_000); });
      expect(postService.mock.calls.length).toBe(calls);
    } finally {
      vi.useRealTimers();
      fetchServiceBlob.mockReset().mockResolvedValue(new Blob(['export default 1;']));
    }
  });

  it('fetches nothing until the registry lists the app', async () => {
    const useSdkBundle = await loadHook();
    const { result } = renderHook(() => useSdkBundle('com.x.unknown'));
    await act(async () => { await Promise.resolve(); });
    expect(result.current.entryUrl).toBeNull();
    expect(postService).not.toHaveBeenCalled();
  });
});

describe('useSdkRuntime', () => {
  beforeEach(() => {
    fetchServiceBlob.mockClear();
    vi.restoreAllMocks();
  });

  it('loads the runtime from the page origin on a website desktop', async () => {
    remoteOrigin = true;
    forceLan = true;
    const pageFetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('export {};'));
    vi.resetModules();
    const { useSdkRuntime } = await import('./useSdkBundle');
    const { result } = renderHook(() => useSdkRuntime());
    await waitFor(() => expect(result.current.runtimeUrl).not.toBeNull());
    expect(pageFetch).toHaveBeenCalledWith('/sdk-runtime.mjs');
    expect(fetchServiceBlob).not.toHaveBeenCalled();
  });

  it('loads the runtime through the service client when the page is served by the service', async () => {
    remoteOrigin = false;
    forceLan = false;
    const pageFetch = vi.spyOn(globalThis, 'fetch');
    vi.resetModules();
    const { useSdkRuntime } = await import('./useSdkBundle');
    const { result } = renderHook(() => useSdkRuntime());
    await waitFor(() => expect(result.current.runtimeUrl).not.toBeNull());
    expect(fetchServiceBlob).toHaveBeenCalledTimes(1);
    expect(pageFetch).not.toHaveBeenCalled();
  });

  it('an instance backing off picks up the runtime a sibling loaded, without waiting for its own retry', async () => {
    remoteOrigin = false;
    forceLan = false;
    fetchServiceBlob.mockReset().mockResolvedValue(null);
    vi.resetModules();
    vi.useFakeTimers();
    try {
      const { useSdkRuntime } = await import('./useSdkBundle');
      const a = renderHook(() => useSdkRuntime());
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      expect(a.result.current.failed).toBe(true);
      fetchServiceBlob.mockReset().mockResolvedValue(new Blob(['export {};']));
      const b = renderHook(() => useSdkRuntime());
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(b.result.current.runtimeUrl).not.toBeNull();
      expect(a.result.current.runtimeUrl).toBe(b.result.current.runtimeUrl);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('retries the runtime after a transient failure instead of latching', async () => {
    remoteOrigin = false;
    forceLan = false;
    fetchServiceBlob.mockReset().mockResolvedValueOnce(null).mockResolvedValue(new Blob(['export {};']));
    vi.resetModules();
    vi.useFakeTimers();
    try {
      const { useSdkRuntime } = await import('./useSdkBundle');
      const { result } = renderHook(() => useSdkRuntime());
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(result.current.failed).toBe(true);
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      expect(result.current.failed).toBe(false);
      expect(result.current.runtimeUrl).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  describe('fetchBundleFile', () => {
    beforeEach(() => {
      postService.mockClear();
      fetchServiceBlob.mockReset().mockResolvedValue(new Blob(['x']));
      expiresInSeconds = 3600;
    });

    it('reuses one code-session for files of the same app version', async () => {
      vi.resetModules();
      const { fetchBundleFile } = await import('./useSdkBundle');
      await fetchBundleFile('com.x.app', 'renderer.mjs', '1.0.0');
      await fetchBundleFile('com.x.app', 'other.bin', '1.0.0');
      expect(postService).toHaveBeenCalledTimes(1);
      await fetchBundleFile('com.x.app', 'renderer.mjs', '2.0.0');
      expect(postService).toHaveBeenCalledTimes(2);
    });

    it('mints a fresh session once when the code route refuses the cached one', async () => {
      vi.resetModules();
      const { fetchBundleFile } = await import('./useSdkBundle');
      await fetchBundleFile('com.x.app', 'a.bin', '1.0.0');
      fetchServiceBlob.mockResolvedValueOnce(null);
      const blob = await fetchBundleFile('com.x.app', 'b.bin', '1.0.0');
      expect(blob).not.toBeNull();
      expect(postService).toHaveBeenCalledTimes(2);
    });

    it('fails after one re-mint', async () => {
      vi.resetModules();
      const { fetchBundleFile } = await import('./useSdkBundle');
      fetchServiceBlob.mockResolvedValue(null);
      expect(await fetchBundleFile('com.x.app', 'a.bin', '1.0.0')).toBeNull();
      expect(postService).toHaveBeenCalledTimes(2);
    });

    it('does not reuse a session whose response carries no lifetime', async () => {
      vi.resetModules();
      expiresInSeconds = undefined;
      const { fetchBundleFile } = await import('./useSdkBundle');
      await fetchBundleFile('com.x.app', 'a.bin', '1.0.0');
      await fetchBundleFile('com.x.app', 'a.bin', '1.0.0');
      expect(postService).toHaveBeenCalledTimes(2);
    });
  });
});
