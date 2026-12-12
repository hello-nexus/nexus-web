import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useWingmanAsk } from './useWingmanAsk';
import { getWingmanActivity } from '../lib/wingmanActivity';
import { askWingman } from '../api/wingman';
import type { WingmanAskResult } from '../api/wingman';
import { MAX_ASK_CHARS } from '../components/views/WingmanPage/wingmanUtils';

vi.mock('../api/wingman', () => ({ askWingman: vi.fn() }));

beforeEach(() => { vi.clearAllMocks(); });

describe('useWingmanAsk', () => {
  it('blocks a question over the length limit without sending it', async () => {
    const { result } = renderHook(() => useWingmanAsk());

    let outcome: unknown;
    await act(async () => { outcome = await result.current.ask('x'.repeat(MAX_ASK_CHARS + 1)); });

    expect(outcome).toEqual({ kind: 'tooLong' });
    expect(result.current.state).toBe('tooLong');
    expect(askWingman).not.toHaveBeenCalled();
  });

  it('sends a question at the limit', async () => {
    vi.mocked(askWingman).mockResolvedValue({ kind: 'busy' });
    const { result } = renderHook(() => useWingmanAsk());

    await act(async () => { await result.current.ask('x'.repeat(MAX_ASK_CHARS)); });

    expect(askWingman).toHaveBeenCalledTimes(1);
  });

  it('exposes the id it sent while loading and clears it when the ask ends', async () => {
    let finish!: (r: WingmanAskResult) => void;
    vi.mocked(askWingman).mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const { result } = renderHook(() => useWingmanAsk());

    let pending!: Promise<unknown>;
    act(() => { pending = result.current.ask('hello'); });
    expect(result.current.state).toBe('loading');
    expect(result.current.askId).toEqual(expect.any(String));
    expect(vi.mocked(askWingman).mock.calls[0][1]).toBe(result.current.askId);

    await act(async () => { finish({ kind: 'busy' }); await pending; });
    expect(result.current.askId).toBeNull();
  });

  it('keeps the request running when its surface unmounts, and still reports it finished', async () => {
    let finish!: (r: WingmanAskResult) => void;
    vi.mocked(askWingman).mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const { result, unmount } = renderHook(() => useWingmanAsk());
    const before = getWingmanActivity();

    let pending!: Promise<unknown>;
    act(() => { pending = result.current.ask('free some RAM'); });
    expect(getWingmanActivity().active).toBe(before.active + 1);
    unmount();

    // One request, no abort signal: nothing the unmount does can cancel it.
    expect(askWingman).toHaveBeenCalledTimes(1);
    expect(vi.mocked(askWingman).mock.calls[0][2]).toBeUndefined();
    await act(async () => { finish({ kind: 'busy' }); await pending; });
    // The shared activity counter the Wingman page watches still moves, so the page refetches the answer.
    expect(getWingmanActivity()).toEqual({ active: before.active, finished: before.finished + 1, scanning: false });
  });
});
