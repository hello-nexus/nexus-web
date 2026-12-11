import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BillingBackend, BillingEmbedSession, BillingMe, BillingResult, BillingSurface } from '../../../../api/billingBackend';
import {
  BILLING_CONFIG, BILLING_CONFIG_TRIAL, BILLING_ME_ACTIVE, BILLING_ME_CANCELED, BILLING_ME_CANCELING, BILLING_ME_NONE,
} from '../../../../api/billingMock';
import { BILLING_POLL_INTERVAL_MS, BILLING_POLL_READ_TIMEOUT_MS, BILLING_POLL_TIMEOUT_MS } from './billingPoll';
import { useBillingAccess, type BillingOn } from './useBillingAccess';

const ok = <T,>(data: T): BillingResult<T> => ({ ok: true, data });
const fail = (status: number, code: string | null): BillingResult<never> => ({ ok: false, status, code });

const CHECKOUT_URL = 'https://checkout.stripe.com/c/pay/cs_test_1';
const PORTAL_URL = 'https://billing.stripe.com/p/session/test_1';
const PLAN = BILLING_CONFIG.plans[0];
const EMBED: BillingEmbedSession = { clientSecret: 'cs_test_secret', embedUrl: 'https://api.hellonexus.com/billing/embed' };

function makeBackend(me: BillingMe, surface: BillingSurface = 'app') {
  return {
    surface,
    getConfig: vi.fn(async () => BILLING_CONFIG as typeof BILLING_CONFIG | null),
    getMe: vi.fn<BillingBackend['getMe']>(async () => ok(me)),
    checkout: vi.fn<BillingBackend['checkout']>(async () => ok({ url: CHECKOUT_URL })),
    // An api without the embedded mode unless a test gives it one: the start then takes the hosted page.
    checkoutEmbedded: vi.fn(async (): Promise<BillingResult<BillingEmbedSession>> => fail(400, null)),
    cancel: vi.fn(),
    resume: vi.fn(),
    withdraw: vi.fn(),
    paymentMethod: vi.fn<BillingBackend['paymentMethod']>(async () => ok({ url: PORTAL_URL })),
    paymentMethodEmbedded: vi.fn(async (): Promise<BillingResult<BillingEmbedSession>> => fail(400, null)),
    allowsEmbedOrigin: (origin: string) => origin === 'https://api.hellonexus.com',
    listInvoices: vi.fn(async () => []),
    openHosted: vi.fn(),
    openDocument: vi.fn(),
  } satisfies BillingBackend;
}

const on = (access: { status: string }): BillingOn => {
  if (access.status !== 'on') throw new Error(`expected billing on, got ${access.status}`);
  return access as BillingOn;
};

afterEach(() => { vi.useRealTimers(); });

