import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BillingMe, BillingResult } from '../api/billingBackend';
import { BILLING_CONFIG, BILLING_ME_ACTIVE, BILLING_ME_COMPLIMENTARY, BILLING_ME_NONE } from '../api/billingMock';

const CHECKOUT_URL = 'https://checkout.stripe.com/c/pay/cs_test_1';
const ok = <T,>(data: T): BillingResult<T> => ({ ok: true, data });

const backend = vi.hoisted(() => ({
  getMe: vi.fn(),
  getConfig: vi.fn(),
  checkout: vi.fn(),
  openHosted: vi.fn(),
}));
vi.mock('../api/localBillingBackend', () => ({
  localBillingBackend: {
    surface: 'app',
    getMe: (...args: unknown[]) => backend.getMe(...args),
    getConfig: () => backend.getConfig(),
    checkout: (...args: unknown[]) => backend.checkout(...args),
    checkoutEmbedded: async () => ({ ok: false, status: 400, code: null }),
    allowsEmbedOrigin: (origin: string) => origin === 'https://api.hellonexus.com',
    openHosted: (...args: unknown[]) => backend.openHosted(...args),
  },
}));

const build = vi.hoisted(() => ({ devTools: true, internalAlpha: false, official: true }));
vi.mock('./devTools', () => ({ get DEV_TOOLS() { return build.devTools; } }));
vi.mock('./internalAlpha', () => ({ get INTERNAL_ALPHA() { return build.internalAlpha; } }));
vi.mock('./wingmanBuild', () => ({ get WINGMAN_BUILD() { return build.devTools || build.internalAlpha; } }));
vi.mock('./officialBuild', () => ({ get OFFICIAL_BUILD() { return build.official; } }));

import { useAppBilling, useAppBillingLoader, useHasProAccess } from './appBillingLive';

function mount(accountId: string | null, online = true) {
  return renderHook(({ id, up }: { id: string | null; up: boolean }) => {
    useAppBillingLoader(id, up);
    return { billing: useAppBilling(), pro: useHasProAccess() };
  }, { initialProps: { id: accountId, up: online } });
}

const settle = async () => { await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 0); }); }); };

beforeEach(() => {
  build.devTools = true;
  build.internalAlpha = false;
  build.official = true;
  backend.getMe.mockReset().mockResolvedValue(ok<BillingMe>(BILLING_ME_ACTIVE));
  backend.getConfig.mockReset().mockResolvedValue(BILLING_CONFIG);
  backend.checkout.mockReset().mockResolvedValue(ok({ url: CHECKOUT_URL }));
  backend.openHosted.mockReset();
});

describe('useAppBillingLoader', () => {
  it('reads the signed-in account once and serves it to every reader', async () => {
    const { result } = mount('acct-1');
    expect(result.current.billing.access).toEqual({ status: 'loading' });
    expect(result.current.pro).toBe(false);
    await waitFor(() => expect(result.current.billing.access.status).toBe('on'));
    expect(result.current.pro).toBe(true);

    const second = renderHook(() => useHasProAccess());
    expect(second.result.current).toBe(true);
    expect(backend.getMe).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['signed out', null, true],
    ['offline', 'acct-1', false],
  ])('asks nothing while %s: billing is off', async (_name, id, online) => {
    const { result } = mount(id, online);
    await settle();
    expect(result.current.billing.access).toEqual({ status: 'off' });
    expect(result.current.pro).toBe(false);
    expect(backend.getMe).not.toHaveBeenCalled();
    expect(backend.getConfig).not.toHaveBeenCalled();
  });

  it('asks nothing in a build with neither dev tools nor the internal-alpha flag', async () => {
    build.devTools = false;
    const { result } = mount('acct-1');
    await settle();
    expect(result.current.billing.access).toEqual({ status: 'off' });
    expect(backend.getMe).not.toHaveBeenCalled();
  });

  it('asks nothing in a build without the build credential, dev tools or not', async () => {
    build.official = false;
    build.internalAlpha = true;
    const { result } = mount('acct-1');
    await settle();
    expect(result.current.billing.access).toEqual({ status: 'off' });
    expect(backend.getMe).not.toHaveBeenCalled();
  });

  it('reads in an internal alpha build with dev tools off', async () => {
    build.devTools = false;
    build.internalAlpha = true;
    const { result } = mount('acct-1');
    await waitFor(() => expect(result.current.pro).toBe(true));
  });

  it('is off for an account billing is not enabled for, whatever plan it reports', async () => {
    backend.getMe.mockResolvedValue(ok({ ...BILLING_ME_ACTIVE, enabled: false }));
    const { result } = mount('acct-1');
    await settle();
    expect(result.current.billing.access).toEqual({ status: 'off' });
    expect(result.current.pro).toBe(false);
    expect(backend.getConfig).not.toHaveBeenCalled();
  });

  it('drops the answer for an account that signed out while it was being read', async () => {
    let answer: (value: BillingResult<BillingMe>) => void = () => {};
    backend.getMe.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    const { result, rerender } = mount('acct-1');
    rerender({ id: null, up: true });
    await act(async () => { answer(ok(BILLING_ME_ACTIVE)); });
    await settle();
    expect(result.current.billing.access).toEqual({ status: 'off' });
    expect(result.current.pro).toBe(false);
  });

  it('follows an account switch: unknown in between, then the new account\'s plan', async () => {
    const { result, rerender } = mount('acct-1');
    await waitFor(() => expect(result.current.pro).toBe(true));
    backend.getMe.mockResolvedValue(ok(BILLING_ME_NONE));
    rerender({ id: 'acct-2', up: true });
    expect(result.current.pro).toBe(false);
    await waitFor(() => expect(result.current.billing.access.status).toBe('on'));
    expect(result.current.pro).toBe(false);
  });

  it('turns off when the service goes offline and reads again when it is back', async () => {
    const { result, rerender } = mount('acct-1');
    await waitFor(() => expect(result.current.pro).toBe(true));
    rerender({ id: 'acct-1', up: false });
    expect(result.current.billing.access).toEqual({ status: 'off' });
    backend.getMe.mockResolvedValue(ok(BILLING_ME_COMPLIMENTARY));
    rerender({ id: 'acct-1', up: true });
    await waitFor(() => expect(result.current.pro).toBe(true));
    expect(backend.getMe).toHaveBeenCalledTimes(2);
  });

  it('is off again once the dashboard is gone', async () => {
    const { result, unmount } = mount('acct-1');
    await waitFor(() => expect(result.current.pro).toBe(true));
    unmount();
    const { result: later } = renderHook(() => useHasProAccess());
    expect(later.current).toBe(false);
  });
});

describe('useAppBilling', () => {
  it('a checkout started by one reader is the wait every reader sees', async () => {
    backend.getMe.mockResolvedValue(ok(BILLING_ME_NONE));
    const { result, unmount } = mount('acct-1');
    await waitFor(() => expect(result.current.billing.access.status).toBe('on'));
    const other = renderHook(() => useAppBilling());

    await act(async () => { await result.current.billing.controller.checkout(BILLING_CONFIG.plans[0]); });

    expect(backend.checkout).toHaveBeenCalledExactlyOnceWith('pro', BILLING_CONFIG.termsVersion);
    expect(backend.openHosted).toHaveBeenCalledExactlyOnceWith(CHECKOUT_URL);
    expect(other.result.current.access).toMatchObject({ status: 'on', waiting: { activating: false, checkoutUrl: CHECKOUT_URL } });
    unmount();
  });
});
