import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BillingConfig, BillingMe } from '../../../api/billingBackend';
import {
  BILLING_CONFIG, BILLING_CONFIG_TRIAL, BILLING_ME_ACTIVE, BILLING_ME_CANCELED, BILLING_ME_EXHAUSTED, BILLING_ME_NONE,
} from '../../../api/billingMock';
import { BILLING_POLL_INTERVAL_MS } from '../SettingsView/Account/billingPoll';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    language: 'en-US',
    t: (key: string, params?: Record<string, string | number>) => (params ? `${key} ${JSON.stringify(params)}` : key),
  }),
}));

const CHECKOUT_URL = 'https://checkout.stripe.com/c/pay/cs_test_1';
const backend = vi.hoisted(() => ({
  me: null as unknown,
  config: null as unknown,
  getMe: vi.fn(),
  checkout: vi.fn(),
  checkoutEmbedded: vi.fn(),
  openHosted: vi.fn(),
  openDocument: vi.fn(),
}));
vi.mock('../../../api/localBillingBackend', () => ({
  localBillingBackend: {
    surface: 'app',
    getMe: (...args: unknown[]) => backend.getMe(...args),
    getConfig: async () => backend.config,
    checkout: (...args: unknown[]) => backend.checkout(...args),
    checkoutEmbedded: (...args: unknown[]) => backend.checkoutEmbedded(...args),
    allowsEmbedOrigin: (origin: string) => origin === 'https://api.hellonexus.com',
    openHosted: (...args: unknown[]) => backend.openHosted(...args),
    openDocument: (...args: unknown[]) => backend.openDocument(...args),
  },
}));

import { appBilling } from '../../../lib/appBillingLive';
import { AppBillingEmbed } from '../SettingsView/Account/AppBillingEmbed';
import { WingmanCloudGate } from './WingmanCloudGate';

let serial = 0;
/** Points the app's billing state at an account with this state and lets the read land. */
async function signIn(me: BillingMe | null, config: BillingConfig = BILLING_CONFIG) {
  backend.getMe.mockResolvedValue(me ? { ok: true, data: me } : { ok: false, status: 403, code: 'no_session' });
  backend.config = config;
  serial += 1;
  await act(async () => {
    appBilling.setAccount(me ? `acct-${serial}` : null);
    for (let i = 0; i < 4; i += 1) await Promise.resolve();
  });
}

const subscribeButton = () => screen.queryByRole('button', { name: 'account.billing.subscribe' });
const billingButton = () => screen.queryByRole('button', { name: 'wingman.cloud.openBilling' });

beforeEach(() => {
  backend.getMe.mockReset();
  backend.checkout.mockReset().mockResolvedValue({ ok: true, data: { url: CHECKOUT_URL } });
  // An api without the embedded mode, so Subscribe takes the hosted page unless a test gives it a form.
  backend.checkoutEmbedded.mockReset().mockResolvedValue({ ok: false, status: 400, code: null });
  backend.openHosted.mockReset();
  backend.openDocument.mockReset();
});
afterEach(async () => {
  vi.useRealTimers();
  await act(async () => { appBilling.setAccount(null); });
});

