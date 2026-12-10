import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { BillingBackend } from '../../../../api/billingBackend';
import { BILLING_ME_ACTIVE, BILLING_ME_NONE } from '../../../../api/billingMock';
import { useBillingEnabled } from './useBillingEnabled';

function makeBackend(answer: unknown) {
  const getMe = vi.fn(async () => answer);
  const getConfig = vi.fn();
  return { backend: { getMe, getConfig } as unknown as BillingBackend, getMe, getConfig };
}

describe('useBillingEnabled', () => {
  it('is true only once the account says billing is on, from one read and no config', async () => {
    const { backend, getMe, getConfig } = makeBackend({ ok: true, data: BILLING_ME_ACTIVE });
    const { result } = renderHook(() => useBillingEnabled(backend, 'acct-1'));
    expect(result.current).toBe(false);
    await waitFor(() => expect(result.current).toBe(true));
    expect(getMe).toHaveBeenCalledTimes(1);
    expect(getConfig).not.toHaveBeenCalled();
  });

  it('stays false when the account says it is off or cannot be read', async () => {
    const off = makeBackend({ ok: true, data: { ...BILLING_ME_NONE, enabled: false } });
    const first = renderHook(() => useBillingEnabled(off.backend, 'acct-1'));
    await waitFor(() => expect(off.getMe).toHaveBeenCalled());
    await act(async () => {});
    expect(first.result.current).toBe(false);

    const failing = makeBackend({ ok: false, status: 403, code: 'no_session' });
    const second = renderHook(() => useBillingEnabled(failing.backend, 'acct-1'));
    await act(async () => {});
    expect(second.result.current).toBe(false);
  });

  it('asks nothing while nobody is signed in', async () => {
    const { backend, getMe } = makeBackend({ ok: true, data: BILLING_ME_ACTIVE });
    const { result } = renderHook(() => useBillingEnabled(backend, null));
    await act(async () => {});
    expect(result.current).toBe(false);
    expect(getMe).not.toHaveBeenCalled();
  });

  it('is false again for another account until that account answers', async () => {
    const { backend, getMe } = makeBackend({ ok: true, data: BILLING_ME_ACTIVE });
    const { result, rerender } = renderHook(({ id }: { id: string }) => useBillingEnabled(backend, id), { initialProps: { id: 'acct-1' } });
    await waitFor(() => expect(result.current).toBe(true));
    getMe.mockResolvedValue({ ok: true, data: { ...BILLING_ME_NONE, enabled: false } });
    rerender({ id: 'acct-2' });
    expect(result.current).toBe(false);
    await act(async () => {});
    expect(result.current).toBe(false);
  });
});
