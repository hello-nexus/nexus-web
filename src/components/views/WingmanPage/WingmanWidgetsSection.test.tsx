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
}));

const topic = vi.hoisted(() => ({ latest: null as ((data: unknown) => void) | null }));
vi.mock('../../../hooks/useMultiplexSocket', () => ({
  useTopicCallback: (_topic: string, enabled: boolean, fn: (data: unknown) => void) => {
    if (enabled) topic.latest = fn;
  },
}));

import {
  approveWingmanWidget, fetchWingmanWidgets, type WingmanWidget,
} from '../../../api/wingmanWidgets';
import { useWingmanWidgets } from '../../../hooks/useWingmanWidgets';
import { WingmanWidgetApprovalNotice } from './WingmanWidgetsSection';

function widget(over: Partial<WingmanWidget> = {}): WingmanWidget {
  return {
    id: 'local.wingman.weather', name: 'Weather', version: '1.0.0', description: 'Local forecast',
    sizes: ['2x2'], defaultSize: '2x2', sensorsRead: [], appData: false,
    requested: { hosts: ['api.open-meteo.com'], actions: ['lighting.setColor'] },
    // Device actions are approved from the start; only the internet host waits.
    approved: { hosts: [], actions: ['lighting.setColor'] },
    pending: { hosts: ['api.open-meteo.com'], actions: [] },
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

function Harness({ id }: { id: string }) {
  const api = useWingmanWidgets(true);
  const target = api.widgets.find(w => w.id === id);
  return target ? <WingmanWidgetApprovalNotice widget={target} api={api} /> : null;
}

describe('WingmanWidgetApprovalNotice', () => {
  it('names the widget and approves everything it waits on', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget(), widget({ id: 'local.wingman.cpu', name: 'CPU', pending: { hosts: [], actions: [] } })]);
    vi.mocked(approveWingmanWidget).mockResolvedValue(approvedAll);
    render(<Harness id="local.wingman.weather" />);
    expect(await screen.findByText(/wingman.widgets.approvalTitle name=Weather/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'wingman.widgets.approveAll' }));
    expect(approveWingmanWidget).toHaveBeenCalledWith('local.wingman.weather', { hosts: ['api.open-meteo.com'] });
    await waitFor(() => expect(screen.queryByText(/approvalTitle/)).toBeNull());
  });

  it('renders nothing for a widget that waits on nothing', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([approvedAll]);
    const { container } = render(<Harness id="local.wingman.weather" />);
    await waitFor(() => expect(fetchWingmanWidgets).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
