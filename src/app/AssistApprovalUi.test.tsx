// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../lib/i18n';
import enTranslations from '../locales/en.json';
import type { AssistStatus } from '../sandbox/supportAssistClient';

let mockStatus: AssistStatus | null = null;
const refreshStatus = vi.fn();
const decideApproval = vi.fn<(approvalId: string, allowed: boolean) => Promise<{ ok: boolean; error?: string }>>();
const endSession = vi.fn<() => Promise<{ ok: boolean; error?: string }>>();

vi.mock('./assistHostStatus', () => ({
  useAssistHostStatus: () => mockStatus,
  refreshAssistHostStatus: () => refreshStatus(),
}));

vi.mock('../sandbox/supportAssistClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../sandbox/supportAssistClient')>();
  return {
    ...actual,
    decideSupportAssistApproval: (approvalId: string, allowed: boolean) => decideApproval(approvalId, allowed),
    endSupportAssistSession: () => endSession(),
  };
});

import { IncomingAssistModal } from './IncomingPairModal';
import { AssistSessionChip } from './AssistSessionChip';

function makeStatus(overrides: Partial<AssistStatus> = {}): AssistStatus {
  return {
    state: 'off',
    brandName: 'iBUYPOWER',
    repDisplayName: 'Alex Rivera',
    repId: 'rep-42',
    offerRemainingSeconds: 0,
    elapsedSeconds: 0,
    remainingSessionSeconds: 3600,
    mode: 'change',
    canExtend: false,
    extended: false,
    pendingApproval: null,
    ...overrides,
  };
}

function renderWithI18n(node: React.ReactElement) {
  return render(
    <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
      {node}
    </I18nProvider>,
  );
}

