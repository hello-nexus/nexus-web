import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useColorWriteQueue } from './useColorWriteQueue';

const pin = (hex: string) => ({ kind: 'static' as const, effect: 'solid', color: hex }) as never;

describe('useColorWriteQueue', () => {
  it('keeps one write in flight and only the newest behind it', async () => {
    const releases: (() => void)[] = [];
    const write = vi.fn(() => new Promise<void>(r => { releases.push(r); }));
    const { result } = renderHook(() => useColorWriteQueue(write));
    act(() => { result.current(pin('#1'), ['a']); result.current(pin('#2'), ['a']); result.current(pin('#3'), ['a']); });
    expect(write).toHaveBeenCalledTimes(1);
    await act(async () => { releases[0](); await Promise.resolve(); await Promise.resolve(); });
    expect(write).toHaveBeenCalledTimes(2);
    expect(write).toHaveBeenLastCalledWith(['a'], pin('#3'));
  });

  it('cancel drops the queued write and resolves once the one in flight lands', async () => {
    const releases: (() => void)[] = [];
    const write = vi.fn(() => new Promise<void>(r => { releases.push(r); }));
    const { result } = renderHook(() => useColorWriteQueue(write));
    act(() => { result.current(pin('#1'), ['a']); result.current(pin('#2'), ['a']); });
    let cancelled = false;
    const done = result.current.cancel().then(() => { cancelled = true; });
    await Promise.resolve();
    expect(cancelled).toBe(false);
    await act(async () => { releases[0](); await done; });
    expect(cancelled).toBe(true);
    expect(write).toHaveBeenCalledTimes(1);
  });
});
