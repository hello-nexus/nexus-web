import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BillingBackend, BillingConfig, BillingMe, BillingResult, BillingSurface } from '../../../../api/billingBackend';
import {
  BILLING_CONFIG, BILLING_CONFIG_TRIAL, BILLING_INVOICES, BILLING_ME_ACTIVE, BILLING_ME_CANCELED, BILLING_ME_CANCELING,
  BILLING_ME_COMPLIMENTARY, BILLING_ME_COMPLIMENTARY_SUBSCRIBED, BILLING_ME_EXHAUSTED, BILLING_ME_NONE, BILLING_ME_PAST_DUE,
  BILLING_ME_TRIALING, BILLING_ME_WITHDRAWABLE,
} from '../../../../api/billingMock';
import { ToastProvider } from '../../../common/Toast/Toast';
import { AccountBillingSection, useBillingAccess, useBillingEnabled, type BillingCheckoutReturn } from './AccountBillingSection';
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
    cancel: vi.fn(async (): Promise<BillingResult<BillingMe>> => ok(BILLING_ME_CANCELING)),
    resume: vi.fn(async (): Promise<BillingResult<BillingMe>> => ok(BILLING_ME_ACTIVE)),
    withdraw: vi.fn(async (): Promise<BillingResult<BillingMe>> => ok(BILLING_ME_NONE)),
    paymentMethod: vi.fn(async () => ok({ url: PORTAL_URL })),
    listInvoices: vi.fn(async () => BILLING_INVOICES),
    openHosted: vi.fn(),
    openDocument: vi.fn(),
  } satisfies BillingBackend;
}

interface RenderOptions {
  config?: BillingConfig;
  checkoutReturn?: BillingCheckoutReturn | null;
  onConfigStale?: () => void;
}

const READ_AT = Date.parse('2026-12-10T12:00:00Z');

/** Mounts the section the way its callers do: with the account state that said billing is on. */
async function renderSection(backend: ReturnType<typeof makeBackend>, options: RenderOptions = {}) {
  const read = await backend.getMe();
  if (!read.ok) throw new Error('the fixture backend always answers');
  backend.getMe.mockClear();
  const view = render(
    <ToastProvider>
      <AccountBillingSection
        backend={backend}
        config={options.config ?? BILLING_CONFIG}
        me={read.data}
        readAt={READ_AT}
        checkoutReturn={options.checkoutReturn}
        onConfigStale={options.onConfigStale}
      />
    </ToastProvider>,
  );
  await act(async () => {});
  return view;
}

const subscribeButton = () => screen.getByRole('button', { name: 'account.billing.subscribe' });
const consentBox = () => screen.getByRole('checkbox');

afterEach(() => { vi.useRealTimers(); });

describe('AccountBillingSection states', () => {
  it('no access: shows the plan card with price, renewal, what is included, how to cancel and a locked Subscribe', async () => {
    await renderSection(makeBackend(BILLING_ME_NONE));

    expect(screen.getByText('Nexus Pro')).toBeInTheDocument();
    expect(screen.getByText('account.billing.price.month {"price":"$9.99"}')).toBeInTheDocument();
    expect(screen.getByText('account.billing.renews.month')).toBeInTheDocument();
    expect(screen.getByText('account.billing.feature.wingmanCloud')).toBeInTheDocument();
    expect(screen.getByText('account.billing.howToCancel')).toBeInTheDocument();
    expect(screen.queryByText(/account\.billing\.firstCharge/)).toBeNull();
    expect(screen.queryByText('account.billing.subscription.title')).toBeNull();
    expect(screen.queryByRole('meter')).toBeNull();
    expect(screen.queryByRole('img', { name: 'PRO' })).toBeNull();
    expect(consentBox()).not.toBeChecked();
    expect(subscribeButton()).toBeDisabled();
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
    expect(subscribeButton()).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'account.billing.cancel.button' })).toBeNull();
  });

  it('subscribed: shows plan, status, next charge, card, usage, invoices and the cancel and card actions', async () => {
    await renderSection(makeBackend(BILLING_ME_ACTIVE));

    expect(screen.getByText('Nexus Pro')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'PRO' })).toBeInTheDocument();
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
    expect(screen.queryByRole('img', { name: 'PRO' })).toBeNull();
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

  it('starts from the state it was given: no account read on mount, only the invoices', async () => {
    const backend = makeBackend(BILLING_ME_ACTIVE);
    await renderSection(backend);
    expect(backend.getMe).not.toHaveBeenCalled();
    expect(backend.getConfig).not.toHaveBeenCalled();
    expect(backend.listInvoices).toHaveBeenCalledTimes(1);
  });

  it('counts a trial\'s first charge date from when the account was read', async () => {
    await renderSection(makeBackend(BILLING_ME_NONE), { config: BILLING_CONFIG_TRIAL });
    expect(screen.getByText(/^account\.billing\.firstCharge\.trial \{"days":"7","date":"Dec 17, 2026"/)).toBeInTheDocument();
  });
});

