import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BillingBackend, BillingConfig, BillingEmbedSession, BillingMe, BillingResult, BillingSurface } from '../../../../api/billingBackend';
import {
  BILLING_CONFIG, BILLING_CONFIG_TRIAL, BILLING_INVOICES, BILLING_ME_ACTIVE, BILLING_ME_CANCELED, BILLING_ME_CANCELING,
  BILLING_ME_COMPLIMENTARY, BILLING_ME_COMPLIMENTARY_SUBSCRIBED, BILLING_ME_EXHAUSTED, BILLING_ME_NONE, BILLING_ME_PAST_DUE,
  BILLING_ME_TRIALING, BILLING_ME_WITHDRAWABLE,
} from '../../../../api/billingMock';
import { ToastProvider } from '../../../common/Toast/Toast';
import { AccountBillingSection } from './AccountBillingSection';
import { BillingEmbedHost } from './BillingEmbedModal';
import { useBillingAccess, type BillingCheckoutReturn } from './useBillingAccess';
import { BILLING_POLL_INTERVAL_MS, BILLING_POLL_TIMEOUT_MS } from './billingPoll';

vi.mock('../../../../lib/i18n', () => ({
  useTranslation: () => ({
    language: 'en-US',
    t: (key: string, params?: Record<string, string | number>) => (params ? `${key} ${JSON.stringify(params)}` : key),
  }),
}));

const CHECKOUT_URL = 'https://checkout.stripe.com/c/pay/cs_test_1';
const PORTAL_URL = 'https://billing.stripe.com/p/session/test_1';
const ok = <T,>(data: T): BillingResult<T> => ({ ok: true, data });
const fail = (status: number, code: string | null): BillingResult<never> => ({ ok: false, status, code });

function makeBackend(me: BillingMe, surface: BillingSurface = 'app') {
  return {
    surface,
    getConfig: vi.fn(async () => BILLING_CONFIG),
    getMe: vi.fn(async (): Promise<BillingResult<BillingMe>> => ok(me)),
    checkout: vi.fn(async () => ok({ url: CHECKOUT_URL })),
    // An api without the embedded mode, so these tests run the Stripe-hosted flow; the in-page form has its own below.
    checkoutEmbedded: vi.fn(async (): Promise<BillingResult<BillingEmbedSession>> => fail(400, null)),
    cancel: vi.fn(async (): Promise<BillingResult<BillingMe>> => ok(BILLING_ME_CANCELING)),
    resume: vi.fn(async (): Promise<BillingResult<BillingMe>> => ok(BILLING_ME_ACTIVE)),
    withdraw: vi.fn(async (): Promise<BillingResult<BillingMe>> => ok(BILLING_ME_NONE)),
    paymentMethod: vi.fn(async () => ok({ url: PORTAL_URL })),
    paymentMethodEmbedded: vi.fn(async (): Promise<BillingResult<BillingEmbedSession>> => fail(400, null)),
    allowsEmbedOrigin: (origin: string) => origin === 'https://api.hellonexus.com',
    listInvoices: vi.fn(async () => BILLING_INVOICES),
    openHosted: vi.fn(),
    openDocument: vi.fn(),
  } satisfies BillingBackend;
}

interface RenderOptions {
  config?: BillingConfig;
  checkoutReturn?: BillingCheckoutReturn | null;
}

/** The section the way its callers mount it: under the hook that holds the account's billing state. `show` false is another Account tab. */
function Harness({ backend, checkoutReturn = null, show = true }: { backend: BillingBackend; checkoutReturn?: BillingCheckoutReturn | null; show?: boolean }) {
  const { access, controller } = useBillingAccess(backend, 'acct-1', checkoutReturn);
  if (access.status !== 'on') return <div data-testid="no-billing">{access.status}</div>;
  if (!show) return <><BillingEmbedHost access={access} controller={controller} /><div data-testid="other-tab" /></>;
  return (
    <>
      <BillingEmbedHost access={access} controller={controller} />
      <AccountBillingSection backend={backend} billing={access} controller={controller} checkoutReturn={checkoutReturn} />
    </>
  );
}