describe('useBillingAccess visibility', () => {
  it('is off for a signed-out visitor without asking anything', async () => {
    const backend = makeBackend(BILLING_ME_ACTIVE);
    const { result } = renderHook(() => useBillingAccess(backend, null));
    await act(async () => {});
    expect(result.current.access).toEqual({ status: 'off' });
    expect(backend.getMe).not.toHaveBeenCalled();
    expect(backend.getConfig).not.toHaveBeenCalled();
  });

  it('is unknown until the account answers, then on with its state and the config', async () => {
    const backend = makeBackend(BILLING_ME_ACTIVE);
    const { result } = renderHook(() => useBillingAccess(backend, 'acct-1'));
    expect(result.current.access).toEqual({ status: 'loading' });
    await waitFor(() => expect(result.current.access.status).toBe('on'));
    expect(result.current.access).toMatchObject({ me: BILLING_ME_ACTIVE, config: BILLING_CONFIG, waiting: null, timedOut: false });
  });

  it('is off when the account says billing is not enabled, and never reads the config', async () => {
    const backend = makeBackend({ ...BILLING_ME_NONE, enabled: false });
    const { result } = renderHook(() => useBillingAccess(backend, 'acct-1'));
    await waitFor(() => expect(result.current.access.status).toBe('off'));
    expect(backend.getConfig).not.toHaveBeenCalled();
    expect(backend.listInvoices).not.toHaveBeenCalled();
  });

  it('is off when the account cannot be read, whatever the config would say', async () => {
    const backend = makeBackend(BILLING_ME_ACTIVE);
    backend.getMe.mockResolvedValue(fail(403, 'no_session'));
    const { result } = renderHook(() => useBillingAccess(backend, 'acct-1'));
    await waitFor(() => expect(result.current.access.status).toBe('off'));
    expect(backend.getConfig).not.toHaveBeenCalled();
  });

  it('stays on, with nothing on offer, when the account is enabled but the config cannot be read or says disabled', async () => {
    const backend = makeBackend(BILLING_ME_ACTIVE);
    backend.getConfig.mockResolvedValue(null);
    const { result } = renderHook(() => useBillingAccess(backend, 'acct-1'));
    await waitFor(() => expect(result.current.access.status).toBe('on'));
    expect(on(result.current.access).config.plans).toEqual([]);

    const anonymous = makeBackend(BILLING_ME_ACTIVE);
    anonymous.getConfig.mockResolvedValue({ enabled: false, termsVersion: '', plans: [] });
    const second = renderHook(() => useBillingAccess(anonymous, 'acct-1'));
    await waitFor(() => expect(second.result.current.access.status).toBe('on'));
  });

  it('reads again for another account and is unknown in between', async () => {
    const backend = makeBackend(BILLING_ME_ACTIVE);
    const { result, rerender } = renderHook(({ id }: { id: string }) => useBillingAccess(backend, id), { initialProps: { id: 'acct-1' } });
    await waitFor(() => expect(result.current.access.status).toBe('on'));
    backend.getMe.mockResolvedValue(ok({ ...BILLING_ME_NONE, enabled: false }));
    rerender({ id: 'acct-2' });
    expect(result.current.access).toEqual({ status: 'loading' });
    await waitFor(() => expect(result.current.access.status).toBe('off'));
  });
});

