import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WingmanStatus } from '../api/wingman';
import { BILLING_CONFIG, BILLING_ME_ACTIVE, BILLING_ME_NONE } from '../api/billingMock';

const fetchCloudAccounts = vi.fn();
vi.mock('../api/cloud', () => ({ fetchCloudAccounts: () => fetchCloudAccounts() }));
const getMe = vi.fn();
vi.mock('../api/localBillingBackend', () => ({
  localBillingBackend: { surface: 'app', getMe: () => getMe(), getConfig: async () => BILLING_CONFIG },
}));
vi.mock('../lib/devTools', () => ({ DEV_TOOLS: true }));

import { useAppBillingLoader } from '../lib/appBilling';
import { useRefreshOnBillingChange, useWingmanCloud } from './useWingmanCloud';

const LOCAL = { id: 'ollama', label: 'Local', available: true, models: [{ id: 'q', label: 'Q' }] };
const CLOUD = { id: 'nexus-cloud', label: 'Wingman Cloud', available: false, models: [{ id: 'auto', label: 'Automatic' }] };
const status = (overrides: Partial<WingmanStatus> = {}): WingmanStatus => ({
  enabled: true, available: false, busy: false, provider: CLOUD.id, model: 'auto', effort: 'medium', providers: [LOCAL, CLOUD], reason: 'not_entitled', ...overrides,
});

/** The hook under the dashboard's loader, which is what points the app's billing state at the account. */
const mount = (enabled: boolean, st: WingmanStatus, accountId: string | null = 'acct-1') => renderHook(() => {
  useAppBillingLoader(accountId, true);
  return useWingmanCloud(enabled, st);
});

beforeEach(() => {
  vi.clearAllMocks();
  fetchCloudAccounts.mockResolvedValue({ accounts: [], activeAccountId: 'acct-1' });
  getMe.mockResolvedValue({ ok: true, data: BILLING_ME_NONE });
});

describe('useWingmanCloud', () => {
  it('does not ask who is signed in while disabled or while the service lists no cloud provider', async () => {
    const off = mount(false, status());
    await act(async () => { await Promise.resolve(); });
    off.unmount();
    const local = mount(true, status({ provider: LOCAL.id, providers: [LOCAL] }));
    await act(async () => { await Promise.resolve(); });
    expect(fetchCloudAccounts).not.toHaveBeenCalled();
    expect(local.result.current).toMatchObject({ unavailable: null, canOpenBilling: false, billingReadAt: 0 });
  });

  it('links to Billing only while billing exists for the account', async () => {
    const on = mount(true, status());
    await waitFor(() => expect(on.result.current.canOpenBilling).toBe(true));
    expect(on.result.current.unavailable).toEqual({ reason: 'not_entitled', resetsAt: null });
    expect(on.result.current.billingReadAt).toBeGreaterThan(0);
    on.unmount();

    getMe.mockResolvedValue({ ok: true, data: { ...BILLING_ME_NONE, enabled: false } });
    const off = mount(true, status());
    await waitFor(() => expect(getMe).toHaveBeenCalledTimes(2));
    await act(async () => { await Promise.resolve(); });
    expect(off.result.current.unavailable).toEqual({ reason: 'not_available', resetsAt: null });
    expect(off.result.current.canOpenBilling).toBe(false);
  });

  it('holds back the subscription copy until the account says billing exists for it', async () => {
    let answer: (value: unknown) => void = () => {};
    getMe.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const { result } = mount(true, status());
    expect(result.current.unavailable).toEqual({ reason: 'not_available', resetsAt: null });
    expect(result.current.canOpenBilling).toBe(false);
    answer({ ok: true, data: BILLING_ME_NONE });
    await waitFor(() => expect(result.current.unavailable).toEqual({ reason: 'not_entitled', resetsAt: null }));
    expect(result.current.canOpenBilling).toBe(true);
  });

  it('always links a signed-out user to the sign-in form', async () => {
    fetchCloudAccounts.mockResolvedValue({ accounts: [], activeAccountId: null });
    const { result } = mount(true, status({ reason: 'signed_out' }), null);
    await waitFor(() => expect(fetchCloudAccounts).toHaveBeenCalled());
    expect(result.current.unavailable).toEqual({ reason: 'signed_out', resetsAt: null });
    expect(result.current.canOpenBilling).toBe(true);
    expect(getMe).not.toHaveBeenCalled();
  });

  it('ignores the usage of an account billing is off for, and reads again on refresh', async () => {
    getMe.mockResolvedValue({ ok: true, data: { ...BILLING_ME_ACTIVE, enabled: false } });
    const { result } = mount(true, status({ available: true, reason: null }));
    await waitFor(() => expect(getMe).toHaveBeenCalledTimes(1));
    await act(async () => { await Promise.resolve(); });
    expect(result.current.usage).toBeNull();

    getMe.mockResolvedValue({ ok: true, data: BILLING_ME_ACTIVE });
    await act(async () => { await result.current.refresh(); });
    expect(result.current.usage).toEqual({ usedPercent: 42, resetsAt: '2027-01-10T00:00:00Z', exhausted: false });
  });
});

describe('useRefreshOnBillingChange', () => {
  it('reads again when the billing state changes, not on the first render or a rerender without a change', () => {
    const refresh = vi.fn(async () => {});
    const { rerender } = renderHook(({ at }: { at: number }) => useRefreshOnBillingChange(at, refresh), { initialProps: { at: 5 } });
    rerender({ at: 5 });
    expect(refresh).not.toHaveBeenCalled();
    rerender({ at: 9 });
    expect(refresh).toHaveBeenCalledTimes(1);
    rerender({ at: 9 });
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
