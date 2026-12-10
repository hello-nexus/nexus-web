/** A profile list computed for another account than the signed-in one is stale, but only once the accounts fetch has succeeded: a pending or failed fetch never hides the list. */
export function isProfileListStale(official: boolean, accountsFetched: boolean, listForAccountId: string | null, activeAccountId: string | null): boolean {
  return official && accountsFetched && listForAccountId !== activeAccountId;
}
