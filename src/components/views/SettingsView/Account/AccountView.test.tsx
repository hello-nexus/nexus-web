import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountView } from './AccountView';
import { useAppBillingLoader } from '../../../../lib/appBilling';
import { ToastProvider } from '../../../common/Toast/Toast';
import type { UseCloudAccountsResult } from '../../../../hooks/useCloudAccounts';
import type { UseSyncStatusResult } from '../../../../hooks/useSyncStatus';
import type { CloudAccountSummary } from '../../../../api/cloud';
import { BILLING_CONFIG, BILLING_CONFIG_DISABLED, BILLING_ME_ACTIVE, BILLING_ME_CANCELING } from '../../../../api/billingMock';

vi.mock('../../../../lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const localLogin = vi.fn();
vi.mock('../../../../api/localServiceBackend', () => ({
  localServiceBackend: {
    login: (...args: [string, string]) => localLogin(...args),
    register: vi.fn(),
    logout: vi.fn(),
    getAccount: vi.fn(),
    recoveryStart: vi.fn(),
    recoveryStatus: vi.fn(),
    changePassword: vi.fn(),
    changeUsername: vi.fn(),
    setPrivate: vi.fn(),
    deleteAccount: vi.fn(),
    uploadAvatar: vi.fn(),
  },
}));

const billing = vi.hoisted(() => ({
  getMe: vi.fn(async (): Promise<unknown> => ({ ok: false, status: 0, code: null })),
  getConfig: vi.fn(async (): Promise<unknown> => null),
  listInvoices: vi.fn(async (): Promise<unknown> => []),
  cancel: vi.fn(async (): Promise<unknown> => ({ ok: false, status: 0, code: null })),
}));
vi.mock('../../../../api/localBillingBackend', () => ({
  localBillingBackend: {
    surface: 'app',
    getMe: () => billing.getMe(),
    getConfig: () => billing.getConfig(),
    listInvoices: () => billing.listInvoices(),
    cancel: () => billing.cancel(),
  },
}));

const build = vi.hoisted(() => ({ devTools: true, internalAlpha: false }));
vi.mock('../../../../lib/devTools', () => ({ get DEV_TOOLS() { return build.devTools; } }));
vi.mock('../../../../lib/internalAlpha', () => ({ get INTERNAL_ALPHA() { return build.internalAlpha; } }));
vi.mock('../../../../lib/wingmanBuild', () => ({ get WINGMAN_BUILD() { return build.devTools || build.internalAlpha; } }));

const ACCOUNT: CloudAccountSummary = {
  accountId: 'acct-1',
  email: 'alpha@example.com',
  username: 'alpha',
  avatar: null,
  isPrivate: false,
  emailVerified: true,
};

function makeAccounts(activeAccountId: string | null): UseCloudAccountsResult {
  return {
    activeAccountId,
    activeAccount: activeAccountId ? ACCOUNT : null,
    loaded: true,
    refresh: vi.fn(),
  };
}

const SYNC: UseSyncStatusResult = {
  state: 'idle',
  lastSyncAt: null,
  conflicts: [],
  profiles: [],
  libraryDecisionAccountId: null,
  syncNow: vi.fn(),
  resolve: vi.fn(),
  refresh: vi.fn(),
};

/** Stands in for the dashboard, which points the app's billing state at the signed-in account. */
function BillingLoader({ accountId }: { accountId: string | null }) {
  useAppBillingLoader(accountId, true);
  return null;
}

function renderView(tab: string | null, activeAccountId: string | null = null) {
  return render(
    <ToastProvider>
      <BillingLoader accountId={activeAccountId} />
      <AccountView
        serviceOnline
        accounts={makeAccounts(activeAccountId)}
        sync={SYNC}
        tab={tab}
        onTabChange={vi.fn()}
      />
    </ToastProvider>,
  );
}

describe('AccountView route-driven signed-out subtab', () => {
  it('renders sign-in for a null tab', () => {
    renderView(null);
    expect(screen.getByRole('button', { name: 'account.signIn.submit' })).toBeInTheDocument();
  });

  it('renders sign-in for an unrecognized tab value', () => {
    renderView('bogus');
    expect(screen.getByRole('button', { name: 'account.signIn.submit' })).toBeInTheDocument();
  });

  it('renders the register flow for tab=register', () => {
    renderView('register');
    expect(screen.getByRole('button', { name: 'account.create.submit' })).toBeInTheDocument();
  });

  it('renders the forgot-password flow for tab=recover', () => {
    renderView('recover');
    expect(screen.getByRole('button', { name: 'account.recovery.submit' })).toBeInTheDocument();
  });
});

describe('AccountView signed-in state', () => {
  it('ignores the tab prop and renders the signed-in account page once an account is active', () => {
    renderView('register', 'acct-1');
    expect(screen.getByText('account.authentication.title')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'account.create.submit' })).toBeNull();
  });
});

