import { describe, expect, it } from 'vitest';
import { pendingAccountLabel } from './accountLabel';

const ACCOUNT = { accountId: 'acct-a', email: 'a@example.com', username: 'alpha', avatar: null, isPrivate: false, emailVerified: true };

describe('pendingAccountLabel', () => {
  it('names the account when it is the one being asked about', () => {
    expect(pendingAccountLabel(ACCOUNT, 'acct-a')).toBe('alpha');
  });

  it('falls back to the email when there is no username', () => {
    expect(pendingAccountLabel({ ...ACCOUNT, username: '' }, 'acct-a')).toBe('a@example.com');
  });

  it('gives nothing while the account is not loaded', () => {
    expect(pendingAccountLabel(null, 'acct-a')).toBe('');
  });

  it('gives nothing when the loaded account is a different one than the question is for', () => {
    expect(pendingAccountLabel(ACCOUNT, 'acct-other')).toBe('');
  });

  it('gives nothing when nothing is pending', () => {
    expect(pendingAccountLabel(ACCOUNT, null)).toBe('');
  });
});
