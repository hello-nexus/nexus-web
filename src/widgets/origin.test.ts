import { describe, expect, it } from 'vitest';
import { awaitsAppConsent, isSideLoadedListing, isWingmanListing } from './origin';

describe('app source model', () => {
  it('treats a Marketplace app as neither a side-load nor a Wingman widget', () => {
    const l = { source: 'user', origin: 'marketplace', consentRequired: false };
    expect(isSideLoadedListing(l)).toBe(false);
    expect(isWingmanListing(l)).toBe(false);
    expect(awaitsAppConsent(l)).toBe(false);
  });

  it('treats a side-load as non-first-party and gates it on consent', () => {
    const l = { source: 'local', origin: 'local', consentRequired: true };
    expect(isSideLoadedListing(l)).toBe(true);
    expect(awaitsAppConsent(l)).toBe(true);
  });

  it('keeps an unverified user-root app on the side-load path', () => {
    expect(isSideLoadedListing({ source: 'user', origin: 'unverified' })).toBe(true);
  });

  it('never classes a Wingman widget as a side-load, whatever origin the service reports', () => {
    for (const origin of ['unverified', 'local', undefined]) {
      expect(isSideLoadedListing({ source: 'wingman', origin })).toBe(false);
    }
  });

  it('runs a Wingman widget without the side-load consent gate', () => {
    expect(awaitsAppConsent({ source: 'wingman', consentRequired: true })).toBe(false);
  });
});
