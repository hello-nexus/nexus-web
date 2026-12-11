import type { BillingAccess } from '../components/views/SettingsView/Account/billingSession';
import { hasProAccess } from './proAccess';

/** Fires on the step access appears while armed by an open checkout form or a finished one; an account that starts out Pro never arms. */export function stepProActivation(armed: boolean, access: BillingAccess): { armed: boolean; fire: boolean } {
  if (access.status !== 'on') return { armed: false, fire: false };
  if (hasProAccess(access.me)) return { armed: false, fire: armed };
  return { armed: Boolean(access.waiting?.activating) || access.embed?.kind === 'checkout', fire: false };
}
