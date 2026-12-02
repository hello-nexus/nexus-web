import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) => {
      let text = key;
      if (params) for (const [k, v] of Object.entries(params)) text += ` ${k}=${v}`;
      return text;
    },
  }),
}));

vi.mock('../../../api/wingmanWidgets', async (importActual) => ({
  ...(await importActual<typeof import('../../../api/wingmanWidgets')>()),
  fetchWingmanWidgets: vi.fn(),
  approveWingmanWidget: vi.fn(),
  revokeWingmanWidget: vi.fn(),
  deleteWingmanWidget: vi.fn(),
}));
vi.mock('../../../hooks/useMultiplexSocket', () => ({ useTopicCallback: () => undefined }));
vi.mock('./WingmanWidgetPreview', () => ({
  WingmanWidgetPreview: ({ appId, size }: { appId: string; size: string }) => <div data-testid="preview">{`${appId} ${size}`}</div>,
}));

import {
  approveWingmanWidget, deleteWingmanWidget, fetchWingmanWidgets, revokeWingmanWidget, type WingmanWidget,
} from '../../../api/wingmanWidgets';
import { pendingPlacements, resetPlacementQueueForTests } from '../../../panel/engine/wingmanPlacementQueue';
import { WingmanWidgetsTab } from './WingmanWidgetsTab';

function widget(over: Partial<WingmanWidget> = {}): WingmanWidget {
  return {
    id: 'local.wingman.weather', name: 'Weather', version: '1.0.0', description: 'Local forecast',
    sizes: ['2x2', '4x2'], defaultSize: '4x2', sensorsRead: [], appData: false,
    requested: { hosts: ['api.open-meteo.com'], actions: ['lighting.setColor'] },
    approved: { hosts: [], actions: [] },
    pending: { hosts: ['api.open-meteo.com'], actions: ['lighting.setColor'] },
    errorCount: 0,
    ...over,
  };
}
const approvedAll = widget({
  approved: { hosts: ['api.open-meteo.com'], actions: ['lighting.setColor'] },
  pending: { hosts: [], actions: [] },
});

function renderTab(over: Partial<React.ComponentProps<typeof WingmanWidgetsTab>> = {}) {
  const onAsk = vi.fn();
  render(<WingmanWidgetsTab canAuthor working={false} pendingQuestion={null} onAsk={onAsk} {...over} />);
  return onAsk;
}

beforeEach(() => {
  vi.resetAllMocks();
  resetPlacementQueueForTests();
});

describe('WingmanWidgetsTab', () => {
  it('shows the empty state when Wingman has made nothing', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([]);
    renderTab();
    expect(await screen.findByText('wingman.widgets.empty')).toBeInTheDocument();
  });

  it('lists each widget as a card with its preview at the default size', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget(), widget({ id: 'local.wingman.cpu', name: 'CPU', description: undefined, defaultSize: '2x2', pending: { hosts: [], actions: [] } })]);
    renderTab();
    expect(await screen.findByText('Weather')).toBeInTheDocument();
    expect(screen.getByText('Local forecast')).toBeInTheDocument();
    expect(screen.getByText('CPU')).toBeInTheDocument();
    expect(screen.getAllByTestId('preview').map(p => p.textContent)).toEqual(['local.wingman.weather 4x2', 'local.wingman.cpu 2x2']);
  });

  it('queues the widget for the dashboard at its default size', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget()]);
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'wingman.widgets.add' }));
    expect(pendingPlacements()).toMatchObject([{ appId: 'local.wingman.weather', size: '4x2' }]);
  });

  it('confirms before deleting and removes the card', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget()]);
    vi.mocked(deleteWingmanWidget).mockResolvedValue({ error: false, msg: '' });
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'wingman.widgets.delete' }));
    expect(deleteWingmanWidget).not.toHaveBeenCalled();
    fireEvent.click((await screen.findAllByRole('button', { name: 'wingman.widgets.delete' })).at(-1)!);
    await waitFor(() => expect(deleteWingmanWidget).toHaveBeenCalledWith('local.wingman.weather'));
    await waitFor(() => expect(screen.queryByText('Weather')).toBeNull());
  });

  it('approves and revokes access from the card', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget()]);
    vi.mocked(approveWingmanWidget).mockResolvedValue(approvedAll);
    vi.mocked(revokeWingmanWidget).mockResolvedValue(widget());
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'wingman.widgets.approveAll' }));
    expect(approveWingmanWidget).toHaveBeenCalledWith('local.wingman.weather', { hosts: ['api.open-meteo.com'], actions: ['lighting.setColor'] });
    const revokes = await screen.findAllByRole('button', { name: 'wingman.widgets.revoke' });
    fireEvent.click(revokes[0]);
    expect(revokeWingmanWidget).toHaveBeenCalledWith('local.wingman.weather', { hosts: ['api.open-meteo.com'] });
  });

  it('asks Wingman to create a widget from typed text and from an example', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([]);
    const onAsk = renderTab();
    await screen.findByText('wingman.widgets.empty');
    fireEvent.input(screen.getByRole('textbox'), { target: { value: 'a battery meter' } });
    fireEvent.click(screen.getByRole('button', { name: 'wingman.widgets.create.button' }));
    expect(onAsk).toHaveBeenLastCalledWith('wingman.widgets.askCreate request=a battery meter');
    fireEvent.click(screen.getByRole('button', { name: 'wingman.widgets.example.cpu' }));
    expect(onAsk).toHaveBeenLastCalledWith('wingman.widgets.askCreate request=wingman.widgets.example.cpu');
  });

  it('asks to update the chosen widget when Change is used', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget()]);
    const onAsk = renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'wingman.widgets.change' }));
    expect(screen.getByText('wingman.widgets.create.changeTitle name=Weather')).toBeInTheDocument();
    fireEvent.input(screen.getByRole('textbox'), { target: { value: 'use Fahrenheit' } });
    fireEvent.click(screen.getByRole('button', { name: 'wingman.widgets.create.button' }));
    expect(onAsk).toHaveBeenCalledWith('wingman.widgets.askUpdate name=Weather request=use Fahrenheit');
  });

  it('shows the in-progress card and holds new asks while Wingman works', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([]);
    renderTab({ working: true, pendingQuestion: 'wingman.widgets.askCreate request=a clock' });
    expect(await screen.findByText('wingman.widgets.askCreate request=a clock')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'wingman.widgets.example.cpu' })).toBeDisabled();
  });

  it('replaces the create box with a Wingman Cloud note when the provider cannot author', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget()]);
    renderTab({ canAuthor: false });
    expect(await screen.findByText('wingman.widgets.needsCloud')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByRole('button', { name: 'wingman.widgets.change' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'wingman.widgets.add' })).toBeEnabled();
  });
});
