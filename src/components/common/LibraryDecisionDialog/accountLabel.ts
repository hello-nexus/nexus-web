import type { CloudAccountSummary } from '../../../api/cloud';

/** The pending account's name, or '' unless the loaded account is the one the service asks about. */
export function pendingAccountLabel(activeAccount: CloudAccountSummary | null, pendingAccountId: string | null): string {
  if (!activeAccount || pendingAccountId === null || activeAccount.accountId !== pendingAccountId) return '';
  return activeAccount.username || activeAccount.email || '';
}
