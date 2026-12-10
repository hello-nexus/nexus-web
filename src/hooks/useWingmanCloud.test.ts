import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WingmanStatus } from '../api/wingman';
import { BILLING_ME_ACTIVE, BILLING_ME_NONE } from '../api/billingMock';

const fetchCloudAccounts = vi.fn();
vi.mock('../api/cloud', () => ({ fetchCloudAccounts: () => fetchCloudAccounts() }));
const getMe = vi.fn();
vi.mock('../api/localBillingBackend', () => ({ localBillingBackend: { getMe: () => getMe() } }));

import { useWingmanCloud } from './useWingmanCloud';

const LOCAL = { id: 'ollama', label: 'Local', available: true, models: [{ id: 'q', label: 'Q' }] };
const CLOUD = { id: 'nexus-cloud', label: 'Wingman Cloud', available: false, models: [{ id: 'auto', label: 'Automatic' }] };
const status = (overrides: Partial<WingmanStatus> = {}): WingmanStatus => ({
  enabled: true, available: false, busy: false, provider: CLOUD.id, model: 'auto', effort: 'medium', providers: [LOCAL, CLOUD], reason: 'not_entitled', ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  fetchCloudAccounts.mockResolvedValue({ accounts: [], activeAccountId: 'acct-1' });
  getMe.mockResolvedValue({ ok: true, data: BILLING_ME_NONE });
});

describe('useWingmanCloud', () => {
  it('asks nothing while disabled or while the service lists no cloud provider', async () => {
    renderHook(() => useWingmanCloud(false, status()));
    renderHook(() => useWingmanCloud(true, status({ provider: LOCAL.id, providers: [LOCAL] })));
    await Promise.resolve();
    expect(getMe).not.toHaveBeenCalled();
    expect(fetchCloudAccounts).not.toHaveBeenCalled();
  });

  it('links to Billing only while billing exists for the account', async () => {
    const on = renderHook(() => useWingmanCloud(true, status()));
    await waitFor(() => expect(on.result.current.canOpenBilling).toBe(true));
    expect(on.result.current.unavailable).toEqual({ reason: 'not_entitled', resetsAt: null });

    getMe.mockResolvedValue({ ok: true, data: { ...BILLING_ME_NONE, enabled: false } });
    const off = renderHook(() => useWingmanCloud(true, status()));
    await waitFor(() => expect(off.result.current.unavailable).toEqual({ reason: 'not_available', resetsAt: null }));
    expect(off.result.current.canOpenBilling).toBe(false);
  });

  it('holds back the subscription copy until the account says billing exists for it', async () => {
    let answer: (value: unknown) => void = () => {};
    getMe.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const { result } = renderHook(() => useWingmanCloud(true, status()));
    expect(result.current.unavailable).toEqual({ reason: 'not_available', resetsAt: null });
    expect(result.current.canOpenBilling).toBe(false);
    answer({ ok: true, data: BILLING_ME_NONE });
    await waitFor(() => expect(result.current.unavailable).toEqual({ reason: 'not_entitled', resetsAt: null }));
    expect(result.current.canOpenBilling).toBe(true);
  });

  it('always links a signed-out user to the sign-in form', async () => {
    getMe.mockResolvedValue({ ok: false, status: 401, code: 'no_session' });
    const { result } = renderHook(() => useWingmanCloud(true, status({ reason: 'signed_out' })));
    await waitFor(() => expect(getMe).toHaveBeenCalled());
    expect(result.current.unavailable).toEqual({ reason: 'signed_out', resetsAt: null });
    expect(result.current.canOpenBilling).toBe(true);
  });

  it('ignores the usage of an account billing is off for, and reads again on refresh', async () => {
    getMe.mockResolvedValue({ ok: true, data: { ...BILLING_ME_ACTIVE, enabled: false } });
    const { result } = renderHook(() => useWingmanCloud(true, status({ available: true, reason: null })));
    await waitFor(() => expect(getMe).toHaveBeenCalledTimes(1));
    expect(result.current.usage).toBeNull();

    getMe.mockResolvedValue({ ok: true, data: BILLING_ME_ACTIVE });
    await result.current.refresh();
    await waitFor(() => expect(result.current.usage).toEqual({ usedPercent: 42, resetsAt: '2027-01-10T00:00:00Z', exhausted: false }));
  });
});