describe('useBillingAccess state', () => {
  async function mounted(me: BillingMe, checkoutReturn: 'success' | 'canceled' | null = null) {
    const backend = makeBackend(me);
    const hook = renderHook(() => useBillingAccess(backend, 'acct-1', checkoutReturn));
    for (let i = 0; i < 4; i += 1) await act(async () => { await Promise.resolve(); });
    return { backend, ...hook };
  }

  it('takes the state a change answered with, and stamps when', async () => {
    const { result } = await mounted(BILLING_ME_ACTIVE);
    const before = on(result.current.access).readAt;
    act(() => result.current.controller.setMe(BILLING_ME_CANCELING));
    expect(on(result.current.access).me).toBe(BILLING_ME_CANCELING);
    expect(on(result.current.access).readAt).toBeGreaterThanOrEqual(before);
  });

  it('reload shows the new state, keeps the shown one when the read fails, and turns off when billing was switched off', async () => {
    const { backend, result } = await mounted(BILLING_ME_ACTIVE);
    backend.getMe.mockResolvedValue(ok(BILLING_ME_CANCELING));
    await act(async () => { await result.current.controller.reload(); });
    expect(on(result.current.access).me).toBe(BILLING_ME_CANCELING);

    backend.getMe.mockResolvedValue(fail(502, 'offline'));
    await act(async () => { await result.current.controller.reload(); });
    expect(on(result.current.access).me).toBe(BILLING_ME_CANCELING);

    backend.getMe.mockResolvedValue(ok({ ...BILLING_ME_NONE, enabled: false }));
    await act(async () => { await result.current.controller.reload(); });
    expect(result.current.access).toEqual({ status: 'off' });
  });

  it('reload turns billing on for an account it was off for, once the account says so', async () => {
    const { backend, result } = await mounted({ ...BILLING_ME_NONE, enabled: false });
    expect(result.current.access).toEqual({ status: 'off' });
    await act(async () => { await result.current.controller.reload(); });
    expect(result.current.access).toEqual({ status: 'off' });
    expect(backend.getConfig).not.toHaveBeenCalled();

    backend.getMe.mockResolvedValue(ok(BILLING_ME_NONE));
    await act(async () => { await result.current.controller.reload(); });
    expect(on(result.current.access)).toMatchObject({ me: BILLING_ME_NONE, config: BILLING_CONFIG, waiting: null });
  });

  it('reload asks nothing for a signed-out visitor or while the first read is out', async () => {
    const signedOut = makeBackend(BILLING_ME_ACTIVE);
    const none = renderHook(() => useBillingAccess(signedOut, null));
    await act(async () => { await none.result.current.controller.reload(); });
    expect(signedOut.getMe).not.toHaveBeenCalled();

    const slow = makeBackend(BILLING_ME_ACTIVE);
    slow.getMe.mockReturnValue(new Promise(() => {}));
    const loading = renderHook(() => useBillingAccess(slow, 'acct-1'));
    await act(async () => { await loading.result.current.controller.reload(); });
    expect(slow.getMe).toHaveBeenCalledTimes(1);
  });

  it('reloadConfig swaps the config and keeps it when the read fails', async () => {
    const { backend, result } = await mounted(BILLING_ME_NONE);
    backend.getConfig.mockResolvedValue(BILLING_CONFIG_TRIAL);
    await act(async () => { await result.current.controller.reloadConfig(); });
    expect(on(result.current.access).config).toBe(BILLING_CONFIG_TRIAL);
    backend.getConfig.mockResolvedValue(null);
    await act(async () => { await result.current.controller.reloadConfig(); });
    expect(on(result.current.access).config).toBe(BILLING_CONFIG_TRIAL);
  });

  it('a change that lands after an account switch touches nothing', async () => {
    const backend = makeBackend(BILLING_ME_ACTIVE);
    const { result, rerender } = renderHook(({ id }: { id: string }) => useBillingAccess(backend, id), { initialProps: { id: 'acct-1' } });
    await waitFor(() => expect(result.current.access.status).toBe('on'));
    const stale = result.current.controller;
    backend.getMe.mockResolvedValue(ok(BILLING_ME_NONE));
    rerender({ id: 'acct-2' });
    await waitFor(() => expect(result.current.access.status).toBe('on'));
    act(() => stale.setMe(BILLING_ME_CANCELING));
    expect(on(result.current.access).me).toBe(BILLING_ME_NONE);
  });
});

