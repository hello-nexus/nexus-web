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

const topic = vi.hoisted(() => ({ latest: null as ((data: unknown) => void) | null }));
vi.mock('../../../hooks/useMultiplexSocket', () => ({
  useTopicCallback: (_topic: string, enabled: boolean, fn: (data: unknown) => void) => {
    if (enabled) topic.latest = fn;
  },
}));

import {
  approveWingmanWidget, deleteWingmanWidget, fetchWingmanWidgets, revokeWingmanWidget, type WingmanWidget,
} from '../../../api/wingmanWidgets';
import { WingmanWidgetApprovals, WingmanWidgetsSection } from './WingmanWidgetsSection';

function widget(over: Partial<WingmanWidget> = {}): WingmanWidget {
  return {
    id: 'local.wingman.weather', name: 'Weather', version: '1.0.0', description: 'Local forecast',
    sizes: ['2x2'], defaultSize: '2x2', sensorsRead: [], appData: false,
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

beforeEach(() => {
  vi.resetAllMocks();
  topic.latest = null;
});

describe('WingmanWidgetsSection', () => {
  it('renders nothing until Wingman has made a widget', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([]);
    const { container } = render(<WingmanWidgetsSection enabled />);
    await waitFor(() => expect(fetchWingmanWidgets).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('shows pending hosts and plain-language action labels as waiting', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget()]);
    render(<WingmanWidgetsSection enabled />);
    expect(await screen.findByText('api.open-meteo.com')).toBeInTheDocument();
    expect(screen.getByText('wingman.widgets.action.lighting.setColor')).toBeInTheDocument();
    expect(screen.getAllByText('wingman.widgets.waiting').length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: 'wingman.widgets.approve' })).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'wingman.widgets.approveAll' })).toBeInTheDocument();
  });

  it('approves one entry on its own', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget()]);
    vi.mocked(approveWingmanWidget).mockResolvedValue(widget({
      approved: { hosts: ['api.open-meteo.com'], actions: [] },
      pending: { hosts: [], actions: ['lighting.setColor'] },
    }));
    render(<WingmanWidgetsSection enabled />);
    await screen.findByText('api.open-meteo.com');
    fireEvent.click(screen.getAllByRole('button', { name: 'wingman.widgets.approve' })[0]);
    expect(approveWingmanWidget).toHaveBeenCalledWith('local.wingman.weather', { hosts: ['api.open-meteo.com'] });
    await waitFor(() => expect(screen.getByText('wingman.widgets.allowed')).toBeInTheDocument());
    expect(screen.getAllByRole('button', { name: 'wingman.widgets.approve' })).toHaveLength(1);
  });

  it('approves everything pending in one call', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget()]);
    vi.mocked(approveWingmanWidget).mockResolvedValue(approvedAll);
    render(<WingmanWidgetsSection enabled />);
    fireEvent.click(await screen.findByRole('button', { name: 'wingman.widgets.approveAll' }));
    expect(approveWingmanWidget).toHaveBeenCalledWith('local.wingman.weather', { hosts: ['api.open-meteo.com'], actions: ['lighting.setColor'] });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'wingman.widgets.approve' })).toBeNull());
  });

  it('revokes an approved entry', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([approvedAll]);
    vi.mocked(revokeWingmanWidget).mockResolvedValue(widget());
    render(<WingmanWidgetsSection enabled />);
    const revokes = await screen.findAllByRole('button', { name: 'wingman.widgets.revoke' });
    expect(revokes).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'wingman.widgets.approveAll' })).toBeNull();
    fireEvent.click(revokes[0]);
    expect(revokeWingmanWidget).toHaveBeenCalledWith('local.wingman.weather', { hosts: ['api.open-meteo.com'] });
  });

  it('confirms before deleting and drops the widget afterwards', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget()]);
    vi.mocked(deleteWingmanWidget).mockResolvedValue({ error: false, msg: '' });
    render(<WingmanWidgetsSection enabled />);
    fireEvent.click(await screen.findByRole('button', { name: 'wingman.widgets.delete' }));
    expect(deleteWingmanWidget).not.toHaveBeenCalled();
    const confirm = (await screen.findAllByRole('button', { name: 'wingman.widgets.delete' })).at(-1)!;
    fireEvent.click(confirm);
    await waitFor(() => expect(deleteWingmanWidget).toHaveBeenCalledWith('local.wingman.weather'));
    await waitFor(() => expect(screen.queryByText('Weather')).toBeNull());
  });

  it('refetches on an approval frame but not on a placement request', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget()]);
    render(<WingmanWidgetsSection enabled />);
    await screen.findByText('Weather');
    vi.mocked(fetchWingmanWidgets).mockClear();
    topic.latest?.({ kind: 'place', appId: 'local.wingman.weather', requestId: 'r' });
    expect(fetchWingmanWidgets).not.toHaveBeenCalled();
    topic.latest?.({ kind: 'approval', appId: 'local.wingman.weather' });
    await waitFor(() => expect(fetchWingmanWidgets).toHaveBeenCalledTimes(1));
  });
});

describe('WingmanWidgetApprovals', () => {
  it('lists only widgets with something waiting and approves them all', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget(), widget({ id: 'local.wingman.cpu', name: 'CPU', pending: { hosts: [], actions: [] } })]);
    vi.mocked(approveWingmanWidget).mockResolvedValue(approvedAll);
    render(<WingmanWidgetApprovals enabled />);
    expect(await screen.findByText(/wingman.widgets.approvalTitle name=Weather/)).toBeInTheDocument();
    expect(screen.queryByText(/name=CPU/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'wingman.widgets.approveAll' }));
    expect(approveWingmanWidget).toHaveBeenCalledWith('local.wingman.weather', { hosts: ['api.open-meteo.com'], actions: ['lighting.setColor'] });
    await waitFor(() => expect(screen.queryByText(/approvalTitle/)).toBeNull());
  });

  it('renders nothing when nothing waits', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([approvedAll]);
    const { container } = render(<WingmanWidgetApprovals enabled />);
    await waitFor(() => expect(fetchWingmanWidgets).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
