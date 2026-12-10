import type { WingmanStatus } from '../../../api/wingman';
import type { BillingConfigPlan, BillingMe } from '../../../api/billingBackend';
import { LOCAL_PROVIDER_IDS } from './premiumProvider';

/** Why the Wingman Cloud provider cannot run, as the service and nexus-api name it. */
export type WingmanCloudReason = 'signed_out' | 'not_entitled' | 'allowance_exhausted' | 'ai_disabled' | 'offline';

const REASONS: readonly string[] = ['signed_out', 'not_entitled', 'allowance_exhausted', 'ai_disabled', 'offline'];

/** The plan feature that grants Wingman Cloud. */
export const WINGMAN_CLOUD_FEATURE = 'wingman_cloud';

export interface WingmanCloudUsageView {
  usedPercent: number;
  /** Null when the source named no reset time. */
  resetsAt: string | null;
  exhausted: boolean;
}

/** What a notice says: a service reason, or `not_available` for an account billing does not exist for, which is never offered a subscription. */
export type WingmanCloudNoticeReason = WingmanCloudReason | 'not_available';

export interface WingmanCloudUnavailable {
  reason: WingmanCloudNoticeReason;
  /** For allowance_exhausted: when the allowance resets, if known. */
  resetsAt: string | null;
}

export interface WingmanCloudState {
  /** True while the cloud provider is the selected one. */
  selected: boolean;
  usage: WingmanCloudUsageView | null;
  unavailable: WingmanCloudUnavailable | null;
}

interface WingmanCloudInput {
  status: WingmanStatus | null;
  /** Null while the account read has not answered. */
  signedIn: boolean | null;
  /** The account's billing state; null when unread, unreadable or billing is off. */
  me: BillingMe | null;
  /** Whether billing exists for the account: its own /billing/me `enabled`. Null while unread or unreadable. */
  billingEnabled: boolean | null;
}

function isCloudReason(reason: string | null | undefined): reason is WingmanCloudReason {
  return typeof reason === 'string' && REASONS.includes(reason);
}

/** True when the service lists a provider that does not run on this PC. */
export function cloudListed(status: WingmanStatus | null): boolean {
  return status !== null && status.providers.some(p => !LOCAL_PROVIDER_IDS.includes(p.id));
}

function usageOf(status: WingmanStatus | null, me: BillingMe | null): WingmanCloudUsageView | null {
  const metered = status?.providers.find(p => !LOCAL_PROVIDER_IDS.includes(p.id) && p.allowance);
  const source = metered?.allowance ?? me?.wingmanCloud ?? null;
  if (!source || typeof source.usedPercent !== 'number') return null;
  return { usedPercent: source.usedPercent, resetsAt: source.resetsAt ?? null, exhausted: source.exhausted === true };
}

/**
 * Wingman Cloud's usage and why it cannot run, from whichever source has it: the service's Wingman status
 * comes first (its reason and the provider's allowance are what the provider last saw), the account's billing
 * state fills in.
 */
export function wingmanCloudState({ status, signedIn, me, billingEnabled }: WingmanCloudInput): WingmanCloudState {
  const selected = status !== null && cloudListed(status) && !LOCAL_PROVIDER_IDS.includes(status.provider);
  const usage = usageOf(status, me);
  const none: WingmanCloudState = { selected, usage, unavailable: null };
  // The master switch being off has its own notice.
  if (!status || !cloudListed(status) || status.enabled === false) return none;
  const usable = selected
    ? status.available
    : status.providers.some(p => !LOCAL_PROVIDER_IDS.includes(p.id) && p.available && p.models.length > 0);
  if (usable) return none;

  const resetsAt = usage?.resetsAt ?? null;
  if (selected && isCloudReason(status.reason)) {
    // Subscription copy only for an account known to have billing; anyone else is told it is not available.
    if (status.reason === 'not_entitled' && billingEnabled !== true) return { selected, usage, unavailable: { reason: 'not_available', resetsAt: null } };
    return { selected, usage, unavailable: { reason: status.reason, resetsAt: status.reason === 'allowance_exhausted' ? resetsAt : null } };
  }
  if (signedIn === false) return { selected, usage, unavailable: { reason: 'signed_out', resetsAt: null } };
  // Entitlement needs billing to exist for the account as well as the feature.
  if (billingEnabled === false) return { selected, usage, unavailable: { reason: 'not_available', resetsAt: null } };
  if (me && !me.features.includes(WINGMAN_CLOUD_FEATURE)) return { selected, usage, unavailable: { reason: 'not_entitled', resetsAt: null } };
  if (usage?.exhausted) return { selected, usage, unavailable: { reason: 'allowance_exhausted', resetsAt } };
  return none;
}

// The reasons a subscription answers: the account has none, or has used up what its plan gives.
const OFFER_REASONS: readonly string[] = ['not_entitled', 'allowance_exhausted'];

/**
 * The plan a blocked notice can subscribe to in one click, or null. Only for an account that may subscribe,
 * and only when exactly one plan carries Wingman Cloud: with a choice to make, the Billing tab is the place.
 */
export function wingmanCloudOffer(me: BillingMe, plans: readonly BillingConfigPlan[], reason: WingmanCloudNoticeReason): BillingConfigPlan | null {
  if (!me.canSubscribe || !OFFER_REASONS.includes(reason)) return null;
  const withCloud = plans.filter(plan => plan.features.includes(WINGMAN_CLOUD_FEATURE));
  return withCloud.length === 1 ? withCloud[0] : null;
}
