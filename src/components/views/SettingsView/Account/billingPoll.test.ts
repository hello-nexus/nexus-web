import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BILLING_ME_ACTIVE, BILLING_ME_COMPLIMENTARY, BILLING_ME_COMPLIMENTARY_SUBSCRIBED, BILLING_ME_NONE } from '../../../../api/billingMock';
import { BILLING_POLL_INTERVAL_MS, BILLING_POLL_TIMEOUT_MS, billingAccessChanged, startBillingPoll } from './billingPoll';

describe('billingAccessChanged', () => {
  it('is false while the account state is the one checkout started from', () => {
    expect(billingAccessChanged(BILLING_ME_NONE, { ...BILLING_ME_NONE })).toBe(false);
    expect(billingAccessChanged(BILLING_ME_COMPLIMENTARY, { ...BILLING_ME_COMPLIMENTARY })).toBe(false);
  });

  it('is true once access changes', () => {
    expect(billingAccessChanged(BILLING_ME_NONE, BILLING_ME_ACTIVE)).toBe(true);
  });

  it('is true when a complimentary account gains a subscription without its access changing', () => {
    expect(BILLING_ME_COMPLIMENTARY_SUBSCRIBED.access).toBe(BILLING_ME_COMPLIMENTARY.access);
    expect(billingAccessChanged(BILLING_ME_COMPLIMENTARY, BILLING_ME_COMPLIMENTARY_SUBSCRIBED)).toBe(true);
  });
});

describe('startBillingPoll', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('reads on the contract interval and stops at the first read that shows a change', async () => {
    const fetchMe = vi.fn()
      .mockResolvedValueOnce(BILLING_ME_NONE)
      .mockResolvedValueOnce(BILLING_ME_NONE)
      .mockResolvedValue(BILLING_ME_ACTIVE);
    const onChanged = vi.fn();
    const onTimeout = vi.fn();
    startBillingPoll({ fetchMe, baseline: BILLING_ME_NONE, onChanged, onTimeout });

    expect(fetchMe).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS);
    expect(fetchMe).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS * 2);
    expect(fetchMe).toHaveBeenCalledTimes(3);
    expect(onChanged).toHaveBeenCalledExactlyOnceWith(BILLING_ME_ACTIVE);

    await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS * 10);
    expect(fetchMe).toHaveBeenCalledTimes(3);
    expect(onTimeout).not.toHaveBeenCalled();
  });

  it('gives up after the contract timeout and never reads again', async () => {
    const fetchMe = vi.fn().mockResolvedValue(BILLING_ME_NONE);
    const onChanged = vi.fn();
    const onTimeout = vi.fn();
    startBillingPoll({ fetchMe, baseline: BILLING_ME_NONE, onChanged, onTimeout });

    await vi.advanceTimersByTimeAsync(BILLING_POLL_TIMEOUT_MS - BILLING_POLL_INTERVAL_MS);
    expect(onTimeout).not.toHaveBeenCalled();
    const readsBeforeTimeout = fetchMe.mock.calls.length;
    expect(readsBeforeTimeout).toBe(BILLING_POLL_TIMEOUT_MS / BILLING_POLL_INTERVAL_MS - 1);

    await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS);
    expect(onTimeout).toHaveBeenCalledTimes(1);
    expect(fetchMe).toHaveBeenCalledTimes(readsBeforeTimeout);

    await vi.advanceTimersByTimeAsync(BILLING_POLL_TIMEOUT_MS);
    expect(onTimeout).toHaveBeenCalledTimes(1);
    expect(fetchMe).toHaveBeenCalledTimes(readsBeforeTimeout);
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('keeps polling through failed reads', async () => {
    const fetchMe = vi.fn()
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(BILLING_ME_ACTIVE);
    const onChanged = vi.fn();
    startBillingPoll({ fetchMe, baseline: BILLING_ME_NONE, onChanged, onTimeout: vi.fn() });

    await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS * 3);
    expect(onChanged).toHaveBeenCalledExactlyOnceWith(BILLING_ME_ACTIVE);
  });

  it('stops for good when the caller cancels, even with a read in flight', async () => {
    let resolveRead: (me: typeof BILLING_ME_ACTIVE) => void = () => {};
    const fetchMe = vi.fn(() => new Promise<typeof BILLING_ME_ACTIVE>((resolve) => { resolveRead = resolve; }));
    const onChanged = vi.fn();
    const onTimeout = vi.fn();
    const stop = startBillingPoll({ fetchMe, baseline: BILLING_ME_NONE, onChanged, onTimeout });

    await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS);
    expect(fetchMe).toHaveBeenCalledTimes(1);
    stop();
    resolveRead(BILLING_ME_ACTIVE);
    await vi.advanceTimersByTimeAsync(BILLING_POLL_TIMEOUT_MS * 2);

    expect(fetchMe).toHaveBeenCalledTimes(1);
    expect(onChanged).not.toHaveBeenCalled();
    expect(onTimeout).not.toHaveBeenCalled();
  });
});
