import type { BillingMe } from '../../../../api/billingBackend';

// The waiting cadence and its limit are set by the billing contract.
export const BILLING_POLL_INTERVAL_MS = 3000;
export const BILLING_POLL_TIMEOUT_MS = 10 * 60 * 1000;
// A read slower than this counts as failed, so one hung request can hold neither the next tick nor the stop.
export const BILLING_POLL_READ_TIMEOUT_MS = 10 * 1000;

/**
 * True once checkout has landed: access changed, or the subscription is not in the state it started from.
 * The api keeps answering with an ended subscription, so "a subscription exists" says nothing by itself.
 */
export function billingAccessChanged(before: BillingMe, after: BillingMe): boolean {
  return after.access !== before.access
    || (before.subscription?.status ?? null) !== (after.subscription?.status ?? null);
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
  readTimeoutMs?: number;
}

/**
 * Reads the account's billing state until it differs from `baseline` or the time runs out, one read at a time.
 * Returns the stop function; after it runs neither callback fires.
 */
export function startBillingPoll({
  fetchMe, baseline, onChanged, onTimeout,
  intervalMs = BILLING_POLL_INTERVAL_MS, timeoutMs = BILLING_POLL_TIMEOUT_MS, readTimeoutMs = BILLING_POLL_READ_TIMEOUT_MS,
}: BillingPollOptions): () => void {
  const startedAt = Date.now();
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const read = (): Promise<BillingMe | null> => {
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((resolve) => { deadline = setTimeout(() => resolve(null), readTimeoutMs); });
    return Promise.race([fetchMe().catch(() => null), late]).finally(() => clearTimeout(deadline));
  };

  const tick = async () => {
    if (stopped) return;
    if (Date.now() - startedAt >= timeoutMs) {
      stopped = true;
      onTimeout();
      return;
    }
    const me = await read();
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
