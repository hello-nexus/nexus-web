import { describe, expect, it } from 'vitest';
import { BILLING_CONFIG, BILLING_ME_ACTIVE, BILLING_ME_NONE } from '../api/billingMock';
import type { BillingOn } from '../components/views/SettingsView/Account/billingSession';
import { stepProActivation } from './proActivation';

const on = (over: Partial<BillingOn>): BillingOn => ({
  status: 'on', me: BILLING_ME_NONE, config: BILLING_CONFIG, readAt: 0, waiting: null, timedOut: false, embed: null, ...over,
});
const activating = { baseline: BILLING_ME_NONE, activating: true, checkoutUrl: null };

describe('stepProActivation', () => {
  it('fires on the step access appears after a finished checkout, once', () => {
    let step = stepProActivation(false, on({ waiting: activating }));
    expect(step).toEqual({ armed: true, fire: false });
    step = stepProActivation(step.armed, on({ me: BILLING_ME_ACTIVE }));
    expect(step).toEqual({ armed: false, fire: true });
    expect(stepProActivation(step.armed, on({ me: BILLING_ME_ACTIVE })).fire).toBe(false);
  });

  it('does not fire for an account that already had access, on load or refresh', () => {
    expect(stepProActivation(false, on({ me: BILLING_ME_ACTIVE })).fire).toBe(false);
  });

  it('a wait that gave up without access disarms', () => {
    const armed = stepProActivation(false, on({ waiting: activating })).armed;
    expect(stepProActivation(armed, on({ timedOut: true })).armed).toBe(false);
  });

  it('a Stripe page opened in the browser (not a finished in-app form) does not arm', () => {
    const waiting = { baseline: BILLING_ME_NONE, activating: false, checkoutUrl: 'https://checkout.stripe.com/x' };
    expect(stepProActivation(false, on({ waiting })).armed).toBe(false);
  });

  it('an open in-app checkout form arms, so a poll that lands before the form says done still fires', () => {
    const embed = { kind: 'checkout' as const, plan: null, baseline: BILLING_ME_NONE, url: 'x', origin: 'y' };
    const step = stepProActivation(false, on({ embed: embed as BillingOn['embed'] }));
    expect(step.armed).toBe(true);
    expect(stepProActivation(step.armed, on({ me: BILLING_ME_ACTIVE })).fire).toBe(true);
  });

  it('billing off or loading disarms', () => {
    expect(stepProActivation(true, { status: 'loading' })).toEqual({ armed: false, fire: false });
    expect(stepProActivation(true, { status: 'off' })).toEqual({ armed: false, fire: false });
  });
});
