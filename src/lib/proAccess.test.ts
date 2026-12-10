import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BILLING_ME_ACTIVE, BILLING_ME_CANCELED, BILLING_ME_COMPLIMENTARY, BILLING_ME_NONE, BILLING_ME_PAST_DUE, BILLING_ME_TRIALING,
} from '../api/billingMock';
import { hasProAccess, noteBillingMe, useHasProAccess } from './proAccess';

afterEach(() => { act(() => noteBillingMe(null)); });

describe('hasProAccess', () => {
  it('is true for a paid or a complimentary plan', () => {
    expect(hasProAccess(BILLING_ME_ACTIVE)).toBe(true);
    expect(hasProAccess(BILLING_ME_TRIALING)).toBe(true);
    expect(hasProAccess(BILLING_ME_PAST_DUE)).toBe(true);
    expect(hasProAccess(BILLING_ME_COMPLIMENTARY)).toBe(true);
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
    act(() => noteBillingMe(BILLING_ME_ACTIVE));
    expect(result.current).toBe(true);
    act(() => noteBillingMe(BILLING_ME_CANCELED));
    expect(result.current).toBe(false);
    act(() => noteBillingMe(BILLING_ME_COMPLIMENTARY));
    expect(result.current).toBe(true);
    act(() => noteBillingMe(null));
    expect(result.current).toBe(false);
  });
});