describe('IncomingAssistModal', () => {
  beforeEach(() => {
    mockStatus = null;
    refreshStatus.mockReset();
    decideApproval.mockReset();
    endSession.mockReset();
  });

  it('renders nothing when no approval is pending', () => {
    mockStatus = makeStatus({ state: 'offer_open', pendingApproval: null });
    renderWithI18n(<IncomingAssistModal />);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('shows brand, rep, rep ID, Allow and Deny, protects itself with data-assist-no-rep, and ignores Escape and backdrop clicks', () => {
    mockStatus = makeStatus({
      state: 'awaiting_identity_approval',
      pendingApproval: {
        kind: 'identity',
        approvalId: 'appr-1',
        brandName: 'iBUYPOWER',
        repDisplayName: 'Alex Rivera',
        repId: 'rep-42',
        extensionMinutes: 0,
      },
    });

    renderWithI18n(<IncomingAssistModal />);

    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveAttribute('data-assist-no-rep', '');
    expect(screen.getByText('Alex Rivera from iBUYPOWER wants to connect')).toBeInTheDocument();
    expect(screen.getByText('Can view and change Nexus only. ID rep-42')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Allow' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Deny' })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.pointerDown(dialog);
    fireEvent.click(dialog);
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(decideApproval).not.toHaveBeenCalled();
  });

  it('submits Allow once while disabling duplicate clicks and refreshes status', async () => {
    let resolveDecision!: (val: { ok: boolean }) => void;
    decideApproval.mockImplementationOnce(
      () => new Promise((resolve) => {
        resolveDecision = resolve;
      }),
    );

    mockStatus = makeStatus({
      state: 'awaiting_identity_approval',
      pendingApproval: {
        kind: 'identity',
        approvalId: 'appr-allow',
        brandName: 'iBUYPOWER',
        repDisplayName: 'Alex Rivera',
        repId: 'rep-42',
        extensionMinutes: 0,
      },
    });

    renderWithI18n(<IncomingAssistModal />);

    const allowBtn = screen.getByRole('button', { name: 'Allow' });
    const denyBtn = screen.getByRole('button', { name: 'Deny' });
    fireEvent.click(allowBtn);
    expect(allowBtn).toBeDisabled();
    expect(denyBtn).toBeDisabled();
    fireEvent.click(allowBtn);
    expect(decideApproval).toHaveBeenCalledTimes(1);
    expect(decideApproval).toHaveBeenCalledWith('appr-allow', true);

    resolveDecision({ ok: true });
    await waitFor(() => {
      expect(refreshStatus).toHaveBeenCalledTimes(1);
    });
  });

  it('submits Deny and renders extension headline for extension approvals', async () => {
    decideApproval.mockResolvedValueOnce({ ok: true });
    mockStatus = makeStatus({
      state: 'active_connected',
      pendingApproval: {
        kind: 'extension',
        approvalId: 'appr-ext',
        brandName: 'iBUYPOWER',
        repDisplayName: 'Alex Rivera',
        repId: 'rep-42',
        extensionMinutes: 30,
      },
    });

    renderWithI18n(<IncomingAssistModal />);

    expect(screen.getByText('Alex Rivera from iBUYPOWER wants 30 more minutes')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Deny' }));

    await waitFor(() => {
      expect(decideApproval).toHaveBeenCalledWith('appr-ext', false);
      expect(refreshStatus).toHaveBeenCalledTimes(1);
    });
  });

  it('shows an error when a decision fails and clears that error when a new approval arrives', async () => {
    decideApproval.mockResolvedValueOnce({ ok: false, error: 'expired' });
    mockStatus = makeStatus({
      state: 'awaiting_identity_approval',
      pendingApproval: {
        kind: 'identity',
        approvalId: 'appr-old',
        brandName: 'iBUYPOWER',
        repDisplayName: 'Alex Rivera',
        repId: 'rep-42',
        extensionMinutes: 0,
      },
    });

    const { rerender } = renderWithI18n(<IncomingAssistModal />);
    fireEvent.click(screen.getByRole('button', { name: 'Allow' }));

    await waitFor(() => {
      expect(screen.getByText("Couldn't send your answer. Try again.")).toBeInTheDocument();
    });

    // Timeout clears the old prompt.
    mockStatus = makeStatus({ state: 'ended', pendingApproval: null });
    rerender(
      <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
        <IncomingAssistModal />
      </I18nProvider>,
    );
    expect(screen.queryByRole('alertdialog')).toBeNull();

    // A later approval must not inherit the old error message.
    mockStatus = makeStatus({
      state: 'awaiting_identity_approval',
      pendingApproval: {
        kind: 'identity',
        approvalId: 'appr-new',
        brandName: 'iBUYPOWER',
        repDisplayName: 'Jordan Lee',
        repId: 'rep-99',
        extensionMinutes: 0,
      },
    });
    rerender(
      <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
        <IncomingAssistModal />
      </I18nProvider>,
    );

    expect(screen.getByText('Jordan Lee from iBUYPOWER wants to connect')).toBeInTheDocument();
    expect(screen.queryByText("Couldn't send your answer. Try again.")).toBeNull();
  });
});

describe('AssistSessionChip', () => {
  beforeEach(() => {
    mockStatus = null;
    refreshStatus.mockReset();
    endSession.mockReset();
  });

  it('stays hidden unless the session state is active_connected', () => {
    for (const state of ['off', 'offer_open', 'awaiting_identity_approval', 'frozen_for_resumption', 'ended'] as const) {
      mockStatus = makeStatus({ state });
      const { container, unmount } = renderWithI18n(<AssistSessionChip />);
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
  });

  it('shows who is connected inside a data-assist-no-rep container and ends the session from its menu', async () => {
    endSession.mockResolvedValueOnce({ ok: true });
    mockStatus = makeStatus({
      state: 'active_connected',
      brandName: 'iBUYPOWER',
      repDisplayName: 'Alex Rivera',
    });

    const { container } = renderWithI18n(<AssistSessionChip />);

    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper).toHaveAttribute('data-assist-no-rep', '');

    const chipButton = screen.getByRole('button', { name: 'Remote Assist' });
    expect(chipButton).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(chipButton);
    expect(chipButton).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('iBUYPOWER support connected: Alex Rivera')).toBeInTheDocument();
    expect(screen.getByText('Can view and change Nexus only')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('menuitem', { name: 'End session' }));

    await waitFor(() => {
      expect(endSession).toHaveBeenCalledTimes(1);
      expect(refreshStatus).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('falls back gracefully when brand or rep name is missing', () => {
    mockStatus = makeStatus({
      state: 'active_connected',
      brandName: null,
      repDisplayName: null,
    });

    renderWithI18n(<AssistSessionChip />);
    fireEvent.click(screen.getByRole('button', { name: 'Remote Assist' }));
    expect(screen.getByText('Support support connected: A support agent')).toBeInTheDocument();
  });
});
