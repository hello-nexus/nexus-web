import type { BillingMe } from '../../../../api/billingBackend';

// The billing contract's waiting cadence: one /billing/me read every 3 s, given up after 10 min.
export const BILLING_POLL_INTERVAL_MS = 3000;
export const BILLING_POLL_TIMEOUT_MS = 10 * 60 * 1000;

/** True once checkout has landed: access changed, or a subscription exists where none did. */
export function billingAccessChanged(before: BillingMe, after: BillingMe): boolean {
  return after.access !== before.access || (before.subscription === null && after.subscription !== null);
}

interface BillingPollOptions {
  /** Null for a read that failed; the poll tries again on the next tick. */
  fetchMe: () => Promise<BillingMe | null>;
  /** The account state when checkout opened. */
  baseline: BillingMe;
  onChanged: (me: BillingMe) => void;
  onTimeout: () => void;
  intervalMs?: number;
  timeoutMs?: number;
}

/**
 * Reads the account's billing state until it differs from `baseline` or the time runs out, one read at a time.
 * Returns the stop function; after it runs neither callback fires.
 */
export function startBillingPoll({
  fetchMe, baseline, onChanged, onTimeout,
  intervalMs = BILLING_POLL_INTERVAL_MS, timeoutMs = BILLING_POLL_TIMEOUT_MS,
}: BillingPollOptions): () => void {
  const startedAt = Date.now();
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const tick = async () => {
    if (stopped) return;
    if (Date.now() - startedAt >= timeoutMs) {
      stopped = true;
      onTimeout();
      return;
    }
    const me = await fetchMe().catch(() => null);
    if (stopped) return;
    if (me && billingAccessChanged(baseline, me)) {
      stopped = true;
      onChanged(me);
      return;
    }
    timer = setTimeout(() => { void tick(); }, intervalMs);
  };

  timer = setTimeout(() => { void tick(); }, intervalMs);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
