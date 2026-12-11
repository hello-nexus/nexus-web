import type {
  BillingBackend, BillingConfig, BillingConfigPlan, BillingEmbedSession, BillingMe, BillingResult, BillingUrl,
} from '../../../../api/billingBackend';
import { BILLING_POLL_READ_TIMEOUT_MS, startBillingPoll } from './billingPoll';
import { billingEmbedFrame, hasLiveSubscription, isStripeUrl, type BillingEmbedFrame } from './billingUtils';

export type BillingCheckoutReturn = 'success' | 'canceled';

/** What is being waited on: `activating` once a payment is reported done (the website's checkout return, the in-page form), else a Checkout page open in the browser. */
export interface BillingWaiting {
  baseline: BillingMe;
  activating: boolean;
  /** The Checkout page to offer again; null when the wait did not open one. */
  checkoutUrl: string | null;
}

/** A Stripe form open in this page: Checkout for a plan, or the card change. */
export interface BillingEmbed extends BillingEmbedFrame {
  kind: 'checkout' | 'card';
  /** The plan being bought; null for a card change. */
  plan: BillingConfigPlan | null;
  /** The account state when the form opened; a checkout is over once the state differs. */
  baseline: BillingMe;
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
  /** The Stripe form open in this page, if any. */
  embed: BillingEmbed | null;
}

/** Whether billing exists for one account: unknown while its state is being read, then off or on. */
export type BillingAccess = { status: 'loading' } | { status: 'off' } | BillingOn;

/**
 * How a checkout or card-change start ended: `embedded` opened the form in this page, `hosted` sent the user
 * to Stripe's own page. A failure keeps the api's machine code for the caller's message.
 */
export type BillingCheckoutResult = { ok: true; mode: 'embedded' | 'hosted' } | { ok: false; status: number; code: string | null };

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
   * One step to Stripe: records consent to the config's terms version and opens Checkout for the plan as a
   * form in this page. An api that cannot serve the form gets the Stripe-hosted page instead (the system
   * browser in the app, this tab on the website), which the app then waits on.
   * Null when a start is already in flight or billing is not on.
   */
  checkout: (plan: BillingConfigPlan) => Promise<BillingCheckoutResult | null>;
  /** The card change, as a form in this page or, failing that, on Stripe's own page. Null as for checkout. */
  changeCard: () => Promise<BillingCheckoutResult | null>;
  /** The open form reported it is done: closes it and waits for (checkout) or reads (card) the new state. */
  embedCompleted: () => void;
  /** Closes the open form without finishing, and reads the state again in case it did finish. */
  closeEmbed: () => void;
  /** Swaps the open form for Stripe's own page; the form stays open when that cannot be started. Null as for checkout. */
  openEmbedInBrowser: () => Promise<BillingCheckoutResult | null>;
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