describe('useBillingAccess checkout wait', () => {
  async function mountedFake(me: BillingMe, checkoutReturn: 'success' | 'canceled' | null = null, surface: BillingSurface = 'app') {
    vi.useFakeTimers();
    const backend = makeBackend(me, surface);
    const hook = renderHook(() => useBillingAccess(backend, 'acct-1', checkoutReturn));
    for (let i = 0; i < 4; i += 1) await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    return { backend, ...hook };
  }

  it('waits from the state shown, polls on the interval with a read timeout, and stops at the change', async () => {
    const { backend, result } = await mountedFake(BILLING_ME_NONE);
    await act(async () => { await result.current.controller.checkout(PLAN); });
    expect(on(result.current.access).waiting).toEqual({ baseline: BILLING_ME_NONE, activating: false, checkoutUrl: CHECKOUT_URL });
    const reads = backend.getMe.mock.calls.length;

    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS); });
    expect(backend.getMe).toHaveBeenCalledTimes(reads + 1);
    expect(backend.getMe).toHaveBeenLastCalledWith({ timeoutMs: BILLING_POLL_READ_TIMEOUT_MS });

    backend.getMe.mockResolvedValue(ok(BILLING_ME_ACTIVE));
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS); });
    expect(on(result.current.access)).toMatchObject({ me: BILLING_ME_ACTIVE, waiting: null, timedOut: false });

    const after = backend.getMe.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS * 5); });
    expect(backend.getMe).toHaveBeenCalledTimes(after);
  });

  it('stops when told to, and reads no more', async () => {
    const { backend, result } = await mountedFake(BILLING_ME_NONE);
    await act(async () => { await result.current.controller.checkout(PLAN); });
    act(() => result.current.controller.stopWaiting());
    const reads = backend.getMe.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS * 5); });
    expect(backend.getMe).toHaveBeenCalledTimes(reads);
    expect(on(result.current.access)).toMatchObject({ waiting: null, timedOut: false });
  });

  it('gives up after the timeout, says so, and a new wait clears that', async () => {
    const { backend, result } = await mountedFake(BILLING_ME_NONE);
    await act(async () => { await result.current.controller.checkout(PLAN); });
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_TIMEOUT_MS); });
    expect(on(result.current.access)).toMatchObject({ waiting: null, timedOut: true });
    const reads = backend.getMe.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS * 5); });
    expect(backend.getMe).toHaveBeenCalledTimes(reads);

    await act(async () => { await result.current.controller.checkout(PLAN); });
    expect(on(result.current.access).timedOut).toBe(false);
    act(() => result.current.controller.stopWaiting());
    act(() => result.current.controller.clearTimedOut());
    expect(on(result.current.access).timedOut).toBe(false);
  });

  it('gives up at the timeout even when every read hangs', async () => {
    const { backend, result } = await mountedFake(BILLING_ME_NONE);
    backend.getMe.mockReturnValue(new Promise(() => {}));
    await act(async () => { await result.current.controller.checkout(PLAN); });
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_TIMEOUT_MS + BILLING_POLL_READ_TIMEOUT_MS + BILLING_POLL_INTERVAL_MS); });
    expect(on(result.current.access)).toMatchObject({ waiting: null, timedOut: true });
  });

  it('after a paid checkout return, waits unless a subscription already runs', async () => {
    const none = await mountedFake(BILLING_ME_NONE, 'success');
    expect(on(none.result.current.access).waiting).toEqual({ baseline: BILLING_ME_NONE, activating: true, checkoutUrl: null });
    none.unmount();

    const ended = await mountedFake(BILLING_ME_CANCELED, 'success');
    expect(on(ended.result.current.access).waiting).toEqual({ baseline: BILLING_ME_CANCELED, activating: true, checkoutUrl: null });
    ended.unmount();

    const running = await mountedFake(BILLING_ME_ACTIVE, 'success');
    expect(on(running.result.current.access).waiting).toBeNull();
    running.unmount();

    const canceled = await mountedFake(BILLING_ME_NONE, 'canceled');
    expect(on(canceled.result.current.access).waiting).toBeNull();
  });

  it('a wait that finds billing switched off turns billing off', async () => {
    const { backend, result } = await mountedFake(BILLING_ME_NONE);
    await act(async () => { await result.current.controller.checkout(PLAN); });
    backend.getMe.mockResolvedValue(ok({ ...BILLING_ME_ACTIVE, enabled: false }));
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS); });
    expect(result.current.access).toEqual({ status: 'off' });
  });

  it('leaving the page stops the wait', async () => {
    const { backend, result, unmount } = await mountedFake(BILLING_ME_NONE);
    await act(async () => { await result.current.controller.checkout(PLAN); });
    unmount();
    const reads = backend.getMe.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS * 5); });
    expect(backend.getMe).toHaveBeenCalledTimes(reads);
  });
});