const flush = async () => { for (let i = 0; i < 4; i += 1) await act(async () => {}); };

async function renderSection(backend: ReturnType<typeof makeBackend>, options: RenderOptions = {}) {
  if (options.config) backend.getConfig.mockResolvedValue(options.config);
  const ui = (show: boolean) => <ToastProvider><Harness backend={backend} checkoutReturn={options.checkoutReturn} show={show} /></ToastProvider>;
  const view = render(ui(true));
  await flush();
  return { ...view, show: (show: boolean) => view.rerender(ui(show)) };
}

const subscribeButton = () => screen.getByRole('button', { name: 'account.billing.subscribe' });

afterEach(() => { vi.useRealTimers(); });

describe('AccountBillingSection states', () => {
  it('no access: shows the plan card with price, renewal, what is included, how to cancel, and Subscribe ready with the terms line under it, no tick box', async () => {
    await renderSection(makeBackend(BILLING_ME_NONE));

    expect(screen.getByRole('heading', { name: 'Nexus Pro' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'PRO' })).toBeInTheDocument();
    expect(screen.getByText('account.billing.price.month {"price":"$9.99"}')).toBeInTheDocument();
    expect(screen.getByText('account.billing.renews.month')).toBeInTheDocument();
    expect(screen.getByText('wingman.mode.cloud')).toBeInTheDocument();
    expect(screen.getByText('account.billing.pro.wingman.description')).toBeInTheDocument();
    expect(screen.getByText('account.billing.howToCancel')).toBeInTheDocument();
    expect(screen.queryByText(/account\.billing\.firstCharge/)).toBeNull();
    expect(screen.queryByText('account.billing.subscription.title')).toBeNull();
    expect(screen.queryByRole('meter')).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(subscribeButton()).toBeEnabled();
    expect(screen.getByText('account.billing.clickwrap.month {"plan":"Nexus Pro","price":"$9.99"}')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'account.billing.terms' })).toBeInTheDocument();
  });

  it('no access: states the trial terms only for a plan with a trial', async () => {
    await renderSection(makeBackend(BILLING_ME_NONE), { config: BILLING_CONFIG_TRIAL });
    expect(screen.getByText(/^account\.billing\.firstCharge\.trial \{"days":"7"/)).toBeInTheDocument();
  });

  it('complimentary: shows the end date, the usage meter, and offers Subscribe with the first charge after the complimentary period', async () => {
    await renderSection(makeBackend(BILLING_ME_COMPLIMENTARY), { config: BILLING_CONFIG_TRIAL });

    expect(screen.getByText(/^account\.billing\.status\.complimentary \{"date":"/)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'PRO' })).toBeInTheDocument();
    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '12');
    expect(screen.getByText(/^account\.billing\.firstCharge\.complimentary /)).toBeInTheDocument();
    expect(screen.queryByText(/account\.billing\.firstCharge\.trial/)).toBeNull();
    expect(subscribeButton()).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'account.billing.cancel.button' })).toBeNull();
  });

  it('subscribed: shows plan, status, next charge, card, usage, invoices and the cancel and card actions', async () => {
    await renderSection(makeBackend(BILLING_ME_ACTIVE));

    expect(screen.getAllByText('Nexus Pro')).toHaveLength(2);
    expect(screen.getByRole('img', { name: 'PRO' })).toBeInTheDocument();
    expect(screen.getByText('wingman.cloud.usage.label')).toBeInTheDocument();
    expect(screen.queryByText('account.billing.price.month {"price":"$9.99"}')).toBeNull();
    expect(screen.getByText('account.billing.status.active')).toBeInTheDocument();
    expect(screen.getByText(/^account\.billing\.nextCharge\.value \{"amount":"\$9\.99","date":"/)).toBeInTheDocument();
    expect(screen.getByText('account.billing.paymentMethod.value {"brand":"Visa","last4":"4242"}')).toBeInTheDocument();
    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '42');
    expect(screen.getByText(/^wingman\.cloud\.usage\.resets /)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'account.billing.changeCard' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'account.billing.cancel.button' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'account.billing.subscribe' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'account.billing.resume.button' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'account.billing.withdraw.button' })).toBeNull();
    expect(screen.getByText('account.billing.invoices.title')).toBeInTheDocument();
    expect(screen.getByText('NX-0002')).toBeInTheDocument();
    expect(screen.getByText('account.billing.invoices.status.paid')).toBeInTheDocument();
  });

  it('trialing: shows when the trial ends', async () => {
    await renderSection(makeBackend(BILLING_ME_TRIALING));
    expect(screen.getByText('account.billing.status.trialing')).toBeInTheDocument();
    expect(screen.getByText('account.billing.trialEnds.label')).toBeInTheDocument();
  });

  it('past due: warns with a Change card action', async () => {
    const backend = makeBackend(BILLING_ME_PAST_DUE);
    await renderSection(backend);

    const warning = screen.getByText('account.billing.pastDue').closest('[data-tone="warning"]') as HTMLElement;
    expect(warning).not.toBeNull();
    await act(async () => { fireEvent.click(within(warning).getByRole('button', { name: 'account.billing.changeCard' })); });
    expect(backend.paymentMethod).toHaveBeenCalledTimes(1);
    expect(backend.openHosted).toHaveBeenCalledWith(PORTAL_URL);
  });

  it('set to end: offers Resume in place of Cancel and applies the returned state', async () => {
    const backend = makeBackend(BILLING_ME_CANCELING);
    await renderSection(backend);

    expect(screen.queryByRole('button', { name: 'account.billing.cancel.button' })).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'account.billing.resume.button' })); });
    expect(backend.resume).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'account.billing.resume.button' })).toBeNull();
    expect(screen.getByRole('button', { name: 'account.billing.cancel.button' })).toBeInTheDocument();
  });

  it('exhausted allowance: the meter reads full', async () => {
    await renderSection(makeBackend(BILLING_ME_EXHAUSTED));
    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '100');
  });

  it('subscribed during a complimentary period: shows both and offers nothing', async () => {
    await renderSection(makeBackend(BILLING_ME_COMPLIMENTARY_SUBSCRIBED));
    expect(screen.getByText('account.billing.status.trialing')).toBeInTheDocument();
    expect(screen.getByText(/^account\.billing\.status\.complimentary /)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'account.billing.subscribe' })).toBeNull();
    expect(screen.queryByText('account.billing.trialEnds.label')).toBeNull();
  });

  it('a canceled subscription: shows the status with no card or cancel actions and offers the plan again', async () => {
    await renderSection(makeBackend(BILLING_ME_CANCELED));
    expect(screen.getByText('account.billing.status.canceled')).toBeInTheDocument();
    expect(screen.queryByText('account.billing.pro.activePitch')).toBeNull();
    expect(screen.getByText('account.billing.pro.pitch')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'account.billing.changeCard' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'account.billing.cancel.button' })).toBeNull();
    expect(subscribeButton()).toBeInTheDocument();
  });

  it('renders nothing when the account says billing is off', async () => {
    const { container } = await renderSection(makeBackend({ ...BILLING_ME_ACTIVE, enabled: false }));
    expect(container.querySelector('section')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('img', { name: 'PRO' })).toBeNull();
  });

  it('goes away when a later read says billing was turned off for the account', async () => {
    const backend = makeBackend(BILLING_ME_ACTIVE);
    backend.cancel.mockResolvedValue(fail(409, 'no_subscription'));
    await renderSection(backend);
    backend.getMe.mockResolvedValue(ok({ ...BILLING_ME_NONE, enabled: false }));
    fireEvent.click(screen.getByRole('button', { name: 'account.billing.cancel.button' }));
    await act(async () => { fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'account.billing.cancel.button' })); });
    await flush();
    expect(screen.getByTestId('no-billing')).toHaveTextContent('off');
  });
});

