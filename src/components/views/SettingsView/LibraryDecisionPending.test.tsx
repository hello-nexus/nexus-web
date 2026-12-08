import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LibraryDecisionPending } from './LibraryDecisionPending';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));

const refresh = vi.fn();
const onRetry = vi.fn();
const accountsResult = vi.fn();
vi.mock('../../../hooks/useCloudAccounts', () => ({ useCloudAccounts: () => accountsResult() }));
vi.mock('../../common/LibraryDecisionDialog/LibraryDecisionDialog', () => ({
  LibraryDecisionDialog: ({ open, accountLabel }: { open: boolean; accountLabel: string }) => (open ? <div>dialog for {accountLabel}</div> : null),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

describe('LibraryDecisionPending', () => {
  it('opens the question for the account it is about', () => {
    accountsResult.mockReturnValue({ activeAccountId: 'acct-a', activeAccount: { accountId: 'acct-a', email: 'a@x', username: 'alpha' }, loaded: true, refresh });
    render(<LibraryDecisionPending accountId="acct-a" onResolved={() => {}} onRetry={onRetry} />);
    fireEvent.click(screen.getByText('profile.library.decision.pending.action'));
    expect(screen.getByText('dialog for alpha')).toBeTruthy();
  });

  it('offers a retry instead of a dead Choose button when the account did not load', () => {
    accountsResult.mockReturnValue({ activeAccountId: null, activeAccount: null, loaded: true, refresh });
    render(<LibraryDecisionPending accountId="acct-a" onResolved={() => {}} onRetry={onRetry} />);
    expect(screen.queryByText('profile.library.decision.pending.action')).toBeNull();
    fireEvent.click(screen.getByText('profile.library.decision.pending.retry'));
    expect(refresh).toHaveBeenCalled();
    expect(onRetry).toHaveBeenCalled();
  });

  it('shows neither Choose nor Retry before the first accounts load has finished', () => {
    accountsResult.mockReturnValue({ activeAccountId: null, activeAccount: null, loaded: false, refresh });
    render(<LibraryDecisionPending accountId="acct-a" onResolved={() => {}} onRetry={onRetry} />);
    expect(screen.queryByText('profile.library.decision.pending.action')).toBeNull();
    expect(screen.queryByText('profile.library.decision.pending.retry')).toBeNull();
  });

  it('does the same when the loaded account is not the one the question is for', () => {
    accountsResult.mockReturnValue({ activeAccountId: 'acct-z', activeAccount: { accountId: 'acct-z', email: 'z@x', username: 'zed' }, loaded: true, refresh });
    render(<LibraryDecisionPending accountId="acct-a" onResolved={() => {}} onRetry={onRetry} />);
    expect(screen.queryByText('profile.library.decision.pending.action')).toBeNull();
    expect(screen.getByText('profile.library.decision.pending.retry')).toBeTruthy();
  });
});
