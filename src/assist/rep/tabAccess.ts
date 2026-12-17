import type { AssistRepRole } from './repApi';

export type RepViewTab = 'claim' | 'reps' | 'devices' | 'audit';

// Mirrors the API's role guards: the rep and audit lists admit these four roles,
// and the device list is an admin surface (approve, reject, block).
const REPS_ROLES: readonly AssistRepRole[] = ['owner', 'admin', 'supervisor', 'auditor'];
const DEVICES_ROLES: readonly AssistRepRole[] = ['owner', 'admin', 'supervisor'];
const AUDIT_ROLES: readonly AssistRepRole[] = ['owner', 'admin', 'supervisor', 'auditor'];

/** The tabs a role may open; an unknown role gets the claim tab only. */
export function visibleTabs(role: AssistRepRole | null): RepViewTab[] {
  const tabs: RepViewTab[] = ['claim'];
  if (!role) return tabs;
  if (REPS_ROLES.includes(role)) tabs.push('reps');
  if (DEVICES_ROLES.includes(role)) tabs.push('devices');
  if (AUDIT_ROLES.includes(role)) tabs.push('audit');
  return tabs;
}