describe('AccountBillingSection across tab switches', () => {
  it('shows the state as changed, not the one it first mounted with, after leaving and returning', async () => {
    const backend = makeBackend(BILLING_ME_ACTIVE);
    const view = await renderSection(backend);
    fireEvent.click(screen.getByRole('button', { name: 'account.billing.cancel.button' }));
    await act(async () => { fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'account.billing.cancel.button' })); });
    expect(screen.getByRole('button', { name: 'account.billing.resume.button' })).toBeInTheDocument();

    view.show(false);
    expect(screen.getByTestId('other-tab')).toBeInTheDocument();
    view.show(true);
    await flush();

    expect(screen.getByRole('button', { name: 'account.billing.resume.button' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'account.billing.cancel.button' })).toBeNull();
  });

  it('keeps a checkout wait running while the tab is away, and returns to the subscription it found', async () => {
    const backend = makeBackend(BILLING_ME_NONE);
    const view = await renderSection(backend);
    vi.useFakeTimers();
    await act(async () => { fireEvent.click(subscribeButton()); });
    expect(screen.getByText('account.billing.wait.title')).toBeInTheDocument();

    view.show(false);
    const readsAway = backend.getMe.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS); });
    expect(backend.getMe).toHaveBeenCalledTimes(readsAway + 1);

    backend.getMe.mockResolvedValue(ok(BILLING_ME_ACTIVE));
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS); });
    view.show(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });

    expect(screen.getByText('account.billing.status.active')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'account.billing.subscribe' })).toBeNull();
    expect(screen.queryByText('account.billing.wait.title')).toBeNull();
  });

  it('still shows the wait when the tab comes back before the payment lands', async () => {
    const backend = makeBackend(BILLING_ME_NONE);
    const view = await renderSection(backend);
    vi.useFakeTimers();
    await act(async () => { fireEvent.click(subscribeButton()); });

    view.show(false);
    view.show(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });

    expect(screen.getByText('account.billing.wait.title')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'account.billing.subscribe' })).toBeNull();
  });
});

