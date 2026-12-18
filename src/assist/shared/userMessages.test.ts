import { describe, expect, it } from 'vitest';
import { endReasonKey, errorKey } from './userMessages';

describe('endReasonKey', () => {
  it('maps known codes and hides everything else, including customer-written text', () => {
    expect(endReasonKey('host_ended')).toBe('assist.console.ended.byCustomer');
    expect(endReasonKey('identity_declined')).toBe('assist.console.ended.declined');
    expect(endReasonKey('relay_lease_expired_or_revoked')).toBe('assist.console.ended.expired');
    expect(endReasonKey('relay_revoked')).toBe('assist.console.ended.accessRemoved');
    expect(endReasonKey('relay_superseded')).toBe('assist.console.ended.superseded');
    expect(endReasonKey('relay_ended')).toBe('assist.console.ended.generic');
    expect(endReasonKey('relay_refused')).toBe('assist.console.ended.connectionLost');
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

  it('treats a network failure as unreachable and any other error as generic', () => {
    expect(errorKey(new TypeError('Failed to fetch'), 'console')).toBe('assist.error.unavailable');
    expect(errorKey(new Error('lease.max_session_exp exceeds the session cap'), 'console')).toBe('assist.console.errorGeneric');
  });
});