/** The api's (and the app backend's) answer when the in-page form cannot be served. */
export const EMBEDDED_UNAVAILABLE = 'embedded_unavailable';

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
  let polled: BillingWaiting | BillingEmbed | null = null;
  let stopPoll: (() => void) | null = null;
  let starting = false;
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

  // The account state is the source of truth for a checkout: it is polled while a wait runs and while the
  // checkout form is open in this page, whatever the form itself reports.
  function syncPoll(): void {
    const on = access.status === 'on' ? access : null;
    const target = on ? on.waiting ?? (on.embed?.kind === 'checkout' ? on.embed : null) : null;
    if (target === polled) return;
    stopPoll?.();
    stopPoll = null;
    polled = target;
    if (!target) return;
    stopPoll = startBillingPoll({
      fetchMe: async () => {
        const res = await backend.getMe({ timeoutMs: BILLING_POLL_READ_TIMEOUT_MS });
        return res.ok ? res.data : null;
      },
      baseline: target.baseline,
      onChanged: next => takeMe(next, { waiting: null, embed: null }),
      // An open form outlives the poll: finishing it later starts a new wait.
      onTimeout: () => patch(now => (now.waiting ? { ...now, waiting: null, timedOut: true } : now)),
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
    publish({ status: 'on', me: me.data, config: config ?? NO_PLANS, readAt, waiting, timedOut: false, embed: null });
  };

  const failure = (res: { status: number; code: string | null }, kind: BillingEmbed['kind']): BillingCheckoutResult => {
    if (res.code === 'terms_outdated') void controller.reloadConfig();
    else if (res.code === 'already_subscribed' || (kind === 'card' && res.code === 'no_subscription')) void controller.reload();
    return { ok: false, status: res.status, code: res.code };
  };

  // Stripe's own page: the system browser in the app, which then waits on a checkout; this tab on the website.
  const startHosted = async (
    request: (on: BillingOn) => Promise<BillingResult<BillingUrl>>,
    kind: BillingEmbed['kind'],
    started: number,
  ): Promise<BillingCheckoutResult | null> => {
    if (access.status !== 'on') return null;
    const res = await request(access);
    if (started !== generation) return null;
    if (!res.ok) return failure(res, kind);
    const { url } = res.data;
    if (!isStripeUrl(url)) return { ok: false, status: 0, code: null };
    backend.openHosted(url);
    const wait = kind === 'checkout' && backend.surface === 'app';
    patch(on => ({ ...on, embed: null, ...(wait ? { timedOut: false, waiting: { baseline: on.me, activating: false, checkoutUrl: url } } : {}) }));
    return { ok: true, mode: 'hosted' };
  };

  // The form in this page first. An api that cannot serve the form (it says so, answers a page that is not
  // on the cloud API's own origin, or refuses the request without a reason, as one that does not know the
  // mode yet does) gets the hosted page, with nothing shown about the detour.
  const start = async (
    embedded: (on: BillingOn) => Promise<BillingResult<BillingEmbedSession>>,
    hosted: (on: BillingOn) => Promise<BillingResult<BillingUrl>>,
    kind: BillingEmbed['kind'],
    plan: BillingConfigPlan | null,
  ): Promise<BillingCheckoutResult | null> => {
    if (starting || access.status !== 'on') return null;
    starting = true;
    const started = generation;
    try {
      const res = await embedded(access);
      if (started !== generation) return null;
      if (!res.ok && res.code !== null && res.code !== EMBEDDED_UNAVAILABLE) return failure(res, kind);
      const frame = res.ok ? billingEmbedFrame(res.data, backend.allowsEmbedOrigin, window.location.origin) : null;
      if (!frame) return await startHosted(hosted, kind, started);
      patch(on => ({ ...on, timedOut: false, waiting: null, embed: { ...frame, kind, plan, baseline: on.me } }));
      return { ok: true, mode: 'embedded' };
    } finally {
      starting = false;
    }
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
    checkout: plan => start(
      on => backend.checkoutEmbedded(plan.id, on.config.termsVersion),
      on => backend.checkout(plan.id, on.config.termsVersion),
      'checkout',
      plan,
    ),
    changeCard: () => start(() => backend.paymentMethodEmbedded(), () => backend.paymentMethod(), 'card', null),
    embedCompleted: () => {
      if (access.status !== 'on' || !access.embed) return;
      const { kind, baseline } = access.embed;
      if (kind === 'checkout') {
        patch(on => ({ ...on, embed: null, timedOut: false, waiting: { baseline, activating: true, checkoutUrl: null } }));
        return;
      }
      patch(on => ({ ...on, embed: null }));
      void controller.reload();
    },
    closeEmbed: () => {
      if (access.status !== 'on' || !access.embed) return;
      patch(on => ({ ...on, embed: null }));
      void controller.reload();
    },
    openEmbedInBrowser: async () => {
      if (starting || access.status !== 'on' || !access.embed) return null;
      const { kind, plan } = access.embed;
      starting = true;
      try {
        return await startHosted(
          on => (plan ? backend.checkout(plan.id, on.config.termsVersion) : backend.paymentMethod()),
          kind,
          generation,
        );
      } finally {
        starting = false;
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
          changeCard: async () => (current() ? controller.changeCard() : null),
          embedCompleted: () => { if (current()) controller.embedCompleted(); },
          closeEmbed: () => { if (current()) controller.closeEmbed(); },
          openEmbedInBrowser: async () => (current() ? controller.openEmbedInBrowser() : null),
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
