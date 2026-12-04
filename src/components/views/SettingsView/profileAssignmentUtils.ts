import type { ProfileAssignment, SessionUser } from '../../../api/profiles';

export const NOBODY = '';

export function assignmentFor(assignments: readonly ProfileAssignment[], profileId: string): ProfileAssignment | undefined {
  return assignments.find(a => a.profileId === profileId);
}

/** Per-account profiles are usable only when the service can tell logins apart. */
export function assignmentsSupported(session: SessionUser | null | undefined): session is SessionUser {
  return !!session && session.supported;
}

/** A non-admin cannot switch to a profile assigned to another login; the service enforces the same rule. */
export function isLockedForSession(session: SessionUser | null | undefined, assignment: ProfileAssignment | undefined): boolean {
  if (!assignmentsSupported(session) || !assignment) return false;
  return !session.isAdmin && assignment.userId !== session.userId;
}