describe('AccountView sign-in refreshes the accounts hook', () => {
  it('calls accounts.refresh() after a successful sign-in submit', async () => {
    localLogin.mockClear().mockResolvedValue({ status: 200, body: null });
    const accounts = makeAccounts(null);
    render(
      <ToastProvider>
        <AccountView serviceOnline accounts={accounts} sync={SYNC} tab={null} onTabChange={vi.fn()} />
      </ToastProvider>,
    );

    fireEvent.input(screen.getByLabelText('account.signIn.identifier'), { target: { value: 'alice' } });
    fireEvent.input(screen.getByLabelText('account.signIn.password'), { target: { value: 'hunter22' } });
    fireEvent.click(screen.getByRole('button', { name: 'account.signIn.submit' }));

    await waitFor(() => expect(accounts.refresh).toHaveBeenCalled());
  });
});

describe('AccountView tabs', () => {
  it('keeps the account sections on the first tab and purchases on the second', async () => {
    const { unmount } = renderView(null, 'acct-1');

    expect(await screen.findByText('account.authentication.title')).toBeInTheDocument();
    expect(screen.queryByText('account.purchases.title')).toBeNull();
    unmount();

    renderView('purchases', 'acct-1');

    expect(await screen.findByText('account.purchases.title')).toBeInTheDocument();
    expect(screen.queryByText('account.authentication.title')).toBeNull();
  });
});

describe('AccountView billing tab', () => {
  const enabled = (on: boolean) => ({ ok: true, data: { ...BILLING_ME_ACTIVE, enabled: on } });

  beforeEach(() => {
    build.devTools = true;
    build.internalAlpha = false;
    billing.getMe.mockReset().mockResolvedValue(enabled(true));
    billing.getConfig.mockReset().mockResolvedValue(BILLING_CONFIG);
    billing.listInvoices.mockReset().mockResolvedValue([]);
    billing.cancel.mockReset().mockResolvedValue({ ok: false, status: 0, code: null });
  });

  it('shows the Billing tab and its page once the account says billing is on', async () => {
    renderView('billing', 'acct-1');

    expect(await screen.findByRole('tab', { name: 'account.tab.billing' })).toBeInTheDocument();
    expect(await screen.findByText('account.billing.subscription.title')).toBeInTheDocument();
    expect(screen.queryByText('account.authentication.title')).toBeNull();
  });

  it('decides from the account alone: a config that says disabled does not hide an enabled account\'s tab', async () => {
    billing.getConfig.mockResolvedValue(BILLING_CONFIG_DISABLED);
    renderView('billing', 'acct-1');
    expect(await screen.findByRole('tab', { name: 'account.tab.billing' })).toBeInTheDocument();
  });

  it('never flashes billing while the account is being read: the billing route shows the Account tab', async () => {
    let answer: (value: unknown) => void = () => {};
    billing.getMe.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    renderView('billing', 'acct-1');

    expect(screen.getByText('account.authentication.title')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'account.tab.billing' })).toBeNull();
    expect(screen.queryByText(/account\.billing\./)).toBeNull();

    await act(async () => { answer(enabled(false)); });
    expect(screen.getByText('account.authentication.title')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'account.tab.billing' })).toBeNull();
  });

  it('an account billing is off for sees the page as it is without billing, and nothing else is requested', async () => {
    billing.getMe.mockResolvedValue({ ok: false, status: 404, code: null });
    const without = renderView('billing', 'acct-1');
    await act(async () => { await Promise.resolve(); });
    const baseline = without.container.innerHTML;
    without.unmount();

    billing.getMe.mockClear().mockResolvedValue(enabled(false));
    const off = renderView('billing', 'acct-1');
    await act(async () => { await Promise.resolve(); });

    expect(off.container.innerHTML).toBe(baseline);
    expect(screen.queryByRole('tab', { name: 'account.tab.billing' })).toBeNull();
    expect(screen.queryByText(/account\.billing\./)).toBeNull();
    expect(billing.getMe).toHaveBeenCalledTimes(1);
    expect(billing.getConfig).not.toHaveBeenCalled();
    expect(billing.listInvoices).not.toHaveBeenCalled();
  });

  it('keeps a change made on the Billing tab after a visit to another tab, without reading the account again', async () => {
    billing.cancel.mockResolvedValue({ ok: true, data: BILLING_ME_CANCELING });
    const ui = (tab: string) => (
      <ToastProvider>
        <BillingLoader accountId="acct-1" />
        <AccountView serviceOnline accounts={makeAccounts('acct-1')} sync={SYNC} tab={tab} onTabChange={vi.fn()} />
      </ToastProvider>
    );
    const view = render(ui('billing'));
    fireEvent.click(await screen.findByRole('button', { name: 'account.billing.cancel.button' }));
    await act(async () => { fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'account.billing.cancel.button' })); });
    expect(screen.getByRole('button', { name: 'account.billing.resume.button' })).toBeInTheDocument();

    view.rerender(ui('account'));
    expect(await screen.findByText('account.authentication.title')).toBeInTheDocument();
    view.rerender(ui('billing'));

    expect(await screen.findByRole('button', { name: 'account.billing.resume.button' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'account.billing.cancel.button' })).toBeNull();
    expect(billing.getMe).toHaveBeenCalledTimes(1);
  });

  it('opening the page reads again, so billing switched on for the account since the app started shows its tab', async () => {
    billing.getMe.mockResolvedValue(enabled(false));
    const ui = (page: boolean) => (
      <ToastProvider>
        <BillingLoader accountId="acct-1" />
        {page && <AccountView serviceOnline accounts={makeAccounts('acct-1')} sync={SYNC} tab="billing" onTabChange={vi.fn()} />}
      </ToastProvider>
    );
    const view = render(ui(false));
    await act(async () => { await Promise.resolve(); });
    billing.getMe.mockResolvedValue(enabled(true));

    view.rerender(ui(true));
    expect(await screen.findByRole('tab', { name: 'account.tab.billing' })).toBeInTheDocument();
    expect(billing.getMe).toHaveBeenCalledTimes(2);
  });

  it('never reads billing while signed out', async () => {
    renderView('billing');
    expect(screen.getByRole('button', { name: 'account.signIn.submit' })).toBeInTheDocument();
    await act(async () => { await Promise.resolve(); });
    expect(billing.getMe).not.toHaveBeenCalled();
    expect(billing.getConfig).not.toHaveBeenCalled();
  });

  it('a build with neither dev tools nor the internal-alpha flag has no billing and asks nothing', async () => {
    build.devTools = false;
    renderView('billing', 'acct-1');
    await act(async () => { await Promise.resolve(); });

    expect(screen.getByText('account.authentication.title')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'account.tab.billing' })).toBeNull();
    expect(billing.getMe).not.toHaveBeenCalled();
    expect(billing.getConfig).not.toHaveBeenCalled();
  });

  it('an internal alpha build (dev tools off) has billing for an enabled account', async () => {
    build.devTools = false;
    build.internalAlpha = true;
    renderView('billing', 'acct-1');
    expect(await screen.findByRole('tab', { name: 'account.tab.billing' })).toBeInTheDocument();
  });
});