describe('AccountBillingSection subscribe', () => {
  it('one click sends the config terms version, opens checkout and waits, with the page on offer again', async () => {
    const backend = makeBackend(BILLING_ME_NONE);
    await renderSection(backend);

    await act(async () => { fireEvent.click(subscribeButton()); });

    expect(backend.checkout).toHaveBeenCalledExactlyOnceWith('pro', '2026-12-01');
    expect(backend.openHosted).toHaveBeenCalledExactlyOnceWith(CHECKOUT_URL);
    expect(screen.getByText('account.billing.wait.title')).toBeInTheDocument();
    expect(screen.getByText('account.billing.wait.body')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'account.billing.subscribe' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'account.billing.wait.reopen' }));
    expect(backend.openHosted.mock.calls).toEqual([[CHECKOUT_URL], [CHECKOUT_URL]]);
    expect(backend.checkout).toHaveBeenCalledTimes(1);
  });

  it('starts one checkout for a double click', async () => {
    const backend = makeBackend(BILLING_ME_NONE);
    let finish: (value: BillingResult<{ url: string }>) => void = () => {};
    backend.checkout.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    await renderSection(backend);

    fireEvent.click(subscribeButton());
    fireEvent.click(subscribeButton());
    await act(async () => { finish(ok({ url: CHECKOUT_URL })); });

    expect(backend.checkout).toHaveBeenCalledTimes(1);
    expect(backend.openHosted).toHaveBeenCalledTimes(1);
  });

  it('polls every interval while waiting and shows the subscription once access changes', async () => {
    const backend = makeBackend(BILLING_ME_NONE);
    await renderSection(backend);
    vi.useFakeTimers();
    await act(async () => { fireEvent.click(subscribeButton()); });
    const readsBefore = backend.getMe.mock.calls.length;

    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS); });
    expect(backend.getMe).toHaveBeenCalledTimes(readsBefore + 1);
    expect(screen.getByText('account.billing.wait.title')).toBeInTheDocument();

    backend.getMe.mockResolvedValue(ok(BILLING_ME_ACTIVE));
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS); });
    expect(screen.queryByText('account.billing.wait.title')).toBeNull();
    expect(screen.getByText('account.billing.status.active')).toBeInTheDocument();

    const readsAfter = backend.getMe.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS * 5); });
    expect(backend.getMe).toHaveBeenCalledTimes(readsAfter);
  });

  it('stops polling when the user stops waiting', async () => {
    const backend = makeBackend(BILLING_ME_NONE);
    await renderSection(backend);
    vi.useFakeTimers();
    await act(async () => { fireEvent.click(subscribeButton()); });

    fireEvent.click(screen.getByRole('button', { name: 'account.billing.stopWaiting' }));
    const reads = backend.getMe.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS * 5); });

    expect(backend.getMe).toHaveBeenCalledTimes(reads);
    expect(screen.queryByText('account.billing.wait.title')).toBeNull();
    expect(subscribeButton()).toBeInTheDocument();
  });

  it('stops polling after the timeout and says no payment was seen', async () => {
    const backend = makeBackend(BILLING_ME_NONE);
    await renderSection(backend);
    vi.useFakeTimers();
    await act(async () => { fireEvent.click(subscribeButton()); });

    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_TIMEOUT_MS); });
    expect(screen.getByText('account.billing.waitTimedOut')).toBeInTheDocument();
    expect(screen.queryByText('account.billing.wait.title')).toBeNull();

    const reads = backend.getMe.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS * 5); });
    expect(backend.getMe).toHaveBeenCalledTimes(reads);
  });

  it('a complimentary account that subscribes stops waiting once the subscription exists', async () => {
    const backend = makeBackend(BILLING_ME_COMPLIMENTARY);
    await renderSection(backend);
    vi.useFakeTimers();
    await act(async () => { fireEvent.click(subscribeButton()); });

    backend.getMe.mockResolvedValue(ok(BILLING_ME_COMPLIMENTARY_SUBSCRIBED));
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS); });
    expect(screen.queryByText('account.billing.wait.title')).toBeNull();
    expect(screen.getByText('account.billing.status.trialing')).toBeInTheDocument();
  });

  it.each([
    ['billing_disabled', 403, 'account.billing.error.billingDisabled'],
    ['email_unverified', 400, 'account.billing.error.emailUnverified'],
    ['plan_not_found', 404, 'account.billing.error.planNotFound'],
    ['already_subscribed', 409, 'account.billing.error.alreadySubscribed'],
  ])('shows the translated message for %s and opens nothing', async (code, status, key) => {
    const backend = makeBackend(BILLING_ME_NONE);
    backend.checkout.mockResolvedValueOnce(fail(status, code));
    await renderSection(backend);
    await act(async () => { fireEvent.click(subscribeButton()); });

    expect(screen.getByRole('alert')).toHaveTextContent(key);
    expect(backend.openHosted).not.toHaveBeenCalled();
    expect(screen.queryByText('account.billing.wait.title')).toBeNull();
  });

  it('outdated terms: reads the config again, so the next click sends the new version', async () => {
    const backend = makeBackend(BILLING_ME_NONE);
    backend.checkout.mockResolvedValueOnce(fail(400, 'terms_outdated'));
    await renderSection(backend);
    backend.getConfig.mockResolvedValue({ ...BILLING_CONFIG, termsVersion: '2027-01-01' });
    await act(async () => { fireEvent.click(subscribeButton()); });
    await flush();

    expect(screen.getByRole('alert')).toHaveTextContent('account.billing.error.termsOutdated');
    expect(backend.getConfig).toHaveBeenCalledTimes(2);
    expect(backend.openHosted).not.toHaveBeenCalled();

    await act(async () => { fireEvent.click(subscribeButton()); });
    expect(backend.checkout).toHaveBeenLastCalledWith('pro', '2027-01-01');
    expect(backend.openHosted).toHaveBeenCalledExactlyOnceWith(CHECKOUT_URL);
  });

  it.each(['javascript:alert(1)', 'https://evil.example/pay', 'https://checkout.stripe.com.evil.example/c/pay'])('refuses the checkout link %s: only a Stripe page is opened', async (url) => {
    const backend = makeBackend(BILLING_ME_NONE);
    backend.checkout.mockResolvedValueOnce(ok({ url }));
    await renderSection(backend);
    await act(async () => { fireEvent.click(subscribeButton()); });

    expect(backend.openHosted).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('account.error.generic');
    expect(screen.queryByText('account.billing.wait.title')).toBeNull();
  });

  it('refuses a card-change link that is not a Stripe page', async () => {
    const backend = makeBackend(BILLING_ME_ACTIVE);
    backend.paymentMethod.mockResolvedValueOnce(ok({ url: 'https://evil.example/portal' }));
    await renderSection(backend);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'account.billing.changeCard' })); });

    expect(backend.openHosted).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('account.error.generic');
  });
});

