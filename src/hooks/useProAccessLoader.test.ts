import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BILLING_ME_ACTIVE } from '../api/billingMock';
import { billingEpoch, noteBillingMe, resetProAccess, useHasProAccess } from '../lib/proAccess';

// The fake backend does what the real one does: stamp the read with the epoch it started in.
const reads: Array<() => void> = [];
const getMe = vi.fn(() => {
  const startedIn = billingEpoch();
  return new Promise<void>((resolve) => {
    reads.push(() => { noteBillingMe(BILLING_ME_ACTIVE, startedIn); resolve(); });
  });
});
vi.mock('../api/localBillingBackend', () => ({ localBillingBackend: { getMe: () => getMe() } }));

import { useProAccessLoader } from './useProAccessLoader';

beforeEach(() => {
  vi.clearAllMocks();
  reads.length = 0;
});
afterEach(() => { act(() => resetProAccess()); });

function mount(id: string | null) {
  return renderHook(({ accountId }: { accountId: string | null }) => {
    useProAccessLoader(accountId);
    return useHasProAccess();
  }, { initialProps: { accountId: id } });
}

describe('useProAccessLoader', () => {
  it('asks nothing without an account', async () => {
    const { result } = mount(null);
    await act(async () => {});
    expect(getMe).not.toHaveBeenCalled();
    expect(result.current).toBe(false);
  });

  it('reads the signed-in account once and shows its Pro access', () => {
    const { result, rerender } = mount('acct-1');
    expect(getMe).toHaveBeenCalledTimes(1);
    act(() => reads[0]());
    expect(result.current).toBe(true);
    rerender({ accountId: 'acct-1' });
    expect(getMe).toHaveBeenCalledTimes(1);
  });

  it('forgets the account on sign-out', () => {
    const { result, rerender } = mount('acct-1');
    act(() => reads[0]());
    expect(result.current).toBe(true);
    rerender({ accountId: null });
    expect(result.current).toBe(false);
    expect(getMe).toHaveBeenCalledTimes(1);
  });

  it('a read still in flight at sign-out never re-shows the badge', () => {
    const { result, rerender } = mount('acct-1');
    rerender({ accountId: null });
    act(() => reads[0]());
    expect(result.current).toBe(false);
  });

  it('on an account switch reads again, and the old account\'s late answer is dropped', () => {
    const { result, rerender } = mount('acct-1');
    rerender({ accountId: 'acct-2' });
    expect(getMe).toHaveBeenCalledTimes(2);
    act(() => reads[0]());
    expect(result.current).toBe(false);
    act(() => reads[1]());
    expect(result.current).toBe(true);
  });
});
