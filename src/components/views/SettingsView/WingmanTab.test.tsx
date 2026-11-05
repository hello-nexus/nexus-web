import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WingmanTab } from './WingmanTab';
import { fetchWingmanStatus, postWingmanConfig, type WingmanStatus } from '../../../api/wingman';
import { getDefaultSettings } from '../../../lib/settings';

const build = vi.hoisted(() => ({ devTools: true }));
vi.mock('../../../lib/devTools', () => ({ get DEV_TOOLS() { return build.devTools; } }));

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('../../../api/wingman', () => ({
  fetchWingmanStatus: vi.fn(),
  postWingmanConfig: vi.fn(),
}));

vi.mock('./AiIntegrationSection', () => ({
  AiIntegrationSection: ({ children }: { children?: ReactNode }) => <div>mcp-section{children}</div>,
}));

const STATUS: WingmanStatus = {
  available: true,
  busy: false,
  provider: 'anthropic',
  model: 'm1',
  effort: 'medium',
  providers: [{ id: 'anthropic', label: 'Anthropic', available: true, models: [{ id: 'm1', label: 'Model 1' }] }],
};

beforeEach(() => {
  vi.clearAllMocks();
  build.devTools = true;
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

  it('in a release build holds only the AI integration section and never asks for Wingman status', () => {
    build.devTools = false;
    render(<WingmanTab settings={getDefaultSettings()} serviceOnline />);

    expect(screen.getByText('mcp-section', { exact: false })).toBeInTheDocument();
    expect(screen.queryByText('settings.ai.cloud.title')).not.toBeInTheDocument();
    expect(screen.queryByText('wingman.picker.title')).not.toBeInTheDocument();
    expect(fetchWingmanStatus).not.toHaveBeenCalled();
  });
});