describe('AccountBillingSection in-page form', () => {
  const EMBED: BillingEmbedSession = { clientSecret: 'cs_test_secret', embedUrl: 'https://api.hellonexus.com/billing/embed' };
  const SRC = `https://api.hellonexus.com/billing/embed?parent=${encodeURIComponent(window.location.origin)}#cs=cs_test_secret`;
  const frame = () => document.querySelector('iframe');
  const done = () => act(() => {
    window.dispatchEvent(new MessageEvent('message', { origin: 'https://api.hellonexus.com', source: frame()?.contentWindow, data: { type: 'nexus-billing', state: 'complete' } }));
  });

  it.each(['app', 'web'] as const)('%s: one click on Subscribe opens Checkout over the page, with no browser, no navigation and the offer still behind it', async (surface) => {
    const backend = makeBackend(BILLING_ME_NONE, surface);
    backend.checkoutEmbedded.mockResolvedValue(ok(EMBED));
    await renderSection(backend);
    await act(async () => { fireEvent.click(subscribeButton()); });

    expect(backend.checkoutEmbedded).toHaveBeenCalledExactlyOnceWith('pro', '2026-12-01');
    expect(frame()?.getAttribute('src')).toBe(SRC);
    expect(screen.getByRole('alertdialog')).toHaveTextContent('account.billing.embed.title {"plan":"Nexus Pro"}');
    expect(backend.openHosted).not.toHaveBeenCalled();
    expect(backend.checkout).not.toHaveBeenCalled();
    expect(screen.queryByText('account.billing.wait.title')).toBeNull();
    expect(subscribeButton()).toBeEnabled();
  });

  it('the form reporting done closes it and shows the plan activating, then the subscription once the account has it', async () => {
    const backend = makeBackend(BILLING_ME_NONE);
    backend.checkoutEmbedded.mockResolvedValue(ok(EMBED));
    await renderSection(backend);
    vi.useFakeTimers();
    await act(async () => { fireEvent.click(subscribeButton()); });
    done();

    expect(frame()).toBeNull();
    expect(screen.getByText('account.billing.activating')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'account.billing.wait.reopen' })).toBeNull();

    backend.getMe.mockResolvedValue(ok(BILLING_ME_ACTIVE));
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS); });
    expect(screen.getByText('account.billing.status.active')).toBeInTheDocument();
  });

  it('Cancel closes the form and leaves the offer as it was', async () => {
    const backend = makeBackend(BILLING_ME_NONE);
    backend.checkoutEmbedded.mockResolvedValue(ok(EMBED));
    await renderSection(backend);
    await act(async () => { fireEvent.click(subscribeButton()); });
    await act(async () => { fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'confirm.cancel' })); });

    expect(frame()).toBeNull();
    expect(subscribeButton()).toBeEnabled();
    expect(screen.queryByText('account.billing.wait.title')).toBeNull();
  });

  it('the form stays open over another tab of the page', async () => {
    const backend = makeBackend(BILLING_ME_NONE);
    backend.checkoutEmbedded.mockResolvedValue(ok(EMBED));
    const view = await renderSection(backend);
    await act(async () => { fireEvent.click(subscribeButton()); });
    view.show(false);
    expect(frame()?.getAttribute('src')).toBe(SRC);
  });

  it('Change card opens its form over the page and reads the account when it is done', async () => {
    const backend = makeBackend(BILLING_ME_ACTIVE);
    backend.paymentMethodEmbedded.mockResolvedValue(ok(EMBED));
    await renderSection(backend);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'account.billing.changeCard' })); });

    expect(frame()?.getAttribute('src')).toBe(SRC);
    expect(screen.getByRole('alertdialog')).toHaveTextContent('account.billing.changeCard');
    expect(backend.paymentMethod).not.toHaveBeenCalled();
    expect(backend.openHosted).not.toHaveBeenCalled();

    const reads = backend.getMe.mock.calls.length;
    await done();
    expect(frame()).toBeNull();
    expect(backend.getMe).toHaveBeenCalledTimes(reads + 1);
  });
});

