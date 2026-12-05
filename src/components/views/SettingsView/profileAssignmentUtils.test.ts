import { describe, expect, it } from 'vitest';
import type { ProfileAssignment, SessionUser } from '../../../api/profiles';
import { assignmentFor, assignmentsSupported, isLockedForSession } from './profileAssignmentUtils';

const session = (over: Partial<SessionUser> = {}): SessionUser => ({
  supported: true, userId: 'S-1', displayName: 'Ann', isAdmin: false, assignedProfileId: null, ...over,
});
const assign = (over: Partial<ProfileAssignment> = {}): ProfileAssignment => ({
  profileId: 'p', userId: 'S-2', displayName: 'Bob', accountAvailable: true, ...over,
});

describe('assignmentFor', () => {
  it('finds by profile id', () => {
    expect(assignmentFor([assign()], 'p')?.userId).toBe('S-2');
    expect(assignmentFor([assign()], 'q')).toBeUndefined();
  });
});

describe('assignmentsSupported', () => {
  it('is false for a missing or unsupported session', () => {
    expect(assignmentsSupported(null)).toBe(false);
    expect(assignmentsSupported(undefined)).toBe(false);
    expect(assignmentsSupported(session({ supported: false }))).toBe(false);
    expect(assignmentsSupported(session())).toBe(true);
  });
});

describe('isLockedForSession', () => {
  it.each([
    ['non-admin, other owner', session(), assign(), true],
    ['non-admin, own profile', session(), assign({ userId: 'S-1' }), false],
    ['admin, other owner', session({ isAdmin: true }), assign(), false],
    ['unassigned', session(), undefined, false],
    ['unsupported service', session({ supported: false }), assign(), false],
    ['no session', null, assign(), false],
  ])('%s', (_name, s, a, expected) => {
    expect(isLockedForSession(s, a)).toBe(expected);
  });
});
