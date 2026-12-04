import type { ProfileAssignment, SessionUser } from '../../../api/profiles';

export const NOBODY = '';

export function assignmentFor(assignments: readonly ProfileAssignment[], profileId: string): ProfileAssignment | undefined {
  return assignments.find(a => a.profileId === profileId);
}

/** Per-account profiles are usable only when the service can tell logins apart. */
export function assignmentsSupported(session: SessionUser | null | undefined): session is SessionUser {
  return !!session && session.supported;
}

/** Account ids are Windows SID strings, whose letter case carries no meaning. */
export function sameUser(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/** Supported but nobody signed in at the PC: the service treats the actor as a non-admin. */
export function noConsoleUser(session: SessionUser | null | undefined): boolean {
  return assignmentsSupported(session) && session.userId === '';
}

/** Only a real signed-in administrator edits assignments. */
export function canManageAssignments(session: SessionUser | null | undefined): boolean {
  return assignmentsSupported(session) && session.userId !== '' && session.isAdmin;
}

/** A non-admin, or nobody at the console, cannot switch to a profile assigned to another login; the service enforces the same rule. */
export function isLockedForSession(session: SessionUser | null | undefined, assignment: ProfileAssignment | undefined): boolean {
  if (!assignmentsSupported(session) || !assignment) return false;
  if (canManageAssignments(session)) return false;
  return session.userId === '' || !sameUser(assignment.userId, session.userId);
}

/** Locale key of the lock tooltip; the no-console-user wording explains why even the owner is locked out. */
export function lockTooltipKey(session: SessionUser | null | undefined): string {
  return noConsoleUser(session) ? 'settings.profiles.assign.lockedNoUser' : 'settings.profiles.assign.locked';
}
