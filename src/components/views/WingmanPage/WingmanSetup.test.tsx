import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WingmanSetup } from './WingmanSetup';
import type { WingmanStatus } from '../../../api/wingman';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const ready = vi.hoisted(() => ({ cb: null as null | ((r: boolean) => void) }));
vi.mock('../SettingsView/LocalAssistantControls', () => ({
  LocalAssistantControls: (p: { onReadyChange?: (r: boolean) => void; sectionTitle?: string }) => {
    ready.cb = p.onReadyChange ?? null;
    return <div>local-controls {p.sectionTitle}</div>;
  },
}));
// The local screen is the Wingman Local section alone: the master and Access rows live in AiIntegrationSection.
vi.mock('../SettingsView/AiIntegrationSection', () => ({
  AiIntegrationSection: () => <div>master-and-access</div>,
}));

const status = (providers: WingmanStatus['providers']): WingmanStatus => ({
  available: false, busy: false, provider: 'ollama', model: '', effort: 'medium', providers,
});

beforeEach(() => {
  vi.clearAllMocks();
  ready.cb = null;
});

describe('WingmanSetup', () => {
  it('renders both choices with three paired rows with the emphasized summary last, and keeps the local controls hidden until chosen', () => {
    render(<WingmanSetup status={status([])} serviceOnline onEnable={vi.fn().mockResolvedValue(true)} onChooseLocal={vi.fn().mockResolvedValue(true)} onConfigChange={vi.fn()} onLocalReady={vi.fn()} onChooseProvider={vi.fn()} />);

    expect(screen.getByText('wingman.mode.local')).toBeInTheDocument();
    expect(screen.getByText('wingman.mode.cloud')).toBeInTheDocument();
    // The emphasized summary is the last paired row, not a header line.
    const localSummary = screen.getByText('wingman.setup.local.summary');
    expect(localSummary.tagName).toBe('STRONG');
    expect(localSummary.parentElement?.nextElementSibling).toBe(screen.getByText('wingman.setup.premium.summary').parentElement);
    expect(localSummary.parentElement?.previousElementSibling).toBe(screen.getByText('wingman.setup.row3.premium'));
    expect(screen.getAllByText('+')).toHaveLength(2);
    for (let n = 1; n <= 3; n++) {
      expect(screen.getByText(`wingman.setup.row${n}.local`)).toBeInTheDocument();
      expect(screen.getByText(`wingman.setup.row${n}.local`).nextElementSibling).toBe(screen.getByText(`wingman.setup.row${n}.premium`));
    }
    expect(screen.getByText('wingman.setup.local.summary')).toBeInTheDocument();
    expect(screen.getByText('wingman.setup.premium.summary')).toBeInTheDocument();
    expect(screen.queryByText('wingman.setup.row4.local')).not.toBeInTheDocument();
    expect(screen.queryByText(/local-controls/)).not.toBeInTheDocument();
  });

  it('reveals the shared local controls from the Local card, turning Wingman on first, and reports readiness', async () => {
    const onLocalReady = vi.fn();
    const onEnable = vi.fn().mockResolvedValue(true);
    const onChooseLocal = vi.fn().mockResolvedValue(true);
    render(<WingmanSetup status={status([])} serviceOnline onEnable={onEnable} onChooseLocal={onChooseLocal} onConfigChange={vi.fn()} onLocalReady={onLocalReady} onChooseProvider={vi.fn()} />);

    fireEvent.click(screen.getAllByRole('button', { name: 'wingman.setup.choose' })[0]);
    expect(await screen.findByText(/local-controls/)).toBeInTheDocument();
    expect(onChooseLocal).toHaveBeenCalledTimes(1);
    expect(onEnable).not.toHaveBeenCalled();
    expect(screen.queryByText('master-and-access')).not.toBeInTheDocument();
    // The local setup screen replaces the two cards: no comparison, no Cloud card.
    expect(screen.queryByText('wingman.setup.row1.local')).not.toBeInTheDocument();
    expect(screen.queryByText('wingman.setup.premium.summary')).not.toBeInTheDocument();
    expect(screen.getByRole('listitem', { current: 'step' })).toHaveTextContent('wingman.setup.step.runtime');
    ready.cb?.(false);
    expect(onLocalReady).not.toHaveBeenCalled();
    ready.cb?.(true);
    expect(onLocalReady).toHaveBeenCalledTimes(1);
  });

  it('opens the local screen straight away when the service reports a setup in progress', () => {
    render(<WingmanSetup status={status([])} serviceOnline onEnable={vi.fn()} onChooseLocal={vi.fn().mockResolvedValue(true)} onConfigChange={vi.fn()} onLocalReady={vi.fn()} onChooseProvider={vi.fn()} resumeLocal />);

    expect(screen.getByText(/local-controls/)).toBeInTheDocument();
    expect(screen.queryByText('wingman.setup.premium.summary')).not.toBeInTheDocument();
  });

  it('turns Wingman on when the resumed local screen finds it off', async () => {
    const onEnable = vi.fn().mockResolvedValue(true);
    render(<WingmanSetup status={{ ...status([]), enabled: false }} serviceOnline onEnable={onEnable} onChooseLocal={vi.fn()} onConfigChange={vi.fn()} onLocalReady={vi.fn()} onChooseProvider={vi.fn()} resumeLocal />);

    await waitFor(() => expect(onEnable).toHaveBeenCalledTimes(1));
  });

  it('shows Premium as coming soon and disabled when no cloud provider is listed', () => {
    render(<WingmanSetup status={status([])} serviceOnline onEnable={vi.fn().mockResolvedValue(true)} onChooseLocal={vi.fn().mockResolvedValue(true)} onConfigChange={vi.fn()} onLocalReady={vi.fn()} onChooseProvider={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'wingman.setup.premium.soon' })).toBeDisabled();
  });

  it('turns Wingman on, then selects the listed cloud provider and its first model from Premium', async () => {
    const onChoose = vi.fn();
    const onEnable = vi.fn().mockResolvedValue(true);
    render(<WingmanSetup status={status([{ id: 'cloud-x', label: 'Cloud', available: true, models: [{ id: 'm1', label: 'M1' }] }])} serviceOnline onEnable={onEnable} onChooseLocal={vi.fn().mockResolvedValue(true)} onConfigChange={vi.fn()} onLocalReady={vi.fn()} onChooseProvider={onChoose} />);

    fireEvent.click(screen.getAllByRole('button', { name: 'wingman.setup.choose' })[1]);
    await waitFor(() => expect(onChoose).toHaveBeenCalledWith({ provider: 'cloud-x', model: 'm1' }));
    expect(onEnable).toHaveBeenCalledTimes(1);
  });
});