describe('useBillingAccess', () => {
  it('is off for a signed-out visitor without asking anything', async () => {
    const backend = makeBackend(BILLING_ME_ACTIVE);
    const { result } = renderHook(() => useBillingAccess(backend, null));
    await act(async () => {});
    expect(result.current.access).toEqual({ status: 'off' });
    expect(backend.getMe).not.toHaveBeenCalled();
    expect(backend.getConfig).not.toHaveBeenCalled();
  });

  it('is unknown until the account answers, then on with its state and the config', async () => {
    const backend = makeBackend(BILLING_ME_ACTIVE);
    const { result } = renderHook(() => useBillingAccess(backend, 'acct-1'));
    expect(result.current.access).toEqual({ status: 'loading' });
    await waitFor(() => expect(result.current.access.status).toBe('on'));
    expect(result.current.access).toMatchObject({ status: 'on', me: BILLING_ME_ACTIVE, config: BILLING_CONFIG });
  });

  it('is off when the account says billing is not enabled, and never reads the config', async () => {
    const backend = makeBackend({ ...BILLING_ME_NONE, enabled: false });
    const { result } = renderHook(() => useBillingAccess(backend, 'acct-1'));
    await waitFor(() => expect(result.current.access.status).toBe('off'));
    expect(backend.getConfig).not.toHaveBeenCalled();
    expect(backend.listInvoices).not.toHaveBeenCalled();
  });

  it('is off when the account cannot be read, whatever the config would say', async () => {
    const backend = makeBackend(BILLING_ME_ACTIVE);
    backend.getMe.mockResolvedValue(fail(0, null));
    const { result } = renderHook(() => useBillingAccess(backend, 'acct-1'));
    await waitFor(() => expect(result.current.access.status).toBe('off'));
    expect(backend.getConfig).not.toHaveBeenCalled();
  });

  it('stays on, with nothing on offer, when the account is enabled but the config cannot be read or says disabled', async () => {
    const backend = makeBackend(BILLING_ME_ACTIVE);
    backend.getConfig.mockResolvedValue(null as never);
    const { result } = renderHook(() => useBillingAccess(backend, 'acct-1'));
    await waitFor(() => expect(result.current.access.status).toBe('on'));
    expect(result.current.access).toMatchObject({ config: { plans: [] } });

    const anonymous = makeBackend(BILLING_ME_ACTIVE);
    anonymous.getConfig.mockResolvedValue({ enabled: false, termsVersion: '', plans: [] });
    const second = renderHook(() => useBillingAccess(anonymous, 'acct-1'));
    await waitFor(() => expect(second.result.current.access.status).toBe('on'));
  });

  it('reads again for another account and is unknown in between', async () => {
    const backend = makeBackend(BILLING_ME_ACTIVE);
    const { result, rerender } = renderHook(({ id }: { id: string }) => useBillingAccess(backend, id), { initialProps: { id: 'acct-1' } });
    await waitFor(() => expect(result.current.access.status).toBe('on'));
    backend.getMe.mockResolvedValue(ok({ ...BILLING_ME_NONE, enabled: false }));
    rerender({ id: 'acct-2' });
    expect(result.current.access).toEqual({ status: 'loading' });
    await waitFor(() => expect(result.current.access.status).toBe('off'));
  });
});

