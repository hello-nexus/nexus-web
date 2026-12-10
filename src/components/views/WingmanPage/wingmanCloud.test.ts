import { describe, expect, it } from 'vitest';
import type { WingmanStatus } from '../../../api/wingman';
import { BILLING_ME_ACTIVE, BILLING_ME_EXHAUSTED, BILLING_ME_NONE } from '../../../api/billingMock';
import { cloudListed, wingmanCloudState } from './wingmanCloud';

const LOCAL = { id: 'ollama', label: 'Local', available: true, models: [{ id: 'q', label: 'Q' }] };
const CLOUD = { id: 'nexus-cloud', label: 'Wingman Cloud', available: true, models: [{ id: 'm', label: 'M' }] };

function status(overrides: Partial<WingmanStatus> = {}): WingmanStatus {
  return { enabled: true, available: true, busy: false, provider: CLOUD.id, model: 'm', effort: 'medium', providers: [LOCAL, CLOUD], reason: null, ...overrides };
}

const blocked = (reason: string, extra: Partial<WingmanStatus> = {}) =>
  status({ available: false, reason, providers: [LOCAL, { ...CLOUD, available: false }], ...extra });

describe('cloudListed', () => {
  it('is true only when the service lists a provider that is not local', () => {
    expect(cloudListed(status())).toBe(true);
    expect(cloudListed(status({ providers: [LOCAL] }))).toBe(false);
    expect(cloudListed(null)).toBe(false);
  });
});

describe('wingmanCloudState usage', () => {
  const withAllowance = (allowance: NonNullable<WingmanStatus['providers'][number]['allowance']>, extra: Partial<WingmanStatus> = {}) =>
    status({ providers: [LOCAL, { ...CLOUD, allowance }], ...extra });

  it('takes usage from the cloud provider on the Wingman status when the service sends it', () => {
    const state = wingmanCloudState({
      status: withAllowance({ usedPercent: 60, resetsAt: '2027-02-01T00:00:00Z', exhausted: false }),
      signedIn: true,
      me: BILLING_ME_ACTIVE,
    });
    expect(state.usage).toEqual({ usedPercent: 60, resetsAt: '2027-02-01T00:00:00Z', exhausted: false });
    expect(state.selected).toBe(true);
    expect(state.unavailable).toBeNull();
  });

  it('keeps a usage the service reports without a reset time', () => {
    const state = wingmanCloudState({ status: withAllowance({ usedPercent: 5, resetsAt: null, exhausted: false }), signedIn: true, me: null });
    expect(state.usage).toEqual({ usedPercent: 5, resetsAt: null, exhausted: false });
  });

  it('falls back to the account billing state when the status carries none', () => {
    const state = wingmanCloudState({ status: status(), signedIn: true, me: BILLING_ME_ACTIVE });
    expect(state.usage).toEqual({ usedPercent: 42, resetsAt: '2027-01-10T00:00:00Z', exhausted: false });
  });

  it('has no usage when neither source has it', () => {
    expect(wingmanCloudState({ status: status(), signedIn: true, me: BILLING_ME_NONE }).usage).toBeNull();
    expect(wingmanCloudState({ status: status(), signedIn: null, me: null }).usage).toBeNull();
  });
});

describe('wingmanCloudState unavailable', () => {
  it.each(['signed_out', 'not_entitled', 'ai_disabled', 'offline'] as const)('passes the service reason %s through', (reason) => {
    const state = wingmanCloudState({ status: blocked(reason), signedIn: true, me: BILLING_ME_ACTIVE });
    expect(state.unavailable).toEqual({ reason, resetsAt: null });
  });

  it('carries the reset time of an exhausted allowance from the provider\'s allowance', () => {
    const exhausted = { usedPercent: 100, resetsAt: '2027-02-01T00:00:00Z', exhausted: true };
    const state = wingmanCloudState({
      status: blocked('allowance_exhausted', { providers: [LOCAL, { ...CLOUD, available: false, allowance: exhausted }] }),
      signedIn: true,
      me: BILLING_ME_ACTIVE,
    });
    expect(state.unavailable).toEqual({ reason: 'allowance_exhausted', resetsAt: '2027-02-01T00:00:00Z' });
  });

  it('takes the reset time from the usage when the status names none', () => {
    const state = wingmanCloudState({ status: blocked('allowance_exhausted'), signedIn: true, me: BILLING_ME_EXHAUSTED });
    expect(state.unavailable).toEqual({ reason: 'allowance_exhausted', resetsAt: '2027-01-10T00:00:00Z' });
  });

  it('derives the reason from the account when the service gives a generic one', () => {
    const generic = blocked('provider_unavailable');
    expect(wingmanCloudState({ status: generic, signedIn: false, me: null }).unavailable).toEqual({ reason: 'signed_out', resetsAt: null });
    expect(wingmanCloudState({ status: generic, signedIn: true, me: BILLING_ME_NONE }).unavailable).toEqual({ reason: 'not_entitled', resetsAt: null });
    expect(wingmanCloudState({ status: generic, signedIn: true, me: BILLING_ME_EXHAUSTED }).unavailable)
      .toEqual({ reason: 'allowance_exhausted', resetsAt: '2027-01-10T00:00:00Z' });
    expect(wingmanCloudState({ status: generic, signedIn: true, me: BILLING_ME_ACTIVE }).unavailable).toBeNull();
    expect(wingmanCloudState({ status: generic, signedIn: null, me: null }).unavailable).toBeNull();
  });

  it('explains a listed but unusable cloud provider while Local is selected', () => {
    const local = status({ provider: LOCAL.id, providers: [LOCAL, { ...CLOUD, available: false }] });
    const state = wingmanCloudState({ status: local, signedIn: false, me: null });
    expect(state.selected).toBe(false);
    expect(state.unavailable).toEqual({ reason: 'signed_out', resetsAt: null });
  });

  it('says nothing while the cloud provider works, Wingman is off, or no cloud provider is listed', () => {
    expect(wingmanCloudState({ status: status(), signedIn: false, me: null }).unavailable).toBeNull();
    expect(wingmanCloudState({ status: blocked('disabled', { enabled: false }), signedIn: false, me: null }).unavailable).toBeNull();
    expect(wingmanCloudState({ status: status({ provider: LOCAL.id, providers: [LOCAL], available: false, reason: 'no_model' }), signedIn: false, me: null }).unavailable).toBeNull();
    expect(wingmanCloudState({ status: null, signedIn: false, me: null })).toEqual({ selected: false, usage: null, unavailable: null });
  });

  it('ignores a local-provider reason while Local is selected and the cloud one works', () => {
    const local = status({ provider: LOCAL.id, available: false, reason: 'model_downloading' });
    expect(wingmanCloudState({ status: local, signedIn: false, me: null }).unavailable).toBeNull();
  });
});