describe('AccountBillingSection manage', () => {
  it('cancel asks first, then runs to the period end', async () => {
    const backend = makeBackend(BILLING_ME_ACTIVE);
    await renderSection(backend);

    fireEvent.click(screen.getByRole('button', { name: 'account.billing.cancel.button' }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('account.billing.cancel.confirmTitle {"plan":"Nexus Pro"}');
    expect(backend.cancel).not.toHaveBeenCalled();

    const buttons = within(dialog).getAllByRole('button');
    expect(buttons[0]).toHaveTextContent('account.billing.cancel.keep');
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'account.billing.cancel.button' })); });

    expect(backend.cancel).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'account.billing.resume.button' })).toBeInTheDocument();
  });

  it('keeping the plan from the dialog cancels nothing', async () => {
    const backend = makeBackend(BILLING_ME_ACTIVE);
    await renderSection(backend);
    fireEvent.click(screen.getByRole('button', { name: 'account.billing.cancel.button' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'account.billing.cancel.keep' }));

    expect(backend.cancel).not.toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('withdrawal shows only with a deadline and takes two steps', async () => {
    const backend = makeBackend(BILLING_ME_WITHDRAWABLE);
    await renderSection(backend);

    expect(screen.getByText(/^account\.billing\.withdraw\.description \{"date":"/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'account.billing.withdraw.button' }));
    expect(backend.withdraw).not.toHaveBeenCalled();

    const dialog = screen.getByRole('alertdialog');
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'account.billing.withdraw.confirm' })); });
    expect(backend.withdraw).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('a refused withdrawal shows its message and reads the account again', async () => {
    const backend = makeBackend(BILLING_ME_WITHDRAWABLE);
    backend.withdraw.mockResolvedValueOnce(fail(409, 'withdrawal_not_available'));
    await renderSection(backend);
    const reads = backend.getMe.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'account.billing.withdraw.button' }));
    await act(async () => { fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'account.billing.withdraw.confirm' })); });

    expect(screen.getByRole('alert')).toHaveTextContent('account.billing.error.withdrawalNotAvailable');
    expect(backend.getMe.mock.calls.length).toBeGreaterThan(reads);
  });

  it('opens no invoice link that is not a Stripe page', async () => {
    const backend = makeBackend(BILLING_ME_ACTIVE);
    backend.listInvoices.mockResolvedValue([{ ...BILLING_INVOICES[0], hostedUrl: 'https://evil.example/i', pdfUrl: 'javascript:alert(1)' }]);
    await renderSection(backend);

    fireEvent.click(screen.getByRole('button', { name: 'account.billing.invoices.view' }));
    fireEvent.click(screen.getByRole('button', { name: 'account.billing.invoices.pdf' }));
    expect(backend.openDocument).not.toHaveBeenCalled();
  });

  it('opens the terms through the backend', async () => {
    const backend = makeBackend(BILLING_ME_NONE);
    await renderSection(backend);
    fireEvent.click(screen.getByRole('link', { name: 'account.billing.terms' }));
    expect(backend.openDocument).toHaveBeenCalledExactlyOnceWith('https://hellonexus.com/terms');
  });

  it('opens an invoice page and its PDF beside the app', async () => {
    const backend = makeBackend(BILLING_ME_ACTIVE);
    await renderSection(backend);

    fireEvent.click(screen.getAllByRole('button', { name: 'account.billing.invoices.view' })[0]);
    expect(backend.openDocument).toHaveBeenLastCalledWith('https://invoice.stripe.com/i/in_2');
    const pdfButtons = screen.getAllByRole('button', { name: 'account.billing.invoices.pdf' });
    expect(pdfButtons).toHaveLength(1);
    fireEvent.click(pdfButtons[0]);
    expect(backend.openDocument).toHaveBeenLastCalledWith('https://pay.stripe.com/invoice/in_2/pdf');
  });
});

