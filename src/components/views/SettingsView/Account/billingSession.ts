import type { BillingBackend, BillingConfig, BillingConfigPlan, BillingMe } from '../../../../api/billingBackend';
import { BILLING_POLL_READ_TIMEOUT_MS, startBillingPoll } from './billingPoll';
import { hasLiveSubscription, isStripeUrl } from './billingUtils';

export type BillingCheckoutReturn = 'success' | 'canceled';

/** What is being waited on: `activating` after the website's checkout return, else a Checkout page open in the browser. */
export interface BillingWaiting {
  baseline: BillingMe;
  activating: boolean;
  /** The Checkout page to offer again; null when the wait did not open one. */
  checkoutUrl: string | null;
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

/** How a checkout start ended; a failure keeps the api's machine code for the caller's message. */
export type BillingCheckoutResult = { ok: true } | { ok: false; status: number; code: string | null };

export interface BillingController {
  /** Takes the account state a change (cancel, resume, withdraw) answered with. */
  setMe: (me: BillingMe) => void;
  /**
   * Reads the account state again; a read that fails keeps what is shown. For an account billing was off for,
   * this is how billing switched on since comes to show without a restart.
   */
  reload: () => Promise<void>;
  reloadConfig: () => Promise<void>;
  /**
   * One step to Stripe: records consent to the config's terms version, opens Checkout for the plan (the system
   * browser in the app, this tab on the website) and, in the app, starts waiting for the payment to land.
   * Null when a start is already in flight or billing is not on.
   */
  checkout: (plan: BillingConfigPlan) => Promise<BillingCheckoutResult | null>;
  /** Opens the Checkout page of the running wait again. */
  reopenCheckout: () => void;
  stopWaiting: () => void;
  clearTimedOut: () => void;
}

export interface BillingSession {
  subscribe: (listener: () => void) => () => void;
  getAccess: () => BillingAccess;
  getAccountKey: () => string | null;
  /** Names the signed-in account (null = nobody) and reads its billing state. `checkoutReturn` is how Stripe sent the browser back (website only). */
  setAccount: (accountKey: string | null, checkoutReturn?: BillingCheckoutReturn | null) => void;
  /** A controller for the account named: a call made for an account that has since left changes nothing. */
  controllerFor: (accountKey: string | null) => BillingController;
}

const LOADING: BillingAccess = { status: 'loading' };
const OFF: BillingAccess = { status: 'off' };
// A config that cannot be read leaves an enabled account its subscription rows, with nothing on offer.
const NO_PLANS: BillingConfig = { enabled: true, termsVersion: '', plans: [] };

/**
 * One account's billing state, outside React so it outlives any page: a change or a running checkout wait is
 * the same wherever it is shown. The account's own /billing/me `enabled` is the only switch: the config is
 * read after it says yes and never decides visibility.
 */
export function createBillingSession(backend: BillingBackend): BillingSession {
  let key: string | null = null;
  let access: BillingAccess = OFF;
  // Counts account changes; an answer from an earlier one is dropped.
  let generation = 0;
  let polled: BillingWaiting | null = null;
  let stopPoll: (() => void) | null = null;
  let checkingOut = false;
  const listeners = new Set<() => void>();

  const publish = (next: BillingAccess) => {
    if (next === access) return;
    access = next;
    syncPoll();
    for (const listener of listeners) listener();
  };

  const patch = (change: (on: BillingOn) => BillingAccess) => {
    if (access.status === 'on') publish(change(access));
  };

  const takeMe = (me: BillingMe, extra: Partial<BillingOn> = {}) => {
    patch(on => (me.enabled ? { ...on, ...extra, me, readAt: Date.now() } : OFF));
  };

  function syncPoll(): void {
    const waiting = access.status === 'on' ? access.waiting : null;
    if (waiting === polled) return;
    stopPoll?.();
    stopPoll = null;
    polled = waiting;
    if (!waiting) return;
    stopPoll = startBillingPoll({
      fetchMe: async () => {
        const res = await backend.getMe({ timeoutMs: BILLING_POLL_READ_TIMEOUT_MS });
        return res.ok ? res.data : null;
      },
      baseline: waiting.baseline,
      onChanged: next => takeMe(next, { waiting: null }),
      onTimeout: () => patch(on => ({ ...on, waiting: null, timedOut: true })),
    });
  }

  const read = async (checkoutReturn: BillingCheckoutReturn | null) => {
    const started = generation;
    const me = await backend.getMe();
    if (started !== generation) return;
    if (!me.ok || !me.data.enabled) {
      publish(OFF);
      return;
    }
    const readAt = Date.now();
    const config = await backend.getConfig();
    if (started !== generation) return;
    // The webhook can land after Stripe's redirect, so a paid return may not show its subscription yet.
    const waiting = checkoutReturn === 'success' && !hasLiveSubscription(me.data) ? { baseline: me.data, activating: true, checkoutUrl: null } : null;
    publish({ status: 'on', me: me.data, config: config ?? NO_PLANS, readAt, waiting, timedOut: false });
  };

  const controller: BillingController = {
    setMe: me => takeMe(me),
    reload: async () => {
      if (key === null || access.status === 'loading') return;
      if (access.status === 'off') {
        await read(null);
        return;
      }
      const started = generation;
      const res = await backend.getMe();
      if (res.ok && started === generation) takeMe(res.data);
    },
    reloadConfig: async () => {
      const started = generation;
      const config = await backend.getConfig();
      if (config && started === generation) patch(on => ({ ...on, config }));
    },
    checkout: async (plan) => {
      if (checkingOut || access.status !== 'on') return null;
      checkingOut = true;
      const started = generation;
      try {
        const res = await backend.checkout(plan.id, access.config.termsVersion);
        if (started !== generation) return null;
        if (!res.ok) {
          if (res.code === 'terms_outdated') void controller.reloadConfig();
          else if (res.code === 'already_subscribed') void controller.reload();
          return { ok: false, status: res.status, code: res.code };
        }
        const { url } = res.data;
        if (!isStripeUrl(url)) return { ok: false, status: 0, code: null };
        backend.openHosted(url);
        if (backend.surface === 'app') patch(on => ({ ...on, timedOut: false, waiting: { baseline: on.me, activating: false, checkoutUrl: url } }));
        return { ok: true };
      } finally {
        checkingOut = false;
      }
    },
    reopenCheckout: () => {
      const url = access.status === 'on' ? access.waiting?.checkoutUrl : null;
      if (url) backend.openHosted(url);
    },
    stopWaiting: () => patch(on => ({ ...on, waiting: null })),
    clearTimedOut: () => patch(on => ({ ...on, timedOut: false })),
  };

  const bound = new Map<string | null, BillingController>();

  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getAccess: () => access,
    getAccountKey: () => key,
    setAccount: (accountKey, checkoutReturn = null) => {
      if (accountKey === key) return;
      generation += 1;
      key = accountKey;
      bound.clear();
      publish(accountKey === null ? OFF : LOADING);
      if (accountKey !== null) void read(checkoutReturn);
    },
    controllerFor: (accountKey) => {
      let guarded = bound.get(accountKey);
      if (!guarded) {
        const current = () => accountKey === key;
        guarded = {
          setMe: (me) => { if (current()) controller.setMe(me); },
          reload: async () => { if (current()) await controller.reload(); },
          reloadConfig: async () => { if (current()) await controller.reloadConfig(); },
          checkout: async plan => (current() ? controller.checkout(plan) : null),
          reopenCheckout: () => { if (current()) controller.reopenCheckout(); },
          stopWaiting: () => { if (current()) controller.stopWaiting(); },
          clearTimedOut: () => { if (current()) controller.clearTimedOut(); },
        };
        bound.set(accountKey, guarded);
      }
      return guarded;
    },
  };
}
