import { describe, expect, it } from 'vitest';
import { isProfileListStale } from './profilesStale';

describe('isProfileListStale', () => {
  it('never hides the list while the accounts fetch is pending or has failed', () => {
    expect(isProfileListStale(true, false, 'acct-a', null)).toBe(false);
    expect(isProfileListStale(true, false, null, null)).toBe(false);
  });

  it('hides a list computed for another account once the accounts are known', () => {
    expect(isProfileListStale(true, true, 'acct-b', 'acct-a')).toBe(true);
    expect(isProfileListStale(true, true, 'acct-a', 'acct-a')).toBe(false);
  });

  it('never applies outside the official build', () => {
    expect(isProfileListStale(false, true, 'acct-b', 'acct-a')).toBe(false);
  });
});
