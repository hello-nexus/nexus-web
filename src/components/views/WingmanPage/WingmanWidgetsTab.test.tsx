import { useEffect } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
const registry = vi.hoisted(() => ({ reload: vi.fn(() => Promise.resolve(true)) }));
vi.mock('../../../widgets/marketplaceRegistry', () => ({ reloadMarketplaceApps: () => registry.reload() }));
const topics = vi.hoisted(() => ({ handlers: new Map<string, (d: unknown) => void>() }));
vi.mock('../../../hooks/useMultiplexSocket', () => ({
  useTopicCallback: (topic: string, enabled: boolean, fn: (d: unknown) => void) => { if (enabled) topics.handlers.set(topic, fn); },
}));
vi.mock('./WingmanWidgetPreview', () => ({
  WingmanWidgetPreview: ({ appId, size, maxHeight, revision }: { appId: string; size: string; maxHeight: number; revision: number }) => (
    <div data-testid="preview">{`${appId} ${size} max=${maxHeight} rev=${revision}`}</div>
  ),
}));

import {
  approveWingmanWidget, deleteWingmanWidget, fetchWingmanWidgets, revokeWingmanWidget, type WingmanWidget,
} from '../../../api/wingmanWidgets';
import { pendingPlacements, resetPlacementQueueForTests } from '../../../panel/engine/wingmanPlacementQueue';
import { useWidgetsWorkspace, WingmanWidgetsList, WingmanWidgetsPreviewPane } from './WingmanWidgetsTab';
import type { WingmanExchange } from '../../../api/wingman';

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
const cpu = widget({ id: 'local.wingman.cpu', name: 'CPU', description: undefined, defaultSize: '2x2', pending: { hosts: [], actions: [] } });

function authored(id: string, tool: string, args: Record<string, unknown>): WingmanExchange {
  return {
    id, ts: '2026-12-01T10:00:00Z', question: 'q', answer: 'a', provider: 'p', model: 'm', effort: 'low', durationMs: 1, error: null,
    actions: [{ tool, args, ok: true, summary: '', ts: '2026-12-01T10:00:00Z' }],
  } as unknown as WingmanExchange;
}

const probe: { current: ReturnType<typeof useWidgetsWorkspace> | null } = { current: null };
const onSelect = vi.fn();

function Harness({ exchanges = [] }: { exchanges?: WingmanExchange[] }) {
  const workspace = useWidgetsWorkspace(true, exchanges);
  useEffect(() => { probe.current = workspace; });
  return (
    <>
      <WingmanWidgetsPreviewPane workspace={workspace} />
      <WingmanWidgetsList workspace={workspace} onSelect={(id) => { onSelect(id); workspace.select(id); }} />
    </>
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  registry.reload.mockResolvedValue(true);
  topics.handlers.clear();
  resetPlacementQueueForTests();
  probe.current = null;
});

