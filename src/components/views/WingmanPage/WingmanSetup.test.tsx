import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WingmanSetup } from './WingmanSetup';
import type { WingmanStatus } from '../../../api/wingman';
import { StrictMode } from 'react';
import { act } from '@testing-library/react';
import { clearWingmanProIntent, convertWingmanProIntentToArrival, hasWingmanProArrival, hasWingmanProIntent, markWingmanProIntent } from '../../../lib/wingmanProIntent';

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
  clearWingmanProIntent();
  ready.cb = null;
});

describe('WingmanSetup', () => {
  it('renders both choices with three paired rows with the emphasized summary last, and keeps the local controls hidden until chosen', () => {
    render(<WingmanSetup status={status([])} serviceOnline onEnable={vi.fn().mockResolvedValue(true)} onChooseLocal={vi.fn().mockResolvedValue(true)} onLocalReady={vi.fn()} onChooseProvider={vi.fn()} />);

    expect(screen.getByText('wingman.mode.local')).toBeInTheDocument();
    expect(screen.getByText('wingman.mode.cloud')).toBeInTheDocument();
    expect(screen.queryByText(/premium\.soon/)).not.toBeInTheDocument();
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
    render(<WingmanSetup status={status([])} serviceOnline onEnable={onEnable} onChooseLocal={onChooseLocal} onLocalReady={onLocalReady} onChooseProvider={vi.fn()} />);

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
    render(<WingmanSetup status={status([])} serviceOnline onEnable={vi.fn()} onChooseLocal={vi.fn().mockResolvedValue(true)} onLocalReady={vi.fn()} onChooseProvider={vi.fn()} resumeLocal />);

    expect(screen.getByText(/local-controls/)).toBeInTheDocument();
    expect(screen.queryByText('wingman.setup.premium.summary')).not.toBeInTheDocument();
  });

  it('turns Wingman on when the resumed local screen finds it off', async () => {
    const onEnable = vi.fn().mockResolvedValue(true);
    render(<WingmanSetup status={{ ...status([]), enabled: false }} serviceOnline onEnable={onEnable} onChooseLocal={vi.fn()} onLocalReady={vi.fn()} onChooseProvider={vi.fn()} resumeLocal />);

    await waitFor(() => expect(onEnable).toHaveBeenCalledTimes(1));
  });

  it('says Wingman Pro is unavailable, never coming soon, when no provider is listed and nothing explains why', () => {
    render(<WingmanSetup status={status([])} serviceOnline onEnable={vi.fn().mockResolvedValue(true)} onChooseLocal={vi.fn().mockResolvedValue(true)} onLocalReady={vi.fn()} onChooseProvider={vi.fn()} />);
    expect(screen.getByRole('status')).toHaveTextContent('wingman.setup.premium.unavailable');
    expect(screen.getAllByRole('button', { name: 'wingman.setup.choose' })).toHaveLength(1);
    expect(screen.getByText('wingman.setup.premium.badge')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'PRO' })).toBeInTheDocument();
  });

  it('puts the blocked node (sign in or subscribe) in the Wingman Pro column', () => {
    render(<WingmanSetup status={status([])} serviceOnline onEnable={vi.fn()} onChooseLocal={vi.fn()} onLocalReady={vi.fn()} onChooseProvider={vi.fn()} cloudBlocked={<button>gate-action</button>} />);
    expect(screen.getByRole('button', { name: 'gate-action' })).toBeInTheDocument();
    expect(screen.queryByText('wingman.setup.premium.unavailable')).not.toBeInTheDocument();
  });

  const proStatus = status([{ id: 'cloud-x', label: 'Pro', available: true, models: [{ id: 'm1', label: 'M1' }] }]);
  const arrive = () => { markWingmanProIntent(); convertWingmanProIntentToArrival(); };

  it('switches Wingman Pro on by itself, once even under StrictMode, when the user arrives back entitled', async () => {
    arrive();
    const onChoose = vi.fn();
    const onEnable = vi.fn().mockResolvedValue(true);
    render(<StrictMode><WingmanSetup status={proStatus} serviceOnline entitled onEnable={onEnable} onChooseLocal={vi.fn()} onLocalReady={vi.fn()} onChooseProvider={onChoose} /></StrictMode>);
    await waitFor(() => expect(onChoose).toHaveBeenCalledWith({ provider: 'cloud-x', model: 'm1' }));
    expect(onChoose).toHaveBeenCalledTimes(1);
    expect(onEnable).toHaveBeenCalledTimes(1);
    expect(hasWingmanProArrival()).toBe(false);
  });

  it('never switches Wingman Pro on by itself for an account billing does not show as entitled', () => {
    arrive();
    const onChoose = vi.fn();
    render(<WingmanSetup status={proStatus} serviceOnline onEnable={vi.fn().mockResolvedValue(true)} onChooseLocal={vi.fn()} onLocalReady={vi.fn()} onChooseProvider={onChoose} />);
    expect(onChoose).not.toHaveBeenCalled();
    expect(screen.getAllByRole('button', { name: 'wingman.setup.choose' })).toHaveLength(2);
  });

  it('does not switch Wingman Pro on by itself without arriving from a choice', () => {
    const onChoose = vi.fn();
    render(<WingmanSetup status={proStatus} serviceOnline entitled onEnable={vi.fn().mockResolvedValue(true)} onChooseLocal={vi.fn()} onLocalReady={vi.fn()} onChooseProvider={onChoose} />);
    expect(onChoose).not.toHaveBeenCalled();
  });

  it('re-reads the status a bounded number of times while entitled but the provider has not appeared', () => {
    vi.useFakeTimers();
    try {
      arrive();
      const onRefreshStatus = vi.fn().mockResolvedValue(undefined);
      render(<WingmanSetup status={status([])} serviceOnline entitled onRefreshStatus={onRefreshStatus} onEnable={vi.fn()} onChooseLocal={vi.fn()} onLocalReady={vi.fn()} onChooseProvider={vi.fn()} />);
      act(() => { vi.advanceTimersByTime(60_000); });
      expect(onRefreshStatus).toHaveBeenCalledTimes(5);
    } finally { vi.useRealTimers(); }
  });

  it('does not poll without an arrival', () => {
    vi.useFakeTimers();
    try {
      const onRefreshStatus = vi.fn().mockResolvedValue(undefined);
      render(<WingmanSetup status={status([])} serviceOnline entitled onRefreshStatus={onRefreshStatus} onEnable={vi.fn()} onChooseLocal={vi.fn()} onLocalReady={vi.fn()} onChooseProvider={vi.fn()} />);
      act(() => { vi.advanceTimersByTime(60_000); });
      expect(onRefreshStatus).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });

  it('drops the Wingman Pro intent when Local is chosen, and explains Ollama and the download on the local screen', async () => {
    markWingmanProIntent();
    render(<WingmanSetup status={status([])} serviceOnline onEnable={vi.fn()} onChooseLocal={vi.fn().mockResolvedValue(true)} onLocalReady={vi.fn()} onChooseProvider={vi.fn()} />);
    fireEvent.click(screen.getAllByRole('button', { name: 'wingman.setup.choose' })[0]);
    expect(await screen.findByText('wingman.setup.local.intro')).toBeInTheDocument();
    expect(screen.getByText('wingman.setup.step.runtime.hint')).toBeInTheDocument();
    expect(hasWingmanProIntent()).toBe(false);
  });

  it('turns Wingman on, then selects the listed cloud provider and its first model from Premium', async () => {
    const onChoose = vi.fn();
    const onEnable = vi.fn().mockResolvedValue(true);
    render(<WingmanSetup status={status([{ id: 'cloud-x', label: 'Cloud', available: true, models: [{ id: 'm1', label: 'M1' }] }])} serviceOnline onEnable={onEnable} onChooseLocal={vi.fn().mockResolvedValue(true)} onLocalReady={vi.fn()} onChooseProvider={onChoose} />);

    fireEvent.click(screen.getAllByRole('button', { name: 'wingman.setup.choose' })[1]);
    await waitFor(() => expect(onChoose).toHaveBeenCalledWith({ provider: 'cloud-x', model: 'm1' }));
    expect(onEnable).toHaveBeenCalledTimes(1);
  });
});
