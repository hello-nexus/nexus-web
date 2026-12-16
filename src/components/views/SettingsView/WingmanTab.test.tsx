import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WingmanTab } from './WingmanTab';
import { fetchWingmanStatus, postWingmanConfig, type WingmanStatus } from '../../../api/wingman';
import { getDefaultSettings } from '../../../lib/settings';

const build = vi.hoisted(() => ({ devTools: true, internalAlpha: false }));
vi.mock('../../../lib/devTools', () => ({ get DEV_TOOLS() { return build.devTools; } }));
vi.mock('../../../lib/internalAlpha', () => ({ get INTERNAL_ALPHA() { return build.internalAlpha; } }));
vi.mock('../../../lib/wingmanBuild', () => ({ get WINGMAN_BUILD() { return build.devTools || build.internalAlpha; } }));

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('../../../api/wingman', () => ({
  fetchWingmanStatus: vi.fn(),
  postWingmanConfig: vi.fn(),
}));

const cloud = vi.hoisted(() => ({
  state: { selected: false, usage: null, unavailable: null } as import('../WingmanPage/wingmanCloud').WingmanCloudState,
}));
vi.mock('../../../hooks/useWingmanCloud', () => ({
  useWingmanCloud: () => ({ ...cloud.state, canOpenBilling: true, billingReadAt: 0, refresh: async () => {} }),
  useRefreshOnBillingChange: () => {},
}));

vi.mock('./AiIntegrationSection', () => ({
  AiIntegrationSection: ({ children, afterMaster }: { children?: ReactNode; afterMaster?: ReactNode }) => <div>mcp-section{afterMaster}{children}</div>,
}));

const STATUS: WingmanStatus = {
  available: true,
  busy: false,
  provider: 'anthropic',
  model: 'm1',
  effort: 'medium',
  providers: [
    { id: 'anthropic', label: 'Anthropic', available: true, models: [{ id: 'm1', label: 'Model 1' }] },
    { id: 'ollama', label: 'Local', available: true, models: [{ id: 'q', label: 'Q' }] },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  build.devTools = true;
  build.internalAlpha = false;
  cloud.state = { selected: false, usage: null, unavailable: null };
  vi.mocked(fetchWingmanStatus).mockResolvedValue(STATUS);
});

describe('WingmanTab', () => {
  it('in a dev build holds the Wingman picker and the AI integration section, and applies a change at once', async () => {
    vi.mocked(postWingmanConfig).mockResolvedValue({ ...STATUS, effort: 'low' });
    render(<WingmanTab settings={getDefaultSettings()} serviceOnline />);

    expect(screen.getByText('mcp-section', { exact: false })).toBeInTheDocument();
    expect(await screen.findByText('settings.ai.cloud.title')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('radio', { name: 'wingman.effort.low' }));

    await waitFor(() => expect(postWingmanConfig).toHaveBeenCalledWith({ effort: 'low' }));
  });

  it('shows the Local or Cloud switch under the master and writes the provider; the Cloud section only while Cloud is selected', async () => {
    vi.mocked(postWingmanConfig).mockResolvedValue({ ...STATUS, provider: 'ollama', model: 'q' });
    render(<WingmanTab settings={getDefaultSettings()} serviceOnline />);

    expect(await screen.findByText('settings.ai.cloud.title')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'wingman.mode.local' }));
    await waitFor(() => expect(postWingmanConfig).toHaveBeenCalledWith({ provider: 'ollama', model: 'q' }));
    await waitFor(() => expect(screen.queryByText('settings.ai.cloud.title')).not.toBeInTheDocument());
    expect(screen.getByRole('radio', { name: 'wingman.mode.local' })).toBeChecked();
  });

  it('shows the Wingman Cloud usage meter in the Cloud section', async () => {
    cloud.state = { selected: true, usage: { usedPercent: 42, resetsAt: '2027-01-10T12:00:00Z', exhausted: false }, unavailable: null };
    render(<WingmanTab settings={getDefaultSettings()} serviceOnline />);

    expect(await screen.findByRole('meter')).toHaveAttribute('aria-valuenow', '42');
  });

  it('explains why Wingman Cloud cannot run and links to Billing', async () => {
    cloud.state = { selected: true, usage: null, unavailable: { reason: 'signed_out', resetsAt: null } };
    const onOpenBilling = vi.fn();
    render(<WingmanTab settings={getDefaultSettings()} serviceOnline onOpenBilling={onOpenBilling} />);

    expect(await screen.findByText('wingman.cloud.unavailable.signedOut')).toBeInTheDocument();
    expect(screen.queryByRole('meter')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'account.signIn.submit' }));
    expect(onOpenBilling).toHaveBeenCalledTimes(1);
  });

  it('in an internal alpha build (dev tools off) holds the Wingman picker and the Cloud usage meter', async () => {
    build.devTools = false;
    build.internalAlpha = true;
    cloud.state = { selected: true, usage: { usedPercent: 42, resetsAt: null, exhausted: false }, unavailable: null };
    render(<WingmanTab settings={getDefaultSettings()} serviceOnline />);

    expect(await screen.findByText('settings.ai.cloud.title')).toBeInTheDocument();
    expect(await screen.findByRole('meter')).toHaveAttribute('aria-valuenow', '42');
    expect(fetchWingmanStatus).toHaveBeenCalled();
  });

  it('in a release build holds only the AI integration section and never asks for Wingman status', () => {
    build.devTools = false;
    render(<WingmanTab settings={getDefaultSettings()} serviceOnline />);

    expect(screen.getByText('mcp-section', { exact: false })).toBeInTheDocument();
    expect(screen.queryByText('settings.ai.cloud.title')).not.toBeInTheDocument();
    expect(screen.queryByText('wingman.picker.title')).not.toBeInTheDocument();
    expect(fetchWingmanStatus).not.toHaveBeenCalled();
  });
});
