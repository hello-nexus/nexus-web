import { beforeEach, describe, expect, it } from 'vitest';
import {
  checkoutAbandoned, clearWingmanProArrival, clearWingmanProIntent, convertWingmanProIntentToArrival, hasWingmanProArrival,
  hasWingmanProIntent, markWingmanProIntent, signedInDestination, stepIntentAccount,
} from './wingmanProIntent';

const MIN = 60 * 1000;
beforeEach(() => clearWingmanProIntent());

describe('wingmanProIntent', () => {
  it('is held from the choice until it is cleared', () => {
    expect(hasWingmanProIntent()).toBe(false);
    markWingmanProIntent();
    expect(hasWingmanProIntent()).toBe(true);
    clearWingmanProIntent();
    expect(hasWingmanProIntent()).toBe(false);
  });

  it('expires after thirty minutes so an abandoned checkout cannot claim a later subscribe', () => {
    markWingmanProIntent(0);
    expect(hasWingmanProIntent(29 * MIN)).toBe(true);
    expect(hasWingmanProIntent(31 * MIN)).toBe(false);
    expect(convertWingmanProIntentToArrival(31 * MIN)).toBe(false);
  });

  it('converts once into a short-lived arrival and no longer counts as an intent', () => {
    markWingmanProIntent(0);
    expect(convertWingmanProIntentToArrival(1000)).toBe(true);
    expect(hasWingmanProIntent(1000)).toBe(false);
    expect(hasWingmanProArrival(1000)).toBe(true);
    expect(hasWingmanProArrival(3 * MIN)).toBe(false);
    expect(convertWingmanProIntentToArrival(2000)).toBe(false);
    expect(hasWingmanProArrival(2000)).toBe(true);
  });

  it('clearing drops a pending arrival too, and the arrival can be dropped alone', () => {
    markWingmanProIntent();
    convertWingmanProIntentToArrival();
    clearWingmanProIntent();
    expect(hasWingmanProArrival()).toBe(false);
    markWingmanProIntent();
    convertWingmanProIntentToArrival();
    clearWingmanProArrival();
    expect(hasWingmanProArrival()).toBe(false);
  });
});

describe('stepIntentAccount', () => {
  it('routes back to Wingman when a sign-in completes with the intent held', () => {
    expect(stepIntentAccount(null, 'a', true)).toBe('route');
  });
  it('clears on sign-out and on an account change', () => {
    expect(stepIntentAccount('a', null, true)).toBe('clear');
    expect(stepIntentAccount('a', 'b', true)).toBe('clear');
  });
  it('does nothing without an intent or without a change', () => {
    expect(stepIntentAccount(null, 'a', false)).toBe('none');
    expect(stepIntentAccount('a', 'a', true)).toBe('none');
  });
});

describe('checkoutAbandoned', () => {
  const on = (over: object) => ({ status: 'on', ...over });
  it('is true when an open form or a wait ends without Pro', () => {
    expect(checkoutAbandoned(on({ embed: {} }), on({}))).toBe(true);
    expect(checkoutAbandoned(on({ waiting: {} }), on({}))).toBe(true);
  });
  it('is false while a checkout continues, when Pro arrived, or when nothing was open', () => {
    expect(checkoutAbandoned(on({ embed: {} }), on({ waiting: {} }))).toBe(false);
    expect(checkoutAbandoned(on({ waiting: {} }), on({ pro: true }))).toBe(false);
    expect(checkoutAbandoned(on({ waiting: {} }), on({ timedOut: true }))).toBe(false);
    expect(checkoutAbandoned(on({}), on({}))).toBe(false);
    expect(checkoutAbandoned({ status: 'loading' }, on({}))).toBe(false);
  });
});

describe('signedInDestination', () => {
  it('returns to Wingman only for a sign-in from signed out with the choice held', () => {
    expect(signedInDestination(true, true)).toBe('wingman');
    expect(signedInDestination(true, false)).toBe('account');
    expect(signedInDestination(false, true)).toBe('account');
  });
});
