import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BILLING_CONFIG, BILLING_ME_ACTIVE, BILLING_ME_NONE } from '../api/billingMock';
import type { BillingAccess, BillingOn } from '../components/views/SettingsView/Account/billingSession';
import { useWingmanProIntent } from './useWingmanProIntent';
import { clearWingmanProIntent, hasWingmanProArrival, hasWingmanProIntent, markWingmanProIntent } from './wingmanProIntent';

let access: BillingAccess;
vi.mock('./appBilling', () => ({ useAppBilling: () => ({ access }) }));

const on = (over: Partial<BillingOn>): BillingOn => ({
  status: 'on', me: BILLING_ME_NONE, config: BILLING_CONFIG, readAt: 0, waiting: null, timedOut: false, embed: null, ...over,
});
const waiting = { baseline: BILLING_ME_NONE, activating: false, checkoutUrl: null };

beforeEach(() => { clearWingmanProIntent(); access = on({}); });

describe('useWingmanProIntent', () => {
  it('returns to Wingman when a sign-in completes with the intent held, and hands the intent over as an arrival', () => {
    markWingmanProIntent();
    const back = vi.fn();
    const { rerender } = renderHook(({ id }) => useWingmanProIntent(id, back), { initialProps: { id: null as string | null } });
    rerender({ id: 'a' });
    expect(back).toHaveBeenCalledTimes(1);
    expect(hasWingmanProIntent()).toBe(false);
    expect(hasWingmanProArrival()).toBe(true);
  });

  it('drops the intent on sign-out and on an account change', () => {
    for (const next of [null, 'b']) {
      markWingmanProIntent();
      const back = vi.fn();
      const { rerender, unmount } = renderHook(({ id }) => useWingmanProIntent(id, back), { initialProps: { id: 'a' as string | null } });
      rerender({ id: next });
      expect(hasWingmanProIntent()).toBe(false);
      expect(back).not.toHaveBeenCalled();
      unmount();
    }
  });

  it('drops the intent when an open checkout closes or a wait is stopped without the account turning Pro, but not when Pro arrives', () => {
    markWingmanProIntent();
    access = on({ waiting });
    const { rerender } = renderHook(() => useWingmanProIntent('a', vi.fn()));
    access = on({ waiting: null });
    rerender();
    expect(hasWingmanProIntent()).toBe(false);

    markWingmanProIntent();
    access = on({ waiting });
    rerender();
    access = on({ waiting: null, me: BILLING_ME_ACTIVE });
    rerender();
    expect(hasWingmanProIntent()).toBe(true);
  });
});