describe('AccountBillingSection on the website', () => {
  it('Subscribe leaves for checkout and does not poll', async () => {
    const backend = makeBackend(BILLING_ME_NONE, 'web');
    await renderSection(backend);
    vi.useFakeTimers();
    await act(async () => { fireEvent.click(subscribeButton()); });

    expect(backend.openHosted).toHaveBeenCalledExactlyOnceWith(CHECKOUT_URL);
    expect(screen.queryByText('account.billing.wait.title')).toBeNull();
    const reads = backend.getMe.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS * 3); });
    expect(backend.getMe).toHaveBeenCalledTimes(reads);
  });

  it('a paid return that still reads unsubscribed waits for the plan to activate', async () => {
    // Fake timers from the start: the wait begins with the first read, before the test can swap clocks.
    vi.useFakeTimers();
    const backend = makeBackend(BILLING_ME_NONE, 'web');
    render(<ToastProvider><Harness backend={backend} checkoutReturn="success" /></ToastProvider>);
    for (let i = 0; i < 4; i += 1) await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(screen.getByText('account.billing.activating')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'account.billing.subscribe' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'account.billing.wait.reopen' })).toBeNull();
    expect(screen.queryByText('account.billing.wait.body')).toBeNull();

    backend.getMe.mockResolvedValue(ok(BILLING_ME_ACTIVE));
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS * 2); });
    expect(screen.queryByText('account.billing.activating')).toBeNull();
    expect(screen.getByText('account.billing.status.active')).toBeInTheDocument();
  });

  it('a paid return waits even when the api still answers an ended subscription', async () => {
    vi.useFakeTimers();
    const backend = makeBackend(BILLING_ME_CANCELED, 'web');
    render(<ToastProvider><Harness backend={backend} checkoutReturn="success" /></ToastProvider>);
    for (let i = 0; i < 4; i += 1) await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(screen.getByText('account.billing.activating')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'account.billing.subscribe' })).toBeNull();

    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS); });
    expect(screen.getByText('account.billing.activating')).toBeInTheDocument();

    backend.getMe.mockResolvedValue(ok(BILLING_ME_ACTIVE));
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS); });
    expect(screen.queryByText('account.billing.activating')).toBeNull();
    expect(screen.getByText('account.billing.status.active')).toBeInTheDocument();
  });

  it('a paid return of a complimentary account waits for the subscription', async () => {
    vi.useFakeTimers();
    const backend = makeBackend(BILLING_ME_COMPLIMENTARY, 'web');
    render(<ToastProvider><Harness backend={backend} checkoutReturn="success" /></ToastProvider>);
    for (let i = 0; i < 4; i += 1) await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(screen.getByText('account.billing.activating')).toBeInTheDocument();

    backend.getMe.mockResolvedValue(ok(BILLING_ME_COMPLIMENTARY_SUBSCRIBED));
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS); });
    expect(screen.queryByText('account.billing.activating')).toBeNull();
    expect(screen.getByText('account.billing.status.trialing')).toBeInTheDocument();
  });

  it('a paid return that already reads a running subscription does not wait', async () => {
    await renderSection(makeBackend(BILLING_ME_ACTIVE, 'web'), { checkoutReturn: 'success' });
    expect(screen.queryByText('account.billing.activating')).toBeNull();
    expect(screen.getByText('account.billing.status.active')).toBeInTheDocument();
  });

  it('a canceled return says nothing was charged', async () => {
    await renderSection(makeBackend(BILLING_ME_NONE, 'web'), { checkoutReturn: 'canceled' });
    expect(screen.getByText('account.billing.checkoutCanceled')).toBeInTheDocument();
    expect(screen.queryByText('account.billing.activating')).toBeNull();
  });
});
