import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BillingBackend, BillingMe, BillingResult } from '../../../../api/billingBackend';
import {
  BILLING_CONFIG, BILLING_CONFIG_TRIAL, BILLING_ME_ACTIVE, BILLING_ME_CANCELED, BILLING_ME_CANCELING, BILLING_ME_NONE,
} from '../../../../api/billingMock';
import { BILLING_POLL_INTERVAL_MS, BILLING_POLL_READ_TIMEOUT_MS, BILLING_POLL_TIMEOUT_MS } from './billingPoll';
import { useBillingAccess, type BillingOn } from './useBillingAccess';

const ok = <T,>(data: T): BillingResult<T> => ({ ok: true, data });
const fail = (status: number, code: string | null): BillingResult<never> => ({ ok: false, status, code });

function makeBackend(me: BillingMe) {
  return {
    surface: 'app',
    getConfig: vi.fn(async () => BILLING_CONFIG as typeof BILLING_CONFIG | null),
    getMe: vi.fn<BillingBackend['getMe']>(async () => ok(me)),
    checkout: vi.fn(),
    cancel: vi.fn(),
    resume: vi.fn(),
    withdraw: vi.fn(),
    paymentMethod: vi.fn(),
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
  async function mountedFake(me: BillingMe, checkoutReturn: 'success' | 'canceled' | null = null) {
    vi.useFakeTimers();
    const backend = makeBackend(me);
    const hook = renderHook(() => useBillingAccess(backend, 'acct-1', checkoutReturn));
    for (let i = 0; i < 4; i += 1) await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    return { backend, ...hook };
  }

  it('waits from the state shown, polls on the interval with a read timeout, and stops at the change', async () => {
    const { backend, result } = await mountedFake(BILLING_ME_NONE);
    act(() => result.current.controller.startWaiting());
    expect(on(result.current.access).waiting).toEqual({ baseline: BILLING_ME_NONE, activating: false });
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
    act(() => result.current.controller.startWaiting());
    act(() => result.current.controller.stopWaiting());
    const reads = backend.getMe.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS * 5); });
    expect(backend.getMe).toHaveBeenCalledTimes(reads);
    expect(on(result.current.access)).toMatchObject({ waiting: null, timedOut: false });
  });

  it('gives up after the timeout, says so, and a new wait clears that', async () => {
    const { backend, result } = await mountedFake(BILLING_ME_NONE);
    act(() => result.current.controller.startWaiting());
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_TIMEOUT_MS); });
    expect(on(result.current.access)).toMatchObject({ waiting: null, timedOut: true });
    const reads = backend.getMe.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS * 5); });
    expect(backend.getMe).toHaveBeenCalledTimes(reads);

    act(() => result.current.controller.startWaiting());
    expect(on(result.current.access).timedOut).toBe(false);
    act(() => result.current.controller.stopWaiting());
    act(() => result.current.controller.clearTimedOut());
    expect(on(result.current.access).timedOut).toBe(false);
  });

  it('gives up at the timeout even when every read hangs', async () => {
    const { backend, result } = await mountedFake(BILLING_ME_NONE);
    backend.getMe.mockReturnValue(new Promise(() => {}));
    act(() => result.current.controller.startWaiting());
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_TIMEOUT_MS + BILLING_POLL_READ_TIMEOUT_MS + BILLING_POLL_INTERVAL_MS); });
    expect(on(result.current.access)).toMatchObject({ waiting: null, timedOut: true });
  });

  it('after a paid checkout return, waits unless a subscription already runs', async () => {
    const none = await mountedFake(BILLING_ME_NONE, 'success');
    expect(on(none.result.current.access).waiting).toEqual({ baseline: BILLING_ME_NONE, activating: true });
    none.unmount();

    const ended = await mountedFake(BILLING_ME_CANCELED, 'success');
    expect(on(ended.result.current.access).waiting).toEqual({ baseline: BILLING_ME_CANCELED, activating: true });
    ended.unmount();

    const running = await mountedFake(BILLING_ME_ACTIVE, 'success');
    expect(on(running.result.current.access).waiting).toBeNull();
    running.unmount();

    const canceled = await mountedFake(BILLING_ME_NONE, 'canceled');
    expect(on(canceled.result.current.access).waiting).toBeNull();
  });

  it('a wait that finds billing switched off turns billing off', async () => {
    const { backend, result } = await mountedFake(BILLING_ME_NONE);
    act(() => result.current.controller.startWaiting());
    backend.getMe.mockResolvedValue(ok({ ...BILLING_ME_ACTIVE, enabled: false }));
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS); });
    expect(result.current.access).toEqual({ status: 'off' });
  });
});
