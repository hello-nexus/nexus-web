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
  const onAsk = vi.fn(() => Promise.resolve(true));
  render(<WingmanWidgetsTab blocked={null} working={false} pendingQuestion={null} notice={null} exchange={null} exchangeIsLatest optionsDisabled={false} onAsk={onAsk} {...over} />);
  return onAsk;
}

beforeEach(() => {
  vi.resetAllMocks();
  registry.reload.mockResolvedValue(true);
  topics.handlers.clear();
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
    await waitFor(() => expect(onAsk).toHaveBeenLastCalledWith('wingman.widgets.askCreate request=a battery meter'));
    fireEvent.click(screen.getByRole('button', { name: 'wingman.widgets.example.cpu' }));
    await waitFor(() => expect(onAsk).toHaveBeenLastCalledWith('wingman.widgets.askCreate request=wingman.widgets.example.cpu'));
  });

  it('asks to update the chosen widget when Change is used', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget()]);
    const onAsk = renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'wingman.widgets.change' }));
    expect(screen.getByText('wingman.widgets.create.changeTitle name=Weather')).toBeInTheDocument();
    fireEvent.input(screen.getByRole('textbox'), { target: { value: 'use Fahrenheit' } });
    fireEvent.click(screen.getByRole('button', { name: 'wingman.widgets.create.button' }));
    await waitFor(() => expect(onAsk).toHaveBeenCalledWith('wingman.widgets.askUpdate name=Weather id=local.wingman.weather request=use Fahrenheit'));
  });

  it('shows the in-progress card and holds new asks while Wingman works', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([]);
    renderTab({ working: true, pendingQuestion: 'wingman.widgets.askCreate request=a clock' });
    expect(await screen.findByText('wingman.widgets.askCreate request=a clock')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'wingman.widgets.example.cpu' })).toBeDisabled();
  });

  it('replaces the create box with a Wingman Cloud note when the provider cannot author', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget()]);
    renderTab({ blocked: 'unsupported' });
    expect(await screen.findByText('wingman.widgets.needsCloud')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByRole('button', { name: 'wingman.widgets.change' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'wingman.widgets.add' })).toBeEnabled();
  });

  it('says Wingman is off or unavailable instead of asking for Wingman Cloud', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([]);
    const { unmount } = render(<WingmanWidgetsTab blocked="off" working={false} pendingQuestion={null} notice={null} exchange={null} exchangeIsLatest optionsDisabled={false} onAsk={vi.fn()} />);
    expect(await screen.findByText('wingman.off')).toBeInTheDocument();
    expect(screen.queryByText('wingman.widgets.needsCloud')).toBeNull();
    unmount();
    render(<WingmanWidgetsTab blocked="unavailable" working={false} pendingQuestion={null} notice={null} exchange={null} exchangeIsLatest optionsDisabled={false} onAsk={vi.fn()} />);
    expect(await screen.findByText('wingman.unavailable')).toBeInTheDocument();
  });

  it('keeps the typed text and Change mode when the ask does not go through', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget()]);
    const onAsk = renderTab({ notice: 'busy' });
    onAsk.mockResolvedValue(false);
    expect(await screen.findByText('wingman.busy')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'wingman.widgets.change' }));
    fireEvent.input(screen.getByRole('textbox'), { target: { value: 'keep me' } });
    fireEvent.click(screen.getByRole('button', { name: 'wingman.widgets.create.button' }));
    await waitFor(() => expect(onAsk).toHaveBeenCalled());
    expect(screen.getByRole('textbox')).toHaveValue('keep me');
    expect(screen.getByText('wingman.widgets.create.changeTitle name=Weather')).toBeInTheDocument();
  });

  it('shows Wingman reply to an ask from this tab and lets its options be answered here', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([]);
    const exchange = {
      id: 'e1', ts: '2026-11-04T10:00:00Z', question: 'make a weather widget', answer: 'Which city?', provider: 'anthropic', model: 'm1', effort: 'medium',
      actions: [], usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0 }, error: null, durationMs: 1,
      options: [{ label: 'Berlin', prompt: 'Berlin' }],
    } as never;
    const onAsk = renderTab({ exchange });
    expect(await screen.findByText('Which city?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Berlin' }));
    expect(onAsk).toHaveBeenCalledWith('Berlin');
  });

  it('reloads the marketplace registry on mount and on apps/changed so previews follow the widget', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([]);
    renderTab();
    await waitFor(() => expect(registry.reload).toHaveBeenCalledTimes(1));
    topics.handlers.get('apps/changed')?.({});
    expect(registry.reload).toHaveBeenCalledTimes(2);
  });

  it('disables Add while a request for that widget is queued, and Change while an ask runs', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget()]);
    renderTab({ working: true });
    const add = await screen.findByRole('button', { name: 'wingman.widgets.add' });
    expect(screen.getByRole('button', { name: 'wingman.widgets.change' })).toBeDisabled();
    fireEvent.click(add);
    await waitFor(() => expect(add).toBeDisabled());
    fireEvent.click(add);
    expect(pendingPlacements()).toHaveLength(1);
  });

  it('limits the typed text so the fixed wording does not push the ask over the limit', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([]);
    renderTab();
    await screen.findByText('wingman.widgets.empty');
    const max = Number(screen.getByRole('textbox').getAttribute('maxlength'));
    expect(max).toBeLessThan(1200);
    expect(max + 'wingman.widgets.askCreate request='.length).toBeLessThanOrEqual(1200);
  });

  it('cuts a long draft when Change makes the fixed wording longer', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget()]);
    renderTab();
    await screen.findByText('Weather');
    const long = 'x'.repeat(1167);
    fireEvent.input(screen.getByRole('textbox'), { target: { value: long } });
    fireEvent.click(screen.getByRole('button', { name: 'wingman.widgets.change' }));
    await waitFor(() => expect((screen.getByRole('textbox') as HTMLInputElement).value.length).toBeLessThanOrEqual(Number(screen.getByRole('textbox').getAttribute('maxlength'))));
    expect((screen.getByRole('textbox') as HTMLInputElement).value.length).toBeLessThan(1167);
  });

  it('lets Add queue again once its hold has passed, without a dashboard opening', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget()]);
    renderTab();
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
});
