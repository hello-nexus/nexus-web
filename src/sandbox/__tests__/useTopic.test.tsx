import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ContextProvider, createStore, type TopicMessage, type WidgetHostApi } from '../../../sdk/runtime/context';
import { useTopic } from '../../../sdk/runtime/hooks';

function wrapperFor(api: Partial<WidgetHostApi>) {
  const store = createStore({
    instanceId: 'i', widgetId: 'com.test.app', size: { width: 1, height: 1 }, settings: {}, local: {},
    api: { persistLocal: () => {}, dispatch: async () => null, ...api },
  });
  return ({ children }: { children: ReactNode }) => createElement(ContextProvider, { store }, children);
}

describe('useTopic', () => {
  it('delivers pushed results and unsubscribes on unmount', async () => {
    let push: (m: TopicMessage) => void = () => {};
    const subscribeTopic = vi.fn(async (_t: string, cb: (m: TopicMessage) => void) => { push = cb; return { ok: true as const, id: 7 }; });
    const unsubscribeTopic = vi.fn();
    const { result, unmount } = renderHook(() => useTopic<{ n: number }>('media.nowPlaying'), { wrapper: wrapperFor({ subscribeTopic, unsubscribeTopic }) });
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(subscribeTopic).toHaveBeenCalledWith('media.nowPlaying', expect.any(Function)));
    act(() => push({ ok: true, result: { n: 2 } }));
    expect(result.current).toEqual({ data: { n: 2 }, error: undefined, loading: false });
    act(() => push({ ok: false, error: 'gone' }));
    expect(result.current).toEqual({ data: { n: 2 }, error: 'gone', loading: false });
    unmount();
    expect(unsubscribeTopic).toHaveBeenCalledWith(7);
  });

  it('surfaces a refused subscription as an error, never a silent null', async () => {
    const subscribeTopic = vi.fn().mockResolvedValue({ ok: false, error: "unknown topic 'x'" });
    const { result } = renderHook(() => useTopic('x'), { wrapper: wrapperFor({ subscribeTopic }) });
    await waitFor(() => expect(result.current.error).toBe("unknown topic 'x'"));
    expect(result.current.loading).toBe(false);
  });

  it('reports an error when the host has no topic bridge', async () => {
    const { result } = renderHook(() => useTopic('media.nowPlaying'), { wrapper: wrapperFor({}) });
    await waitFor(() => expect(result.current.error).toBeTruthy());
  });

  it('releases a subscription that resolves after unmount', async () => {
    let resolve: (v: { ok: true; id: number }) => void = () => {};
    const subscribeTopic = vi.fn(() => new Promise<{ ok: true; id: number }>((r) => { resolve = r; }));
    const unsubscribeTopic = vi.fn();
    const { unmount } = renderHook(() => useTopic('media.nowPlaying'), { wrapper: wrapperFor({ subscribeTopic, unsubscribeTopic }) });
    unmount();
    await act(async () => { resolve({ ok: true, id: 3 }); });
    expect(unsubscribeTopic).toHaveBeenCalledWith(3);
  });
});