describe('WingmanCloudGate', () => {
  it.each([
    ['not_entitled', BILLING_ME_NONE],
    ['allowance_exhausted', BILLING_ME_CANCELED],
  ] as const)('%s, account may subscribe: one click on Subscribe opens Checkout, with the terms line and no Billing link', async (reason, me) => {
    await signIn(me);
    const onOpenBilling = vi.fn();
    render(<WingmanCloudGate unavailable={{ reason, resetsAt: null }} onOpenBilling={onOpenBilling} />);

    expect(billingButton()).toBeNull();
    expect(screen.getByText('account.billing.clickwrap.month {"plan":"Nexus Pro","price":"$9.99"}')).toBeInTheDocument();
    await act(async () => { fireEvent.click(subscribeButton() as HTMLElement); });

    expect(backend.checkout).toHaveBeenCalledExactlyOnceWith('pro', BILLING_CONFIG.termsVersion);
    expect(backend.openHosted).toHaveBeenCalledExactlyOnceWith(CHECKOUT_URL);
    expect(onOpenBilling).not.toHaveBeenCalled();
  });

  it('after the click shows the browser wait, offers the page again, and gives way once the plan is active', async () => {
    await signIn(BILLING_ME_NONE);
    vi.useFakeTimers();
    render(<WingmanCloudGate unavailable={{ reason: 'not_entitled', resetsAt: null }} onOpenBilling={() => {}} />);
    await act(async () => { fireEvent.click(subscribeButton() as HTMLElement); });

    expect(screen.getByText('account.billing.wait.title')).toBeInTheDocument();
    expect(subscribeButton()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'account.billing.wait.reopen' }));
    expect(backend.openHosted).toHaveBeenCalledTimes(2);

    backend.getMe.mockResolvedValue({ ok: true, data: BILLING_ME_ACTIVE });
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS); });
    expect(screen.queryByText('account.billing.wait.title')).toBeNull();
    expect(subscribeButton()).toBeNull();
  });

  it('with the in-page form: one click opens Checkout in the app\'s dialog, nothing opens in the browser and the notice stays as it was', async () => {
    await signIn(BILLING_ME_NONE);
    backend.checkoutEmbedded.mockResolvedValue({ ok: true, data: { clientSecret: 'cs_test_secret', embedUrl: 'https://api.hellonexus.com/billing/embed' } });
    render(<><AppBillingEmbed /><WingmanCloudGate unavailable={{ reason: 'not_entitled', resetsAt: null }} onOpenBilling={() => {}} /></>);
    await act(async () => { fireEvent.click(subscribeButton() as HTMLElement); });

    expect(backend.checkoutEmbedded).toHaveBeenCalledExactlyOnceWith('pro', BILLING_CONFIG.termsVersion);
    expect(document.querySelector('iframe')?.getAttribute('src')).toBe(`https://api.hellonexus.com/billing/embed?parent=${encodeURIComponent(window.location.origin)}#cs=cs_test_secret`);
    expect(backend.openHosted).not.toHaveBeenCalled();
    expect(screen.queryByText('account.billing.wait.title')).toBeNull();
    expect(subscribeButton()).not.toBeNull();
  });

  it('stopping the wait brings Subscribe back', async () => {
    await signIn(BILLING_ME_NONE);
    render(<WingmanCloudGate unavailable={{ reason: 'not_entitled', resetsAt: null }} />);
    await act(async () => { fireEvent.click(subscribeButton() as HTMLElement); });
    fireEvent.click(screen.getByRole('button', { name: 'account.billing.stopWaiting' }));
    expect(screen.queryByText('account.billing.wait.title')).toBeNull();
    expect(subscribeButton()).not.toBeNull();
  });

  it('states a deferred first charge beside the terms line', async () => {
    await signIn(BILLING_ME_NONE, BILLING_CONFIG_TRIAL);
    render(<WingmanCloudGate unavailable={{ reason: 'not_entitled', resetsAt: null }} />);
    expect(screen.getByText(/^account\.billing\.firstCharge\.trial \{"days":"7"/)).toBeInTheDocument();
  });

  it('reports the start and, when it is refused, the failure so a held Wingman Pro choice can be dropped', async () => {
    await signIn(BILLING_ME_NONE);
    backend.checkout.mockResolvedValue({ ok: false, status: 400, code: 'email_unverified' });
    const onSubscribeStart = vi.fn();
    const onSubscribeFailed = vi.fn();
    render(<WingmanCloudGate unavailable={{ reason: 'not_entitled', resetsAt: null }} onSubscribeStart={onSubscribeStart} onSubscribeFailed={onSubscribeFailed} />);
    await act(async () => { fireEvent.click(subscribeButton() as HTMLElement); });
    expect(onSubscribeStart).toHaveBeenCalledTimes(1);
    expect(onSubscribeFailed).toHaveBeenCalledTimes(1);
  });

  it('shows why a start was refused and opens nothing', async () => {
    await signIn(BILLING_ME_NONE);
    backend.checkout.mockResolvedValue({ ok: false, status: 400, code: 'email_unverified' });
    render(<WingmanCloudGate unavailable={{ reason: 'not_entitled', resetsAt: null }} />);
    await act(async () => { fireEvent.click(subscribeButton() as HTMLElement); });
    expect(screen.getByRole('alert')).toHaveTextContent('account.billing.error.emailUnverified');
    expect(backend.openHosted).not.toHaveBeenCalled();
    expect(subscribeButton()).not.toBeNull();
  });

  it('opens the terms in the browser', async () => {
    await signIn(BILLING_ME_NONE);
    render(<WingmanCloudGate unavailable={{ reason: 'not_entitled', resetsAt: null }} variant="card" />);
    fireEvent.click(screen.getByRole('link', { name: 'account.billing.terms' }));
    expect(backend.openDocument).toHaveBeenCalledExactlyOnceWith('https://hellonexus.com/terms');
  });

  it('a subscriber out of allowance is not offered a second plan: the notice links to Billing', async () => {
    await signIn(BILLING_ME_EXHAUSTED);
    const onOpenBilling = vi.fn();
    render(<WingmanCloudGate unavailable={{ reason: 'allowance_exhausted', resetsAt: null }} onOpenBilling={onOpenBilling} />);
    expect(subscribeButton()).toBeNull();
    fireEvent.click(billingButton() as HTMLElement);
    expect(onOpenBilling).toHaveBeenCalledTimes(1);
  });

  it.each(['ai_disabled', 'offline', 'signed_out', 'not_available'] as const)('%s is nothing a subscription fixes: no Subscribe', async (reason) => {
    await signIn(BILLING_ME_NONE);
    render(<WingmanCloudGate unavailable={{ reason, resetsAt: null }} onOpenBilling={() => {}} />);
    expect(subscribeButton()).toBeNull();
    expect(screen.queryByText(/account\.billing\.clickwrap/)).toBeNull();
  });

  it('an account billing is off for sees the plain notice: no Subscribe, no terms, no request', async () => {
    await signIn({ ...BILLING_ME_NONE, enabled: false });
    const off = render(<WingmanCloudGate unavailable={{ reason: 'not_available', resetsAt: null }} />);
    const shown = off.container.innerHTML;
    off.unmount();
    await signIn(null);
    const signedOut = render(<WingmanCloudGate unavailable={{ reason: 'not_available', resetsAt: null }} />);

    expect(shown).toBe(signedOut.container.innerHTML);
    expect(subscribeButton()).toBeNull();
    expect(backend.checkout).not.toHaveBeenCalled();
  });

  it('with no plan, or more than one, carrying Wingman Cloud there is nothing to pick for the user: the notice links to Billing', async () => {
    const plan = BILLING_CONFIG.plans[0];
    await signIn(BILLING_ME_NONE, { ...BILLING_CONFIG, plans: [plan, { ...plan, id: 'pro-year', interval: 'year' }] });
    const two = render(<WingmanCloudGate unavailable={{ reason: 'not_entitled', resetsAt: null }} onOpenBilling={() => {}} />);
    expect(subscribeButton()).toBeNull();
    expect(billingButton()).not.toBeNull();
    two.unmount();

    await signIn(BILLING_ME_NONE, { ...BILLING_CONFIG, plans: [] });
    render(<WingmanCloudGate unavailable={{ reason: 'not_entitled', resetsAt: null }} onOpenBilling={() => {}} />);
    expect(subscribeButton()).toBeNull();
    expect(billingButton()).not.toBeNull();
  });
});
