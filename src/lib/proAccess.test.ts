import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BILLING_ME_ACTIVE, BILLING_ME_CANCELED, BILLING_ME_COMPLIMENTARY, BILLING_ME_COMPLIMENTARY_SUBSCRIBED, BILLING_ME_NONE,
  BILLING_ME_PAST_DUE, BILLING_ME_TRIALING,
} from '../api/billingMock';
import { billingEpoch, hasProAccess, noteBillingMe, resetProAccess, useHasProAccess } from './proAccess';

afterEach(() => { act(() => resetProAccess()); });

describe('hasProAccess', () => {
  it('is true for a paid or a complimentary plan', () => {
    expect(hasProAccess(BILLING_ME_ACTIVE)).toBe(true);
    expect(hasProAccess(BILLING_ME_TRIALING)).toBe(true);
    expect(hasProAccess(BILLING_ME_PAST_DUE)).toBe(true);
    expect(hasProAccess(BILLING_ME_COMPLIMENTARY)).toBe(true);
    expect(hasProAccess(BILLING_ME_COMPLIMENTARY_SUBSCRIBED)).toBe(true);
  });

  it('is false without access, with billing off for the account, or with nothing read', () => {
    expect(hasProAccess(BILLING_ME_NONE)).toBe(false);
    expect(hasProAccess(BILLING_ME_CANCELED)).toBe(false);
    expect(hasProAccess({ ...BILLING_ME_ACTIVE, enabled: false })).toBe(false);
    expect(hasProAccess(null)).toBe(false);
  });
});

describe('useHasProAccess', () => {
  it('follows the last billing state the app read', () => {
    const { result } = renderHook(() => useHasProAccess());
    expect(result.current).toBe(false);
    act(() => noteBillingMe(BILLING_ME_ACTIVE, billingEpoch()));
    expect(result.current).toBe(true);
    act(() => noteBillingMe(BILLING_ME_CANCELED, billingEpoch()));
    expect(result.current).toBe(false);
    act(() => noteBillingMe(BILLING_ME_COMPLIMENTARY, billingEpoch()));
    expect(result.current).toBe(true);
    act(() => resetProAccess());
    expect(result.current).toBe(false);
  });

  it('drops a read that started before a sign-out: the account that left cannot bring the badge back', () => {
    const { result } = renderHook(() => useHasProAccess());
    const startedIn = billingEpoch();
    act(() => resetProAccess());
    act(() => noteBillingMe(BILLING_ME_ACTIVE, startedIn));
    expect(result.current).toBe(false);
  });

  it('drops a read that started for the previous account after a switch, and takes the new account\'s', () => {
    const { result } = renderHook(() => useHasProAccess());
    const first = billingEpoch();
    act(() => resetProAccess());
    const second = billingEpoch();
    act(() => noteBillingMe(BILLING_ME_NONE, second));
    act(() => noteBillingMe(BILLING_ME_ACTIVE, first));
    expect(result.current).toBe(false);
    act(() => noteBillingMe(BILLING_ME_ACTIVE, second));
    expect(result.current).toBe(true);
  });
});
