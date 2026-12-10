import { useEffect, useMemo, useState } from 'react';
import type { BillingBackend, BillingConfig, BillingMe } from '../../../../api/billingBackend';
import { BILLING_POLL_READ_TIMEOUT_MS, startBillingPoll } from './billingPoll';
import { hasLiveSubscription } from './billingUtils';

export type BillingCheckoutReturn = 'success' | 'canceled';

/** What the page waits on: `activating` after the website's checkout return, else a checkout open in the browser. */
export interface BillingWaiting {
  baseline: BillingMe;
  activating: boolean;
}

/** Billing exists for the account: its state as last read, and the checkout wait in progress, if any. */
export interface BillingOn {
  status: 'on';
  me: BillingMe;
  config: BillingConfig;
  /** When `me` was read or changed (epoch ms). */
  readAt: number;
  waiting: BillingWaiting | null;
  /** The last wait gave up without seeing a change. */
  timedOut: boolean;
}

/** Whether billing exists for one account: unknown while its state is being read, then off or on. */
export type BillingAccess = { status: 'loading' } | { status: 'off' } | BillingOn;

export interface BillingController {
  /** Takes the account state a change (cancel, resume, withdraw) answered with. */
  setMe: (me: BillingMe) => void;
  /** Reads the account state again; a read that fails keeps what is shown. */
  reload: () => Promise<void>;
  reloadConfig: () => Promise<void>;
  /** Starts waiting for a checkout opened in the browser, from the state shown now. */
  startWaiting: () => void;
  stopWaiting: () => void;
  clearTimedOut: () => void;
}

const LOADING: BillingAccess = { status: 'loading' };
const OFF: BillingAccess = { status: 'off' };
// A config that cannot be read leaves an enabled account its subscription rows, with nothing on offer.
const NO_PLANS: BillingConfig = { enabled: true, termsVersion: '', plans: [] };

/**
 * Decides whether billing exists for the account named by `accountKey` (null = signed out), and holds its
 * state for as long as the caller stays mounted, so a tab switch inside the page loses neither a change nor
 * a running checkout wait. The account's own /billing/me `enabled` is the only switch: the config is read
 * after it says yes and never decides visibility. `checkoutReturn` is how Stripe sent the browser back to
 * the page (website only).
 */
export function useBillingAccess(backend: BillingBackend, accountKey: string | null, checkoutReturn: BillingCheckoutReturn | null = null) {
  const [resolved, setResolved] = useState<{ key: string; access: BillingAccess } | null>(null);

  useEffect(() => {
    if (accountKey === null) return undefined;
    let cancelled = false;
    void (async () => {
      const me = await backend.getMe();
      if (cancelled) return;
      if (!me.ok || !me.data.enabled) {
        setResolved({ key: accountKey, access: OFF });
        return;
      }
      const readAt = Date.now();
      const config = await backend.getConfig();
      if (cancelled) return;
      // The webhook can land after Stripe's redirect, so a paid return may not show its subscription yet.
      const waiting = checkoutReturn === 'success' && !hasLiveSubscription(me.data) ? { baseline: me.data, activating: true } : null;
      setResolved({ key: accountKey, access: { status: 'on', me: me.data, config: config ?? NO_PLANS, readAt, waiting, timedOut: false } });
    })();
    return () => { cancelled = true; };
  }, [backend, accountKey, checkoutReturn]);

  const controller = useMemo<BillingController>(() => {
    // Every update names the account it was made for, so one that lands after a switch changes nothing.
    const patch = (change: (on: BillingOn) => BillingAccess) => {
      setResolved(prev => (prev && prev.key === accountKey && prev.access.status === 'on' ? { key: prev.key, access: change(prev.access) } : prev));
    };
    const takeMe = (me: BillingMe, extra: Partial<BillingOn> = {}) => {
      patch(on => (me.enabled ? { ...on, ...extra, me, readAt: Date.now() } : OFF));
    };
    return {
      setMe: me => takeMe(me),
      reload: async () => {
        const res = await backend.getMe();
        if (res.ok) takeMe(res.data);
      },
      reloadConfig: async () => {
        const config = await backend.getConfig();
        if (config) patch(on => ({ ...on, config }));
      },
      startWaiting: () => patch(on => ({ ...on, timedOut: false, waiting: { baseline: on.me, activating: false } })),
      stopWaiting: () => patch(on => ({ ...on, waiting: null })),
      clearTimedOut: () => patch(on => ({ ...on, timedOut: false })),
    };
  }, [backend, accountKey]);

  const access: BillingAccess = accountKey === null ? OFF : resolved?.key === accountKey ? resolved.access : LOADING;
  const waiting = access.status === 'on' ? access.waiting : null;

  useEffect(() => {
    if (!waiting || accountKey === null) return undefined;
    const finish = (change: (on: BillingOn) => BillingAccess) => {
      setResolved(prev => (prev && prev.key === accountKey && prev.access.status === 'on' ? { key: prev.key, access: change(prev.access) } : prev));
    };
    return startBillingPoll({
      fetchMe: async () => {
        const res = await backend.getMe({ timeoutMs: BILLING_POLL_READ_TIMEOUT_MS });
        return res.ok ? res.data : null;
      },
      baseline: waiting.baseline,
      onChanged: next => finish(on => (next.enabled ? { ...on, me: next, readAt: Date.now(), waiting: null } : OFF)),
      onTimeout: () => finish(on => ({ ...on, waiting: null, timedOut: true })),
    });
  }, [waiting, backend, accountKey]);

  return { access, controller };
}
