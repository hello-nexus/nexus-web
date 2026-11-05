import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WingmanSetup } from './WingmanSetup';
import type { WingmanStatus } from '../../../api/wingman';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const ready = vi.hoisted(() => ({ cb: null as null | ((r: boolean) => void) }));
vi.mock('../SettingsView/LocalAssistantControls', () => ({
  LocalAssistantControls: (p: { onReadyChange?: (r: boolean) => void }) => {
    ready.cb = p.onReadyChange ?? null;
    return <div>local-controls</div>;
  },
}));

const status = (providers: WingmanStatus['providers']): WingmanStatus => ({
  available: false, busy: false, provider: 'ollama', model: '', effort: 'medium', providers,
});

beforeEach(() => {
  vi.clearAllMocks();
  ready.cb = null;
});

describe('WingmanSetup', () => {
  it('renders both choices with six paired comparison rows and keeps the local controls hidden until chosen', () => {
    render(<WingmanSetup status={status([])} serviceOnline onEnable={vi.fn().mockResolvedValue(true)} onLocalReady={vi.fn()} onChooseProvider={vi.fn()} />);

    expect(screen.getByText('wingman.setup.local.title')).toBeInTheDocument();
    expect(screen.getByText('wingman.setup.premium.title')).toBeInTheDocument();
    for (let n = 1; n <= 6; n++) {
      expect(screen.getByText(`wingman.setup.row${n}.local`)).toBeInTheDocument();
      expect(screen.getByText(`wingman.setup.row${n}.local`).nextElementSibling).toBe(screen.getByText(`wingman.setup.row${n}.premium`));
    }
    expect(screen.queryByText('local-controls')).not.toBeInTheDocument();
  });

  it('reveals the shared local controls from the Local card, turning Wingman on first, and reports readiness', async () => {
    const onLocalReady = vi.fn();
    render(<WingmanSetup status={status([])} serviceOnline onEnable={vi.fn().mockResolvedValue(true)} onLocalReady={onLocalReady} onChooseProvider={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'wingman.setup.local.action' }));
    expect(await screen.findByText('local-controls')).toBeInTheDocument();
    ready.cb?.(false);
    expect(onLocalReady).not.toHaveBeenCalled();
    ready.cb?.(true);
    expect(onLocalReady).toHaveBeenCalledTimes(1);
  });

  it('shows Premium as coming soon and disabled when no cloud provider is listed', () => {
    render(<WingmanSetup status={status([])} serviceOnline onEnable={vi.fn().mockResolvedValue(true)} onLocalReady={vi.fn()} onChooseProvider={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'wingman.setup.premium.soon' })).toBeDisabled();
  });

  it('turns Wingman on, then selects the listed cloud provider and its first model from Premium', async () => {
    const onChoose = vi.fn();
    const onEnable = vi.fn().mockResolvedValue(true);
    render(<WingmanSetup status={status([{ id: 'cloud-x', label: 'Cloud', available: true, models: [{ id: 'm1', label: 'M1' }] }])} serviceOnline onEnable={onEnable} onLocalReady={vi.fn()} onChooseProvider={onChoose} />);

    fireEvent.click(screen.getByRole('button', { name: 'wingman.setup.premium.action' }));
    await waitFor(() => expect(onChoose).toHaveBeenCalledWith({ provider: 'cloud-x', model: 'm1' }));
    expect(onEnable).toHaveBeenCalledTimes(1);
  });
});
