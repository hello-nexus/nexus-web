import type { CloudAccountSummary } from '../../../api/cloud';

/**
 * The name the question names, only when the account the UI has loaded is the one the service is
 * asking about. Anything else (not loaded yet, a stale account, a failed fetch) gives '' so the
 * dialog stays closed rather than naming the wrong account or none.
 */
export function pendingAccountLabel(activeAccount: CloudAccountSummary | null, pendingAccountId: string | null): string {
  if (!activeAccount || pendingAccountId === null || activeAccount.accountId !== pendingAccountId) return '';
  return activeAccount.username || activeAccount.email || '';
}
