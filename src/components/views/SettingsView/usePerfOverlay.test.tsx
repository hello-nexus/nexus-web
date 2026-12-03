import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchPerfOverlay, patchPerfOverlay, type PerfOverlayState } from '../../../api/perfOverlay';
import { toggleItem } from './perfOverlayMetrics';
import { CATALOG, stateOf } from './perfOverlayFixtures';
import { usePerfOverlay } from './usePerfOverlay';

vi.mock('../../../api/perfOverlay', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../api/perfOverlay')>()),
  fetchPerfOverlay: vi.fn(),
  patchPerfOverlay: vi.fn(),
}));
vi.mock('../../../hooks/useMultiplexSocket', () => ({ useTopicCallback: () => {} }));

const deferred = () => {
  let resolve!: (v: PerfOverlayState | null) => void;
  const promise = new Promise<PerfOverlayState | null>(r => { resolve = r; });
  return { promise, resolve };
};

describe('usePerfOverlay write ordering', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchPerfOverlay).mockResolvedValue(stateOf());
  });

  it('keeps an edit made while an earlier write was in flight when that write answers late', async () => {
    const answers = [deferred(), deferred(), deferred()];
    let n = 0;
    vi.mocked(patchPerfOverlay).mockImplementation(() => answers[n++]!.promise);
    const { result } = renderHook(() => usePerfOverlay(true, true));
    await waitFor(() => expect(result.current.state).not.toBeNull());

    const ids = () => result.current.state!.items.map(i => i.id);
    const edit = (id: string) => act(async () => {
      void result.current.apply({ items: toggleItem(result.current.state!.items, CATALOG, id, true) });
    });
    await edit('fps');
    await edit('ram.used');
    // The first write answers with only its own edit, after the second was issued.
    await act(async () => { answers[0]!.resolve(stateOf({ items: toggleItem(stateOf().items, CATALOG, 'fps', true) })); });
    expect(ids()).toContain('ram.used');
    await edit('system.time');
    await act(async () => { answers[1]!.resolve(stateOf({ items: toggleItem(toggleItem(stateOf().items, CATALOG, 'fps', true), CATALOG, 'ram.used', true) })); });
    expect(ids()).toEqual(expect.arrayContaining(['fps', 'ram.used', 'system.time']));
    // The last write's answer is the one that lands.
    await act(async () => {
      answers[2]!.resolve(stateOf({ items: ['fps', 'ram.used', 'system.time'].reduce((acc, id) => toggleItem(acc, CATALOG, id, true), stateOf().items) }));
    });
    expect(ids()).toEqual(expect.arrayContaining(['fps', 'ram.used', 'system.time']));
  });

  it('ignores answers that arrive in reverse order', async () => {
    const first = deferred();
    const second = deferred();
    vi.mocked(patchPerfOverlay).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { result } = renderHook(() => usePerfOverlay(true, true));
    await waitFor(() => expect(result.current.state).not.toBeNull());
    await act(async () => { void result.current.apply({ outline: false }); });
    await act(async () => { void result.current.apply({ outline: false, plate: true }); });
    await act(async () => { second.resolve(stateOf({ outline: false, plate: true })); });
    await act(async () => { first.resolve(stateOf({ outline: false })); });
    expect(result.current.state!.plate).toBe(true);
  });

  it('bumps the version only when the service answers', async () => {
    vi.mocked(patchPerfOverlay).mockResolvedValue(stateOf({ outline: false }));
    const { result } = renderHook(() => usePerfOverlay(true, true));
    await waitFor(() => expect(result.current.state).not.toBeNull());
    const before = result.current.version;
    await act(async () => { await result.current.apply({ outline: false }); });
    expect(result.current.version).toBeGreaterThan(before);
  });
});
