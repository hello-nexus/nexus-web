import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startUnloadEnder } from './unloadEnd';

describe('unload ender', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  const flush = async () => { await vi.advanceTimersByTimeAsync(0); };

  it('fires the prepared request synchronously and only once', async () => {
    const send = vi.fn(() => true);
    const ender = startUnloadEnder({ prepare: () => Promise.resolve({ send }), now: () => Date.now() });
    await flush();
    expect(ender.fire()).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
    expect(ender.fire()).toBe(false);
    ender.stop();
  });

  it('keeps the request fresh and refuses one older than the challenge allows', async () => {
    let calls = 0;
    const send = vi.fn(() => true);
    const ender = startUnloadEnder({ prepare: () => { calls += 1; return calls === 1 ? Promise.resolve({ send }) : Promise.reject(new Error('down')); }, now: () => Date.now() });
    await flush();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(calls).toBeGreaterThan(1);
    expect(ender.fire()).toBe(false);
    expect(send).not.toHaveBeenCalled();
    ender.stop();
  });

  it('sends nothing after stop', async () => {
    const send = vi.fn(() => true);
    const ender = startUnloadEnder({ prepare: () => Promise.resolve({ send }), now: () => Date.now() });
    await flush();
    ender.stop();
    expect(ender.fire()).toBe(false);
  });
});