describe('useBillingAccess checkout', () => {
  async function mounted(me: BillingMe, surface: BillingSurface = 'app') {
    const backend = makeBackend(me, surface);
    const hook = renderHook(({ id }: { id: string }) => useBillingAccess(backend, id), { initialProps: { id: 'acct-1' } });
    await waitFor(() => expect(hook.result.current.access.status).toBe('on'));
    return { backend, ...hook };
  }
  const checkout = async (controller: { checkout: (plan: typeof PLAN) => Promise<unknown> }) => {
    let res: unknown;
    await act(async () => { res = await controller.checkout(PLAN); });
    return res;
  };

  it('in the app: sends the plan with the config terms version, opens the Stripe page and waits on it', async () => {
    const { backend, result, unmount } = await mounted(BILLING_ME_NONE);
    expect(await checkout(result.current.controller)).toEqual({ ok: true, mode: 'hosted' });
    expect(backend.checkout).toHaveBeenCalledExactlyOnceWith(PLAN.id, BILLING_CONFIG.termsVersion);
    expect(backend.openHosted).toHaveBeenCalledExactlyOnceWith(CHECKOUT_URL);
    expect(on(result.current.access).waiting).toEqual({ baseline: BILLING_ME_NONE, activating: false, checkoutUrl: CHECKOUT_URL });

    act(() => result.current.controller.reopenCheckout());
    expect(backend.openHosted.mock.calls).toEqual([[CHECKOUT_URL], [CHECKOUT_URL]]);
    expect(backend.checkout).toHaveBeenCalledTimes(1);
    unmount();
  });

  it('on the website: opens the Stripe page and does not wait', async () => {
    const { backend, result } = await mounted(BILLING_ME_NONE, 'web');
    expect(await checkout(result.current.controller)).toEqual({ ok: true, mode: 'hosted' });
    expect(backend.openHosted).toHaveBeenCalledExactlyOnceWith(CHECKOUT_URL);
    expect(on(result.current.access).waiting).toBeNull();
  });

  it('with no wait running, reopening opens nothing', async () => {
    const { backend, result } = await mounted(BILLING_ME_NONE);
    act(() => result.current.controller.reopenCheckout());
    expect(backend.openHosted).not.toHaveBeenCalled();
  });

  it.each(['javascript:alert(1)', 'https://evil.example/pay', 'https://checkout.stripe.com.evil.example/c/pay'])('refuses the link %s: nothing opens and nothing is waited on', async (url) => {
    const { backend, result } = await mounted(BILLING_ME_NONE);
    backend.checkout.mockResolvedValueOnce(ok({ url }));
    expect(await checkout(result.current.controller)).toEqual({ ok: false, status: 0, code: null });
    expect(backend.openHosted).not.toHaveBeenCalled();
    expect(on(result.current.access).waiting).toBeNull();
  });

  it('a refusal keeps its code and opens nothing', async () => {
    const { backend, result } = await mounted(BILLING_ME_NONE);
    backend.checkout.mockResolvedValueOnce(fail(400, 'email_unverified'));
    expect(await checkout(result.current.controller)).toEqual({ ok: false, status: 400, code: 'email_unverified' });
    expect(backend.openHosted).not.toHaveBeenCalled();
    expect(on(result.current.access).waiting).toBeNull();
  });

  it('outdated terms read the config again, so the next start sends the new version', async () => {
    const { backend, result } = await mounted(BILLING_ME_NONE);
    backend.checkout.mockResolvedValueOnce(fail(400, 'terms_outdated'));
    backend.getConfig.mockResolvedValue({ ...BILLING_CONFIG, termsVersion: 'next' });
    await checkout(result.current.controller);
    await waitFor(() => expect(on(result.current.access).config.termsVersion).toBe('next'));
    await checkout(result.current.controller);
    expect(backend.checkout).toHaveBeenLastCalledWith(PLAN.id, 'next');
  });

  it('already subscribed reads the account again and shows the subscription', async () => {
    const { backend, result } = await mounted(BILLING_ME_NONE);
    backend.checkout.mockResolvedValueOnce(fail(409, 'already_subscribed'));
    backend.getMe.mockResolvedValue(ok(BILLING_ME_ACTIVE));
    await checkout(result.current.controller);
    await waitFor(() => expect(on(result.current.access).me).toBe(BILLING_ME_ACTIVE));
  });

  it('starts one checkout at a time', async () => {
    const { backend, result } = await mounted(BILLING_ME_NONE, 'web');
    let finish: (value: BillingResult<{ url: string }>) => void = () => {};
    backend.checkout.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const first = result.current.controller.checkout(PLAN);
    expect(await result.current.controller.checkout(PLAN)).toBeNull();
    await act(async () => { finish(ok({ url: CHECKOUT_URL })); await first; });
    expect(backend.checkout).toHaveBeenCalledTimes(1);
    expect(await checkout(result.current.controller)).toEqual({ ok: true, mode: 'hosted' });
  });

  it('a start for an account that has left does nothing, and one answered after the switch opens nothing', async () => {
    const { backend, result, rerender } = await mounted(BILLING_ME_NONE, 'web');
    const stale = result.current.controller;
    let finish: (value: BillingResult<BillingEmbedSession>) => void = () => {};
    backend.checkoutEmbedded.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const inFlight = stale.checkout(PLAN);
    rerender({ id: 'acct-2' });
    await waitFor(() => expect(result.current.access.status).toBe('on'));
    finish(ok(EMBED));
    expect(await inFlight).toBeNull();
    expect(on(result.current.access).embed).toBeNull();
    expect(backend.checkout).not.toHaveBeenCalled();
    expect(backend.openHosted).not.toHaveBeenCalled();

    expect(await stale.checkout(PLAN)).toBeNull();
    expect(backend.checkoutEmbedded).toHaveBeenCalledTimes(1);
  });
});

