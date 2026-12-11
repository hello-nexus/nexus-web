// Wire shapes of nexus-api's /billing/* routes and the seam the Billing UI
// talks through. Two adapters implement BillingBackend: localBillingBackend
// (in-app, the desktop service's /cloud/billing/* passthrough) and
// directBillingBackend (website, api.hellonexus.com with the cookie session).

export type BillingInterval = 'month' | 'year';

export interface BillingPlan {
  id: string;
  name: string;
  priceCents: number;
  currency: string;
  interval: BillingInterval;
}

export interface BillingConfigPlan extends BillingPlan {
  features: string[];
  /** Zero means the plan has no trial. */
  trialDays: number;
}

export interface BillingConfig {
  enabled: boolean;
  termsVersion: string;
  plans: BillingConfigPlan[];
}

export type BillingAccess = 'none' | 'subscription' | 'complimentary';

export type BillingSubscriptionStatus =
  | 'trialing' | 'active' | 'past_due' | 'canceled' | 'unpaid' | 'incomplete' | 'incomplete_expired' | 'paused';

export interface BillingCharge {
  amountCents: number;
  currency: string;
  at: string;
}

export interface BillingSubscription {
  status: BillingSubscriptionStatus;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  trialEnd: string | null;
  nextCharge: BillingCharge | null;
  paymentMethod: { brand: string; last4: string } | null;
}

export interface WingmanCloudUsage {
  /** Integer in [0, 100]. */
  usedPercent: number;
  resetsAt: string;
  exhausted: boolean;
}

export interface BillingMe {
  enabled: boolean;
  access: BillingAccess;
  features: string[];
  plan: BillingPlan | null;
  subscription: BillingSubscription | null;
  complimentary: { endsAt: string } | null;
  wingmanCloud: WingmanCloudUsage | null;
  canSubscribe: boolean;
  /** Present while the EU/UK withdrawal period is still open. */
  withdrawal: { deadline: string } | null;
}

export interface BillingInvoice {
  id: string;
  number: string | null;
  createdAt: string;
  totalCents: number;
  currency: string;
  status: string;
  hostedUrl: string | null;
  pdfUrl: string | null;
}

export interface BillingUrl {
  url: string;
}

/** An in-page Stripe form: nexus-api's page that runs it, and the session secret that page takes in its fragment. */
export interface BillingEmbedSession {
  clientSecret: string;
  embedUrl: string;
}

/** A failed call keeps the api's machine code (null for a network failure or an unreadable body). */
export type BillingResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; code: string | null };

export type BillingSurface = 'app' | 'web';

export interface BillingBackend {
  /** Sent with checkout and card changes; it decides which return page Stripe sends the browser to. */
  surface: BillingSurface;
  /** Null when the request failed. */
  getConfig(): Promise<BillingConfig | null>;
  /** `timeoutMs` abandons a read that takes longer and answers it as failed. */
  getMe(options?: { timeoutMs?: number }): Promise<BillingResult<BillingMe>>;
  checkout(planId: string, acceptedTermsVersion: string): Promise<BillingResult<BillingUrl>>;
  /** Checkout as a form to frame in this page instead of a Stripe-hosted page. */
  checkoutEmbedded(planId: string, acceptedTermsVersion: string): Promise<BillingResult<BillingEmbedSession>>;
  cancel(): Promise<BillingResult<BillingMe>>;
  resume(): Promise<BillingResult<BillingMe>>;
  withdraw(): Promise<BillingResult<BillingMe>>;
  paymentMethod(): Promise<BillingResult<BillingUrl>>;
  /** The card change as a form to frame in this page. */
  paymentMethodEmbedded(): Promise<BillingResult<BillingEmbedSession>>;
  /** Whether a form may be framed from this origin: only the cloud API this backend is configured for. */
  allowsEmbedOrigin(origin: string): boolean;
  /** Null when the request failed. */
  listInvoices(): Promise<BillingInvoice[] | null>;
  /** Sends the user to a Stripe-hosted page: the system browser in the app, this tab on the website. */
  openHosted(url: string): void;
  /** Opens an invoice or the terms beside this page. */
  openDocument(url: string): void;
}

/** The machine code of a failed response: nexus-api's `code`, which the service passthrough relays and also uses for its own refusals. */
export function billingErrorCode(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  const { code } = body as { code?: unknown };
  return typeof code === 'string' && code ? code : null;
}
