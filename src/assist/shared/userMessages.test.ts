import { describe, expect, it } from 'vitest';
import { endReasonKey, errorKey, UserFacingError } from './userMessages';

describe('endReasonKey', () => {
  it('maps known codes and hides everything else, including customer-written text', () => {
    expect(endReasonKey('host_ended')).toBe('assist.console.ended.byCustomer');
    expect(endReasonKey('identity_declined')).toBe('assist.console.ended.declined');
    expect(endReasonKey('<b>Call 555-0100</b>')).toBe('assist.console.ended.generic');
    expect(endReasonKey('__proto__')).toBe('assist.console.ended.generic');
    expect(endReasonKey(null)).toBe('assist.console.ended.generic');
  });
});

describe('errorKey', () => {
  it('maps API statuses to localized keys and never to the raw message', () => {
    expect(errorKey({ status: 401, message: 'Not signed in' }, 'rep')).toBe('assist.error.signedOut');
    expect(errorKey({ status: 410 }, 'console')).toBe('assist.error.expired');
    expect(errorKey({ status: 503 }, 'rep')).toBe('assist.error.unavailable');
    expect(errorKey({ status: 400 }, 'rep')).toBe('assist.rep.errorGeneric');
  });

  it('passes a failure that already names its locale key', () => {
    expect(errorKey(new UserFacingError('assist.rep.connect.errorVerify'), 'rep')).toBe('assist.rep.connect.errorVerify');
  });

  it('treats a network failure as unreachable and any other error as generic', () => {
    expect(errorKey(new TypeError('Failed to fetch'), 'console')).toBe('assist.error.unavailable');
    expect(errorKey(new Error('proof_level 1 is below brand min_level 2'), 'console')).toBe('assist.console.errorGeneric');
  });
});