describe('AccountView recovery-fresh session', () => {
  // The modal title repeats the row button's label, so one match means closed
  // and two means open. `recoveryFresh` reaching the modal is asserted by the
  // absence of the current-password field once it IS open, which also proves
  // the recoveryStatus read still works.
  const openModal = () => fireEvent.click(screen.getByRole('button', { name: 'account.password.change' }));

  it('never opens the change-password modal, however many times the page is opened', async () => {
    const { localServiceBackend } = await import('../../../../api/localServiceBackend');
    vi.mocked(localServiceBackend.recoveryStatus).mockResolvedValue({ status: 'idle', recoveryFresh: true });

    const first = renderView(null, 'acct-1');
    await act(async () => { await Promise.resolve(); });
    expect(screen.getAllByText('account.password.change')).toHaveLength(1);
    first.unmount();

    // The reopen-on-every-load regression: a second visit inside the same
    // 30-minute service window must still land closed, with the window live.
    renderView(null, 'acct-1');
    await act(async () => { await Promise.resolve(); });
    expect(screen.getAllByText('account.password.change')).toHaveLength(1);

    openModal();
    expect(screen.getAllByText('account.password.change')).toHaveLength(2);
    expect(screen.queryByLabelText('account.password.current')).toBeNull();
  });

  it('shows the email-confirmation hint when the window is not fresh', async () => {
    const { localServiceBackend } = await import('../../../../api/localServiceBackend');
    vi.mocked(localServiceBackend.recoveryStatus).mockResolvedValue({ status: 'idle', recoveryFresh: false });

    renderView(null, 'acct-1');
    await act(async () => { await Promise.resolve(); });
    expect(screen.getAllByText('account.password.change')).toHaveLength(1);

    openModal();
    expect(screen.getByText('account.password.confirmHint')).toBeInTheDocument();
  });
});