describe('widgets workspace', () => {
  it('shows a sized empty preview and an empty list when Wingman has made nothing', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([]);
    render(<Harness />);
    expect(await screen.findByText('wingman.widgets.list.empty')).toBeInTheDocument();
    const stage = screen.getByRole('region', { name: 'wingman.widgets.preview.empty' });
    expect(stage).toHaveStyle({ height: '184px' });
    expect(screen.queryByTestId('preview')).toBeNull();
    expect(probe.current?.changing).toBeNull();
  });

  it('selects the widget most recently written by default, lists it first, and previews it at its default size', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget(), cpu]);
    const exchanges = [authored('e1', 'create_widget', { name: 'Weather' }), authored('e2', 'create_widget', { name: 'CPU' })];
    render(<Harness exchanges={exchanges} />);
    await waitFor(() => expect(screen.getByTestId('preview')).toHaveTextContent('local.wingman.cpu 2x2 max=184'));
    const entries = screen.getAllByRole('button', { pressed: undefined }).filter(b => b.hasAttribute('aria-pressed'));
    expect(entries.map(b => b.textContent)).toEqual(['CPU', 'Weatherwingman.widgets.waiting']);
    expect(entries[0]).toHaveAttribute('aria-pressed', 'true');
    expect(probe.current?.exchangeIdFor('local.wingman.cpu')).toBe('e2');
    expect(probe.current?.changing?.id).toBe('local.wingman.cpu');
  });

  it('previews the picked widget and targets changes at it, until New widget clears the target', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget(), cpu]);
    render(<Harness />);
    await screen.findByText('Weather');
    fireEvent.click(screen.getByRole('button', { name: /^CPU/ }));
    expect(onSelect).toHaveBeenCalledWith('local.wingman.cpu');
    expect(screen.getByTestId('preview')).toHaveTextContent('local.wingman.cpu');
    act(() => probe.current?.startNew());
    expect(probe.current?.changing).toBeNull();
    expect(screen.getByTestId('preview')).toHaveTextContent('local.wingman.cpu');
    fireEvent.click(screen.getByRole('button', { name: /^Weather/ }));
    expect(probe.current?.changing?.id).toBe('local.wingman.weather');
  });

  it('takes the selection when a widget is created or changed, and restarts the preview when apps change', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget()]);
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('preview')).toHaveTextContent('local.wingman.weather'));
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget(), cpu]);
    await act(async () => { topics.handlers.get('wingman/widgets')?.({ revision: 1, kind: 'created', appId: 'local.wingman.cpu' }); });
    await waitFor(() => expect(screen.getByTestId('preview')).toHaveTextContent('local.wingman.cpu'));
    const before = screen.getByTestId('preview').textContent;
    await act(async () => { topics.handlers.get('apps/changed')?.({}); });
    await waitFor(() => expect(screen.getByTestId('preview').textContent).not.toBe(before));
    expect(registry.reload.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('shows the selected widget pending approval above its preview and approves it there', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget()]);
    vi.mocked(approveWingmanWidget).mockResolvedValue(approvedAll);
    render(<Harness />);
    const notice = await screen.findByText(/wingman.widgets.approvalTitle name=Weather/);
    const stage = screen.getByRole('region', { name: 'wingman.widgets.preview.label name=Weather' });
    expect(notice.compareDocumentPosition(stage) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const approveAll = screen.getAllByRole('button', { name: 'wingman.widgets.approveAll' })[0];
    fireEvent.click(approveAll);
    expect(approveWingmanWidget).toHaveBeenCalledWith('local.wingman.weather', { hosts: ['api.open-meteo.com'], actions: ['lighting.setColor'] });
    await waitFor(() => expect(screen.queryByText(/approvalTitle/)).toBeNull());
  });

  it('approves and revokes single entries from the selected list entry', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget()]);
    vi.mocked(approveWingmanWidget).mockResolvedValue(approvedAll);
    vi.mocked(revokeWingmanWidget).mockResolvedValue(widget());
    render(<Harness />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'wingman.widgets.approve' }))[0]);
    expect(approveWingmanWidget).toHaveBeenCalledWith('local.wingman.weather', { hosts: ['api.open-meteo.com'] });
    fireEvent.click((await screen.findAllByRole('button', { name: 'wingman.widgets.revoke' }))[0]);
    expect(revokeWingmanWidget).toHaveBeenCalledWith('local.wingman.weather', { hosts: ['api.open-meteo.com'] });
  });

  it('queues the selected widget for the dashboard at its default size, once per hold', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget()]);
    render(<Harness />);
    const add = await screen.findByRole('button', { name: 'wingman.widgets.add' });
    fireEvent.click(add);
    await waitFor(() => expect(add).toBeDisabled());
    fireEvent.click(add);
    expect(pendingPlacements()).toMatchObject([{ appId: 'local.wingman.weather', size: '4x2' }]);
  });

  it('lets Add queue again once its hold has passed, without a dashboard opening', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget()]);
    render(<Harness />);
    const add = await screen.findByRole('button', { name: 'wingman.widgets.add' });
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
    try {
      fireEvent.click(add);
      expect(add).toBeDisabled();
      await act(async () => { vi.advanceTimersByTime(5100); });
      expect(add).toBeEnabled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('confirms before deleting and drops the widget from the list and preview', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget()]);
    vi.mocked(deleteWingmanWidget).mockResolvedValue({ error: false, msg: '' });
    render(<Harness />);
    fireEvent.click(await screen.findByRole('button', { name: 'wingman.widgets.delete' }));
    expect(deleteWingmanWidget).not.toHaveBeenCalled();
    fireEvent.click((await screen.findAllByRole('button', { name: 'wingman.widgets.delete' })).at(-1)!);
    await waitFor(() => expect(deleteWingmanWidget).toHaveBeenCalledWith('local.wingman.weather'));
    await waitFor(() => expect(screen.queryByTestId('preview')).toBeNull());
    expect(screen.getByText('wingman.widgets.list.empty')).toBeInTheDocument();
  });

  it('reloads the marketplace registry on mount so the preview follows the widget', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([]);
    render(<Harness />);
    await waitFor(() => expect(registry.reload).toHaveBeenCalledTimes(1));
  });
});
