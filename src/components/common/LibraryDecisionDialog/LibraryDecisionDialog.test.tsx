import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LibraryDecisionDialog } from './LibraryDecisionDialog';
import { resolveLibraryDecision } from '../../../api/cloud';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    language: 'en',
    t: (key: string, params?: Record<string, string>) => (params ? `${key} ${Object.values(params).join(',')}` : key),
  }),
}));
vi.mock('../../../api/cloud', () => ({ resolveLibraryDecision: vi.fn() }));

const onClose = vi.fn();
const onResolved = vi.fn();

function renderDialog() {
  return render(<LibraryDecisionDialog open accountId="acct-1" accountLabel="alpha" onClose={onClose} onResolved={onResolved} />);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(resolveLibraryDecision).mockResolvedValue({ ok: true });
});

describe('LibraryDecisionDialog', () => {
  it('names the signed-in account in the question', () => {
    renderDialog();
    expect(screen.getByText('profile.library.decision.message alpha')).toBeTruthy();
  });

  it('keeps the profiles when Keep is pressed', async () => {
    renderDialog();
    fireEvent.click(screen.getByText('profile.library.decision.keep'));
    await waitFor(() => expect(onResolved).toHaveBeenCalled());
    expect(resolveLibraryDecision).toHaveBeenCalledWith(true, 'acct-1');
  });

  it('replaces them when the other answer is pressed', async () => {
    renderDialog();
    fireEvent.click(screen.getByText('profile.library.decision.replace'));
    await waitFor(() => expect(onResolved).toHaveBeenCalled());
    expect(resolveLibraryDecision).toHaveBeenCalledWith(false, 'acct-1');
  });

  it('leaves the question open and says so when the service could not answer', async () => {
    vi.mocked(resolveLibraryDecision).mockResolvedValue({ ok: false });
    renderDialog();
    fireEvent.click(screen.getByText('profile.library.decision.keep'));
    await waitFor(() => expect(screen.getByText('profile.library.decision.error')).toBeTruthy());
    expect(onResolved).not.toHaveBeenCalled();
  });

  it.each([
    ['state_changed', 'profile.library.decision.error.stateChanged'],
    ['library_replaced', 'profile.library.decision.error.replaced'],
    ['account_mismatch', 'profile.library.decision.error.mismatch'],
    ['not_found', 'profile.library.decision.error.answered'],
    ['library_decision_pending', 'profile.library.decision.error.pending'],
    ['library_restore_pending', 'profile.library.restorePending'],
  ])('names what happened when the service answers %s', async (msg, key) => {
    vi.mocked(resolveLibraryDecision).mockResolvedValue({ ok: false, msg });
    renderDialog();
    fireEvent.click(screen.getByText('profile.library.decision.replace'));
    await waitFor(() => expect(screen.getByText(key)).toBeTruthy());
    expect(onResolved).not.toHaveBeenCalled();
  });

  it('does not open until the account name is known', () => {
    render(<LibraryDecisionDialog open accountId="acct-1" accountLabel="" onClose={onClose} onResolved={onResolved} />);
    expect(screen.queryByText('profile.library.decision.title')).toBeNull();
  });

  it('Enter answers nothing: neither keep nor replace is one keypress away', () => {
    renderDialog();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Enter' });
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(resolveLibraryDecision).not.toHaveBeenCalled();
  });

  it('Decide later closes without answering', () => {
    renderDialog();
    fireEvent.click(screen.getByText('profile.library.decision.later'));
    expect(onClose).toHaveBeenCalled();
    expect(resolveLibraryDecision).not.toHaveBeenCalled();
  });
});
