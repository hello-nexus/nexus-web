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

// What the mocked service holds; a read returns it, as the real one does.
let server = stateOf();

describe('usePerfOverlay write ordering', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    server = stateOf();
    vi.mocked(fetchPerfOverlay).mockImplementation(async () => server);
  });

  const ready = async () => {
    const hook = renderHook(() => usePerfOverlay(true, true));
    await waitFor(() => expect(hook.result.current.state).not.toBeNull());
    return hook;
  };

  it('keeps an edit made while an earlier write was in flight when that write answers late', async () => {
    const answers = [deferred(), deferred(), deferred()];
    let n = 0;
    vi.mocked(patchPerfOverlay).mockImplementation(() => answers[n++]!.promise);
    const { result } = await ready();

    const ids = () => result.current.state!.items.map(i => i.id);
    const edit = (id: string) => act(async () => {
      void result.current.apply({ items: toggleItem(result.current.state!.items, CATALOG, id, true) });
    });
    const withAll = (...added: string[]) => added.reduce((acc, id) => toggleItem(acc, CATALOG, id, true), stateOf().items);
    await edit('fps');
    await edit('ram.used');
    await act(async () => { answers[0]!.resolve(stateOf({ items: withAll('fps') })); });
    expect(ids()).toContain('ram.used');
    await edit('system.time');
    await act(async () => { answers[1]!.resolve(stateOf({ items: withAll('fps', 'ram.used') })); });
    expect(ids()).toEqual(expect.arrayContaining(['fps', 'ram.used', 'system.time']));
    server = stateOf({ items: withAll('fps', 'ram.used', 'system.time') });
    await act(async () => { answers[2]!.resolve(server); });
    expect(ids()).toEqual(expect.arrayContaining(['fps', 'ram.used', 'system.time']));
  });

  it('ignores answers that arrive in reverse order', async () => {
    const first = deferred();
    const second = deferred();
    vi.mocked(patchPerfOverlay).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { result } = await ready();
    await act(async () => { void result.current.apply({ outline: false }); });
    await act(async () => { void result.current.apply({ outline: false, plate: true }); });
    server = stateOf({ outline: false, plate: true });
    await act(async () => { second.resolve(server); });
    await act(async () => { first.resolve(stateOf({ outline: false })); });
    expect(result.current.state!.plate).toBe(true);
  });

  it('reads once after the last write settles, so a successful write needs no extra reads', async () => {
    vi.mocked(patchPerfOverlay).mockImplementation(async () => { server = stateOf({ outline: false }); return server; });
    const { result } = await ready();
    const reads = vi.mocked(fetchPerfOverlay).mock.calls.length;
    await act(async () => { await result.current.apply({ outline: false }); });
    await waitFor(() => expect(vi.mocked(fetchPerfOverlay).mock.calls.length).toBe(reads + 1));
  });

  it('settles on the service value when a later write is rejected while an earlier one is in flight', async () => {
    const first = deferred();
    vi.mocked(patchPerfOverlay).mockReturnValueOnce(first.promise).mockResolvedValueOnce(null);
    const { result } = await ready();
    await act(async () => { void result.current.apply({ plate: true }); });
    await act(async () => { await result.current.apply({ outline: false }); });
    // The rejected write's optimistic value is on screen while the first is still out.
    expect(result.current.state!.outline).toBe(false);
    server = stateOf({ plate: true });
    await act(async () => { first.resolve(server); });
    await waitFor(() => expect(result.current.state!.outline).toBe(true));
    expect(result.current.state!.plate).toBe(true);
  });

  it('settles on the service value when it applied two writes in the other order', async () => {
    const first = deferred();
    const second = deferred();
    vi.mocked(patchPerfOverlay).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { result } = await ready();
    await act(async () => { void result.current.apply({ scalePercent: 120 }); });
    await act(async () => { void result.current.apply({ scalePercent: 150 }); });
    // The service handled the second request first, so the first one's value is what it ends up holding.
    server = stateOf({ scalePercent: 120 });
    await act(async () => { second.resolve(stateOf({ scalePercent: 150 })); });
    await act(async () => { first.resolve(server); });
    await waitFor(() => expect(result.current.state!.scalePercent).toBe(120));
  });
});
