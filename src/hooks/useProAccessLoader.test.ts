import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const getMe = vi.fn(async () => ({ ok: false, status: 0, code: null }));
vi.mock('../api/localBillingBackend', () => ({ localBillingBackend: { getMe: () => getMe() } }));
const noteBillingMe = vi.fn();
vi.mock('../lib/proAccess', () => ({ noteBillingMe: (...args: unknown[]) => noteBillingMe(...args) }));

import { useProAccessLoader } from './useProAccessLoader';

beforeEach(() => { vi.clearAllMocks(); });

describe('useProAccessLoader', () => {
  it('asks nothing without an account', async () => {
    renderHook(() => useProAccessLoader(null));
    await act(async () => {});
    expect(getMe).not.toHaveBeenCalled();
    expect(noteBillingMe).not.toHaveBeenCalled();
  });

  it('reads the signed-in account once, again for another account, and forgets on sign-out', async () => {
    const { rerender } = renderHook(({ id }: { id: string | null }) => useProAccessLoader(id), { initialProps: { id: 'acct-1' as string | null } });
    await act(async () => {});
    expect(getMe).toHaveBeenCalledTimes(1);

    rerender({ id: 'acct-1' });
    expect(getMe).toHaveBeenCalledTimes(1);

    rerender({ id: 'acct-2' });
    expect(noteBillingMe).toHaveBeenLastCalledWith(null);
    expect(getMe).toHaveBeenCalledTimes(2);

    noteBillingMe.mockClear();
    rerender({ id: null });
    expect(noteBillingMe).toHaveBeenCalledExactlyOnceWith(null);
    expect(getMe).toHaveBeenCalledTimes(2);
  });
});