describe('useBillingEnabled', () => {
  it('is true only once the account says billing is on, from one read and no config', async () => {
    const backend = makeBackend(BILLING_ME_ACTIVE);
    const { result } = renderHook(() => useBillingEnabled(backend, 'acct-1'));
    expect(result.current).toBe(false);
    await waitFor(() => expect(result.current).toBe(true));
    expect(backend.getMe).toHaveBeenCalledTimes(1);
    expect(backend.getConfig).not.toHaveBeenCalled();
  });

  it('stays false when the account says it is off, cannot be read, or nobody is signed in', async () => {
    const off = makeBackend({ ...BILLING_ME_NONE, enabled: false });
    const first = renderHook(() => useBillingEnabled(off, 'acct-1'));
    await waitFor(() => expect(off.getMe).toHaveBeenCalled());
    await act(async () => {});
    expect(first.result.current).toBe(false);

    const failing = makeBackend(BILLING_ME_ACTIVE);
    failing.getMe.mockResolvedValue(fail(401, 'no_session'));
    const second = renderHook(() => useBillingEnabled(failing, 'acct-1'));
    await act(async () => {});
    expect(second.result.current).toBe(false);

    const signedOut = makeBackend(BILLING_ME_ACTIVE);
    const third = renderHook(() => useBillingEnabled(signedOut, null));
    await act(async () => {});
    expect(third.result.current).toBe(false);
    expect(signedOut.getMe).not.toHaveBeenCalled();
  });
});

