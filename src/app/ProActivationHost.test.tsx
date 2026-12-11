import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BILLING_CONFIG, BILLING_ME_ACTIVE, BILLING_ME_NONE } from '../api/billingMock';
import type { BillingAccess, BillingOn } from '../components/views/SettingsView/Account/billingSession';
import { EXIT_MS, HOLD_MS } from '../components/common/ProCelebration/celebrationTiming';
import { ProActivationHost } from './ProActivationHost';

let access: BillingAccess;
vi.mock('../lib/appBilling', () => ({ useAppBilling: () => ({ access }) }));
vi.mock('../lib/i18n', () => ({ useTranslation: () => ({ language: 'en', t: (key: string) => key }) }));

const on = (over: Partial<BillingOn>): BillingOn => ({
  status: 'on', me: BILLING_ME_NONE, config: BILLING_CONFIG, readAt: 0, waiting: null, timedOut: false, embed: null, ...over,
});
const waiting = { baseline: BILLING_ME_NONE, activating: true, checkoutUrl: null };
const overlay = () => screen.queryByRole('dialog');

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: false } as MediaQueryList);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('ProActivationHost', () => {
  it('does not play for an account that is already Pro when the app loads', () => {
    access = on({ me: BILLING_ME_ACTIVE });
    const { rerender } = render(<ProActivationHost />);
    rerender(<ProActivationHost />);
    expect(overlay()).toBeNull();
  });

  it('plays once when a finished checkout turns the account Pro, ignores Escape, then reveals', () => {
    const onReveal = vi.fn();
    access = on({});
    const { rerender } = render(<ProActivationHost onReveal={onReveal} />);
    access = on({ waiting });
    rerender(<ProActivationHost onReveal={onReveal} />);
    expect(overlay()).toBeNull();
    access = on({ me: BILLING_ME_ACTIVE });
    rerender(<ProActivationHost onReveal={onReveal} />);
    expect(overlay()).not.toBeNull();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onReveal).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(HOLD_MS); });
    expect(onReveal).toHaveBeenCalledTimes(1);
    act(() => { vi.advanceTimersByTime(EXIT_MS); });
    expect(overlay()).toBeNull();

    // A later render of the same active state, or a second state read, does not replay it.
    access = on({ me: BILLING_ME_ACTIVE, readAt: 5 });
    rerender(<ProActivationHost onReveal={onReveal} />);
    expect(overlay()).toBeNull();
  });
});
