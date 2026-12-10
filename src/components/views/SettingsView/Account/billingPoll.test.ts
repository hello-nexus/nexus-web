import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BILLING_ME_ACTIVE, BILLING_ME_CANCELED, BILLING_ME_COMPLIMENTARY, BILLING_ME_COMPLIMENTARY_SUBSCRIBED, BILLING_ME_NONE,
} from '../../../../api/billingMock';
import { BILLING_POLL_INTERVAL_MS, BILLING_POLL_READ_TIMEOUT_MS, BILLING_POLL_TIMEOUT_MS, billingAccessChanged, startBillingPoll } from './billingPoll';

describe('billingAccessChanged', () => {
  it('is false while the account state is the one checkout started from', () => {
    expect(billingAccessChanged(BILLING_ME_NONE, { ...BILLING_ME_NONE })).toBe(false);
    expect(billingAccessChanged(BILLING_ME_COMPLIMENTARY, { ...BILLING_ME_COMPLIMENTARY })).toBe(false);
  });

  it('is true once access changes', () => {
    expect(billingAccessChanged(BILLING_ME_NONE, BILLING_ME_ACTIVE)).toBe(true);
  });

  it('is true when a complimentary account subscribes: the paid subscription takes over the access', () => {
    expect(BILLING_ME_COMPLIMENTARY_SUBSCRIBED).toMatchObject({ access: 'subscription', complimentary: { endsAt: '2027-03-01T00:00:00Z' }, subscription: { status: 'trialing' } });
    expect(billingAccessChanged(BILLING_ME_COMPLIMENTARY, BILLING_ME_COMPLIMENTARY_SUBSCRIBED)).toBe(true);
  });

  it('is false while an ended subscription is still the one answered, and true once a new one runs', () => {
    expect(BILLING_ME_CANCELED.subscription?.status).toBe('canceled');
    expect(billingAccessChanged(BILLING_ME_CANCELED, { ...BILLING_ME_CANCELED })).toBe(false);
    expect(billingAccessChanged(BILLING_ME_CANCELED, BILLING_ME_ACTIVE)).toBe(true);
  });

  it('is true when the subscription changes state without the access changing', () => {
    const incomplete = { ...BILLING_ME_NONE, subscription: { ...BILLING_ME_ACTIVE.subscription!, status: 'incomplete' as const } };
    expect(billingAccessChanged(BILLING_ME_NONE, incomplete)).toBe(true);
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

  it('drops a read that never answers, keeps polling, and still stops at the timeout', async () => {
    const fetchMe = vi.fn()
      .mockReturnValueOnce(new Promise<never>(() => {}))
      .mockResolvedValue(BILLING_ME_NONE);
    const onChanged = vi.fn();
    const onTimeout = vi.fn();
    startBillingPoll({ fetchMe, baseline: BILLING_ME_NONE, onChanged, onTimeout });

    await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS);
    expect(fetchMe).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(BILLING_POLL_READ_TIMEOUT_MS + BILLING_POLL_INTERVAL_MS);
    expect(fetchMe).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(BILLING_POLL_TIMEOUT_MS);
    expect(onTimeout).toHaveBeenCalledTimes(1);
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('gives up at the timeout even when every read hangs', async () => {
    const fetchMe = vi.fn(() => new Promise<never>(() => {}));
    const onTimeout = vi.fn();
    startBillingPoll({ fetchMe, baseline: BILLING_ME_NONE, onChanged: vi.fn(), onTimeout });

    await vi.advanceTimersByTimeAsync(BILLING_POLL_TIMEOUT_MS + BILLING_POLL_READ_TIMEOUT_MS + BILLING_POLL_INTERVAL_MS);
    expect(onTimeout).toHaveBeenCalledTimes(1);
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
