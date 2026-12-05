import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api/cooling', () => ({ setFanSpeed: vi.fn() }));

import { setFanSpeed } from '../../../api/cooling';
import { setFanSpeedBounded } from './boundedFanWrite';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.mocked(setFanSpeed).mockReset(); });

describe('setFanSpeedBounded', () => {
  it('passes the answer through when the write answers in time', async () => {
    vi.mocked(setFanSpeed).mockResolvedValue({ speed: 40 } as never);
    expect(await setFanSpeedBounded('fan', 40, 1000)).toEqual({ speed: 40 });
  });

  it('resolves null and aborts the request when the write never answers', async () => {
    let signal: AbortSignal | undefined;
    vi.mocked(setFanSpeed).mockImplementation(((_id: string, _s: number, _i: unknown, sig?: AbortSignal) => { signal = sig; return new Promise(() => undefined); }) as never);
    const result = setFanSpeedBounded('fan', 40, 1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await result).toBeNull();
    expect(signal?.aborted).toBe(true);
  });
});
