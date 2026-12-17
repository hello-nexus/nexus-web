// Maps failures to locale keys so the rep never reads raw English from the API, the crypto
// layer or the customer. Anything unrecognized falls to a generic key.

type Scope = 'rep' | 'console';

/** A failure whose message is already a locale key. */
export class UserFacingError extends Error {
  readonly key: string;

  constructor(key: string) {
    super(key);
    this.name = 'UserFacingError';
    this.key = key;
  }
}

export function errorKey(err: unknown, scope: Scope): string {
  if (err instanceof UserFacingError) return err.key;
  const generic = scope === 'rep' ? 'assist.rep.errorGeneric' : 'assist.console.errorGeneric';
  const status = (err as { status?: unknown } | null)?.status;
  const code = (err as { code?: unknown } | null)?.code;
  // The client's own consistency checks use 409; they are faults, not an expired code.
  if (code === 'locator_4_mismatch' || code === 'tab_code_mismatch') return generic;
  if (typeof status === 'number') {
    if (status === 401) return 'assist.error.signedOut';
    if (status === 403) return 'assist.error.forbidden';
    if (status === 404) return 'assist.error.notFound';
    if (status === 409 || status === 410) return 'assist.error.expired';
    if (status === 429) return 'assist.error.rateLimited';
    if (status >= 500) return 'assist.error.unavailable';
    return generic;
  }
  if (err instanceof TypeError) return 'assist.error.unavailable';
  return generic;
}

const END_REASON_KEYS: Record<string, string> = {
  host_ended: 'assist.console.ended.byCustomer',
  customer_end: 'assist.console.ended.byCustomer',
  identity_declined: 'assist.console.ended.declined',
  lease_expired: 'assist.console.ended.expired',
  relay_lease_expired_or_revoked: 'assist.console.ended.expired',
  max_reconnects_exhausted: 'assist.console.ended.connectionLost',
  reconnect_deadline_expired: 'assist.console.ended.connectionLost',
  resumption_post_discard_loss: 'assist.console.ended.connectionLost',
  rest_fatal_error: 'assist.console.ended.connectionLost',
};

/** The reason travels in a customer-controlled frame, so only known codes get a specific message. */
export function endReasonKey(reason: string | null | undefined): string {
  return (reason && Object.hasOwn(END_REASON_KEYS, reason) ? END_REASON_KEYS[reason] : null) ?? 'assist.console.ended.generic';
}
