import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api/wingmanWidgets', async (importActual) => ({
  ...(await importActual<typeof import('../api/wingmanWidgets')>()),
  fetchWingmanWidgets: vi.fn(),
}));
const topic = vi.hoisted(() => ({ latest: null as ((data: unknown) => void) | null }));
vi.mock('./useMultiplexSocket', () => ({
  useTopicCallback: (_t: string, enabled: boolean, fn: (data: unknown) => void) => { if (enabled) topic.latest = fn; },
}));

import { fetchWingmanWidgets, type WingmanWidget } from '../api/wingmanWidgets';
import { useWingmanWidgets } from './useWingmanWidgets';

const widget = (id: string): WingmanWidget => ({
  id, name: id, version: '1.0.0', sizes: ['2x2'], defaultSize: '2x2', sensorsRead: [], appData: false,
  requested: { hosts: [], actions: [] }, approved: { hosts: [], actions: [] }, pending: { hosts: [], actions: [] }, errorCount: 0,
});

beforeEach(() => { vi.mocked(fetchWingmanWidgets).mockReset(); topic.latest = null; });

describe('useWingmanWidgets', () => {
  it('does not refetch on error or place frames', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget('a')]);
    const { result } = renderHook(() => useWingmanWidgets(true));
    await waitFor(() => expect(result.current.widgets).toHaveLength(1));
    vi.mocked(fetchWingmanWidgets).mockClear();
    act(() => { topic.latest?.({ kind: 'error', appId: 'a' }); topic.latest?.({ kind: 'place', appId: 'a', requestId: 'r' }); });
    expect(fetchWingmanWidgets).not.toHaveBeenCalled();
    act(() => { topic.latest?.({ kind: 'updated', appId: 'a' }); });
    expect(fetchWingmanWidgets).toHaveBeenCalledTimes(1);
  });

  it('ignores a response that an older request delivers late', async () => {
    let resolveFirst: (v: WingmanWidget[]) => void = () => undefined;
    vi.mocked(fetchWingmanWidgets)
      .mockImplementationOnce(() => new Promise(r => { resolveFirst = r; }))
      .mockResolvedValueOnce([widget('new')]);
    const { result } = renderHook(() => useWingmanWidgets(true));
    act(() => { topic.latest?.({ kind: 'created', appId: 'new' }); });
    await waitFor(() => expect(result.current.widgets.map(w => w.id)).toEqual(['new']));
    await act(async () => { resolveFirst([widget('old')]); });
    expect(result.current.widgets.map(w => w.id)).toEqual(['new']);
  });

  it('clears the list when it is turned off', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget('a')]);
    const { result, rerender } = renderHook(({ on }) => useWingmanWidgets(on), { initialProps: { on: true } });
    await waitFor(() => expect(result.current.widgets).toHaveLength(1));
    rerender({ on: false });
    await waitFor(() => expect(result.current.widgets).toEqual([]));
  });
});