describe('useBillingAccess in-page form', () => {
  async function mountedFake(me: BillingMe, surface: BillingSurface = 'app') {
    vi.useFakeTimers();
    const backend = makeBackend(me, surface);
    backend.checkoutEmbedded.mockResolvedValue(ok(EMBED));
    backend.paymentMethodEmbedded.mockResolvedValue(ok(EMBED));
    const hook = renderHook(() => useBillingAccess(backend, 'acct-1'));
    for (let i = 0; i < 4; i += 1) await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    return { backend, ...hook };
  }
  const run = async <T,>(call: () => Promise<T>) => {
    let res: T | undefined;
    await act(async () => { res = await call(); });
    return res;
  };
  const FRAME = { src: `https://api.hellonexus.com/billing/embed?parent=${encodeURIComponent(window.location.origin)}#cs=cs_test_secret`, origin: 'https://api.hellonexus.com' };

  it('checkout opens the form over the page: the terms version is sent, nothing leaves for Stripe and no browser wait shows', async () => {
    const { backend, result, unmount } = await mountedFake(BILLING_ME_NONE);
    expect(await run(() => result.current.controller.checkout(PLAN))).toEqual({ ok: true, mode: 'embedded' });

    expect(backend.checkoutEmbedded).toHaveBeenCalledExactlyOnceWith(PLAN.id, BILLING_CONFIG.termsVersion);
    expect(on(result.current.access).embed).toEqual({ ...FRAME, kind: 'checkout', plan: PLAN, baseline: BILLING_ME_NONE });
    expect(on(result.current.access).waiting).toBeNull();
    expect(backend.checkout).not.toHaveBeenCalled();
    expect(backend.openHosted).not.toHaveBeenCalled();
    unmount();
  });

  it('the account state stays the source of truth: it is polled while the form is open and closes it once the plan is there', async () => {
    const { backend, result } = await mountedFake(BILLING_ME_NONE);
    await run(() => result.current.controller.checkout(PLAN));
    const reads = backend.getMe.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS); });
    expect(backend.getMe).toHaveBeenCalledTimes(reads + 1);
    expect(on(result.current.access).embed).not.toBeNull();

    backend.getMe.mockResolvedValue(ok(BILLING_ME_ACTIVE));
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS); });
    expect(on(result.current.access)).toMatchObject({ me: BILLING_ME_ACTIVE, embed: null, waiting: null });
  });

  it('the form reporting done closes it and waits for the plan; it does not grant anything itself', async () => {
    const { backend, result } = await mountedFake(BILLING_ME_NONE);
    await run(() => result.current.controller.checkout(PLAN));
    act(() => result.current.controller.embedCompleted());

    expect(on(result.current.access)).toMatchObject({ me: BILLING_ME_NONE, embed: null, waiting: { baseline: BILLING_ME_NONE, activating: true, checkoutUrl: null } });
    backend.getMe.mockResolvedValue(ok(BILLING_ME_ACTIVE));
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS); });
    expect(on(result.current.access)).toMatchObject({ me: BILLING_ME_ACTIVE, waiting: null });
  });

  it('closing the form stops the polling and reads once more, in case the payment did go through', async () => {
    const { backend, result } = await mountedFake(BILLING_ME_NONE);
    await run(() => result.current.controller.checkout(PLAN));
    const reads = backend.getMe.mock.calls.length;
    backend.getMe.mockResolvedValue(ok(BILLING_ME_ACTIVE));
    await run(async () => { result.current.controller.closeEmbed(); });

    expect(backend.getMe).toHaveBeenCalledTimes(reads + 1);
    expect(on(result.current.access)).toMatchObject({ me: BILLING_ME_ACTIVE, embed: null, waiting: null });
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS * 5); });
    expect(backend.getMe).toHaveBeenCalledTimes(reads + 1);
  });

  it('a form left open past the poll timeout stays open, with no timeout notice', async () => {
    const { result } = await mountedFake(BILLING_ME_NONE);
    await run(() => result.current.controller.checkout(PLAN));
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_TIMEOUT_MS + BILLING_POLL_INTERVAL_MS); });
    expect(on(result.current.access).embed).not.toBeNull();
    expect(on(result.current.access).timedOut).toBe(false);
  });

  it('a refusal with a reason is reported and nothing opens, here or at Stripe', async () => {
    const { backend, result } = await mountedFake(BILLING_ME_NONE);
    backend.checkoutEmbedded.mockResolvedValue(fail(400, 'email_unverified'));
    expect(await run(() => result.current.controller.checkout(PLAN))).toEqual({ ok: false, status: 400, code: 'email_unverified' });
    expect(on(result.current.access).embed).toBeNull();
    expect(backend.checkout).not.toHaveBeenCalled();
  });

  it.each([
    ['an api that does not know the embedded mode', fail(400, null)],
    ['an api that says the form is unavailable', fail(503, 'embedded_unavailable')],
    ['a page that is not https', ok({ clientSecret: 'cs_test_secret', embedUrl: 'http://api.hellonexus.com/billing/embed' })],
    ['a page on another origin', ok({ clientSecret: 'cs_test_secret', embedUrl: 'https://evil.example/billing/embed' })],
    ['a page on a lookalike origin', ok({ clientSecret: 'cs_test_secret', embedUrl: 'https://api.hellonexus.com.evil.example/billing/embed' })],
    ['a page on this machine', ok({ clientSecret: 'cs_test_secret', embedUrl: 'http://localhost:3000/billing/embed' })],
    ['a page address with credentials', ok({ clientSecret: 'cs_test_secret', embedUrl: 'https://user:pw@api.hellonexus.com/billing/embed' })],
    ['no session secret', ok({ clientSecret: '', embedUrl: 'https://api.hellonexus.com/billing/embed' })],
    ['a script address', ok({ clientSecret: 'cs_test_secret', embedUrl: 'javascript:alert(1)' })],
  ])('%s: nothing is framed and the Stripe-hosted page opens instead', async (_name, answer) => {
    const { backend, result, unmount } = await mountedFake(BILLING_ME_NONE);
    backend.checkoutEmbedded.mockResolvedValue(answer as BillingResult<BillingEmbedSession>);
    expect(await run(() => result.current.controller.checkout(PLAN))).toEqual({ ok: true, mode: 'hosted' });
    expect(on(result.current.access).embed).toBeNull();
    expect(backend.openHosted).toHaveBeenCalledExactlyOnceWith(CHECKOUT_URL);
    expect(on(result.current.access).waiting).toMatchObject({ activating: false, checkoutUrl: CHECKOUT_URL });
    unmount();
  });

  it('another checkout holding the lock is reported as such, with no detour to the browser', async () => {
    const { backend, result } = await mountedFake(BILLING_ME_NONE);
    backend.checkoutEmbedded.mockResolvedValue(fail(409, 'checkout_in_progress'));
    expect(await run(() => result.current.controller.checkout(PLAN))).toEqual({ ok: false, status: 409, code: 'checkout_in_progress' });
    expect(backend.checkout).not.toHaveBeenCalled();
    expect(on(result.current.access)).toMatchObject({ embed: null, waiting: null });
  });

  it('Open in browser swaps the form for the Stripe page and the browser wait; a start that fails keeps the form', async () => {
    const { backend, result, unmount } = await mountedFake(BILLING_ME_NONE);
    await run(() => result.current.controller.checkout(PLAN));
    backend.checkout.mockResolvedValueOnce(fail(502, 'offline'));
    expect(await run(() => result.current.controller.openEmbedInBrowser())).toEqual({ ok: false, status: 502, code: 'offline' });
    expect(on(result.current.access).embed).not.toBeNull();

    expect(await run(() => result.current.controller.openEmbedInBrowser())).toEqual({ ok: true, mode: 'hosted' });
    expect(backend.checkout).toHaveBeenLastCalledWith(PLAN.id, BILLING_CONFIG.termsVersion);
    expect(backend.openHosted).toHaveBeenCalledExactlyOnceWith(CHECKOUT_URL);
    expect(on(result.current.access)).toMatchObject({ embed: null, waiting: { activating: false, checkoutUrl: CHECKOUT_URL } });
    unmount();
  });

  it('on the website the fallback leaves for Stripe and waits on nothing', async () => {
    const { backend, result } = await mountedFake(BILLING_ME_NONE, 'web');
    await run(() => result.current.controller.checkout(PLAN));
    await run(() => result.current.controller.openEmbedInBrowser());
    expect(backend.openHosted).toHaveBeenCalledExactlyOnceWith(CHECKOUT_URL);
    expect(on(result.current.access)).toMatchObject({ embed: null, waiting: null });
  });

  it('the card change opens as a form, is not polled, and reads the account once it reports done', async () => {
    const { backend, result } = await mountedFake(BILLING_ME_ACTIVE);
    expect(await run(() => result.current.controller.changeCard())).toEqual({ ok: true, mode: 'embedded' });
    expect(on(result.current.access).embed).toEqual({ ...FRAME, kind: 'card', plan: null, baseline: BILLING_ME_ACTIVE });
    expect(backend.paymentMethod).not.toHaveBeenCalled();

    const reads = backend.getMe.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS * 3); });
    expect(backend.getMe).toHaveBeenCalledTimes(reads);

    await run(async () => { result.current.controller.embedCompleted(); });
    expect(backend.getMe).toHaveBeenCalledTimes(reads + 1);
    expect(on(result.current.access)).toMatchObject({ embed: null, waiting: null });
  });

  it('the card change falls back to the Stripe page, with no wait, and refuses a page that is not Stripe', async () => {
    const { backend, result } = await mountedFake(BILLING_ME_ACTIVE);
    backend.paymentMethodEmbedded.mockResolvedValue(fail(400, null));
    expect(await run(() => result.current.controller.changeCard())).toEqual({ ok: true, mode: 'hosted' });
    expect(backend.openHosted).toHaveBeenCalledExactlyOnceWith(PORTAL_URL);
    expect(on(result.current.access)).toMatchObject({ embed: null, waiting: null });

    backend.paymentMethod.mockResolvedValueOnce(ok({ url: 'https://evil.example/portal' }));
    expect(await run(() => result.current.controller.changeCard())).toEqual({ ok: false, status: 0, code: null });
    expect(backend.openHosted).toHaveBeenCalledTimes(1);
  });

  it('nothing happens to a form that is not open', async () => {
    const { backend, result } = await mountedFake(BILLING_ME_NONE);
    const reads = backend.getMe.mock.calls.length;
    await run(async () => { result.current.controller.embedCompleted(); result.current.controller.closeEmbed(); });
    expect(await run(() => result.current.controller.openEmbedInBrowser())).toBeNull();
    expect(backend.getMe).toHaveBeenCalledTimes(reads);
    expect(on(result.current.access)).toMatchObject({ embed: null, waiting: null });
  });
});