describe('AccountBillingSection subscribe', () => {
  it('needs the consent tick, sends the config terms version, opens checkout and waits', async () => {
    const backend = makeBackend(BILLING_ME_NONE);
    await renderSection(backend);

    fireEvent.click(subscribeButton());
    expect(backend.checkout).not.toHaveBeenCalled();

    fireEvent.click(consentBox());
    await act(async () => { fireEvent.click(subscribeButton()); });

    expect(backend.checkout).toHaveBeenCalledExactlyOnceWith('pro', '2026-12-01');
    expect(backend.openHosted).toHaveBeenCalledExactlyOnceWith(CHECKOUT_URL);
    expect(screen.getByText('account.billing.waiting')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'account.billing.subscribe' })).toBeNull();
  });

  it('polls every interval while waiting and shows the subscription once access changes', async () => {
    const backend = makeBackend(BILLING_ME_NONE);
    await renderSection(backend);
    vi.useFakeTimers();
    fireEvent.click(consentBox());
    await act(async () => { fireEvent.click(subscribeButton()); });
    const readsBefore = backend.getMe.mock.calls.length;

    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS); });
    expect(backend.getMe).toHaveBeenCalledTimes(readsBefore + 1);
    expect(screen.getByText('account.billing.waiting')).toBeInTheDocument();

    backend.getMe.mockResolvedValue(ok(BILLING_ME_ACTIVE));
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS); });
    expect(screen.queryByText('account.billing.waiting')).toBeNull();
    expect(screen.getByText('account.billing.status.active')).toBeInTheDocument();

    const readsAfter = backend.getMe.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS * 5); });
    expect(backend.getMe).toHaveBeenCalledTimes(readsAfter);
  });

  it('stops polling when the user stops waiting', async () => {
    const backend = makeBackend(BILLING_ME_NONE);
    await renderSection(backend);
    vi.useFakeTimers();
    fireEvent.click(consentBox());
    await act(async () => { fireEvent.click(subscribeButton()); });

    fireEvent.click(screen.getByRole('button', { name: 'account.billing.stopWaiting' }));
    const reads = backend.getMe.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS * 5); });

    expect(backend.getMe).toHaveBeenCalledTimes(reads);
    expect(screen.queryByText('account.billing.waiting')).toBeNull();
    expect(subscribeButton()).toBeInTheDocument();
  });

  it('stops polling after the timeout and says no payment was seen', async () => {
    const backend = makeBackend(BILLING_ME_NONE);
    await renderSection(backend);
    vi.useFakeTimers();
    fireEvent.click(consentBox());
    await act(async () => { fireEvent.click(subscribeButton()); });

    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_TIMEOUT_MS); });
    expect(screen.getByText('account.billing.waitTimedOut')).toBeInTheDocument();
    expect(screen.queryByText('account.billing.waiting')).toBeNull();

    const reads = backend.getMe.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS * 5); });
    expect(backend.getMe).toHaveBeenCalledTimes(reads);
  });

  it('a complimentary account that subscribes stops waiting once the subscription exists', async () => {
    const backend = makeBackend(BILLING_ME_COMPLIMENTARY);
    await renderSection(backend);
    vi.useFakeTimers();
    fireEvent.click(consentBox());
    await act(async () => { fireEvent.click(subscribeButton()); });

    backend.getMe.mockResolvedValue(ok(BILLING_ME_COMPLIMENTARY_SUBSCRIBED));
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS); });
    expect(screen.queryByText('account.billing.waiting')).toBeNull();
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
    fireEvent.click(consentBox());
    await act(async () => { fireEvent.click(subscribeButton()); });

    expect(screen.getByRole('alert')).toHaveTextContent(key);
    expect(backend.openHosted).not.toHaveBeenCalled();
    expect(screen.queryByText('account.billing.waiting')).toBeNull();
  });

  it('outdated terms: clears the consent and asks the caller for the new config', async () => {
    const backend = makeBackend(BILLING_ME_NONE);
    backend.checkout.mockResolvedValueOnce(fail(400, 'terms_outdated'));
    const onConfigStale = vi.fn();
    await renderSection(backend, { onConfigStale });
    fireEvent.click(consentBox());
    await act(async () => { fireEvent.click(subscribeButton()); });

    expect(screen.getByRole('alert')).toHaveTextContent('account.billing.error.termsOutdated');
    expect(onConfigStale).toHaveBeenCalledTimes(1);
    expect(consentBox()).not.toBeChecked();
    expect(subscribeButton()).toBeDisabled();
  });

  it('refuses a checkout link that is not https', async () => {
    const backend = makeBackend(BILLING_ME_NONE);
    backend.checkout.mockResolvedValueOnce(ok({ url: 'javascript:alert(1)' }));
    await renderSection(backend);
    fireEvent.click(consentBox());
    await act(async () => { fireEvent.click(subscribeButton()); });

    expect(backend.openHosted).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('account.error.generic');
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
    fireEvent.click(consentBox());
    await act(async () => { fireEvent.click(subscribeButton()); });

    expect(backend.openHosted).toHaveBeenCalledExactlyOnceWith(CHECKOUT_URL);
    expect(screen.queryByText('account.billing.waiting')).toBeNull();
    const reads = backend.getMe.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS * 3); });
    expect(backend.getMe).toHaveBeenCalledTimes(reads);
  });

  it('a successful return that still reads unsubscribed waits for the plan to activate', async () => {
    // Fake timers from the start: the wait begins on mount, before the test can swap clocks.
    vi.useFakeTimers();
    const backend = makeBackend(BILLING_ME_NONE, 'web');
    render(<ToastProvider><AccountBillingSection backend={backend} config={BILLING_CONFIG} me={BILLING_ME_NONE} readAt={READ_AT} checkoutReturn="success" /></ToastProvider>);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(screen.getByText('account.billing.activating')).toBeInTheDocument();

    backend.getMe.mockResolvedValue(ok(BILLING_ME_ACTIVE));
    await act(async () => { await vi.advanceTimersByTimeAsync(BILLING_POLL_INTERVAL_MS * 2); });
    expect(screen.queryByText('account.billing.activating')).toBeNull();
    expect(screen.getByText('account.billing.status.active')).toBeInTheDocument();
  });

  it('a successful return that already reads subscribed does not wait', async () => {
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
