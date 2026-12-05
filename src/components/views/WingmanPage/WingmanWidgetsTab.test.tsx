import { useEffect } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    language: 'de',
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
  renameWingmanWidget: vi.fn(),
}));
vi.mock('../../../lib/builtinWidgetNames.json', () => ({ default: { locales: { en: ['Clock'], de: ['Uhr'], fr: ['Horloge'] } } }));
const registry = vi.hoisted(() => ({ reload: vi.fn(() => Promise.resolve(true)) }));
vi.mock('../../../widgets/marketplaceRegistry', async (importActual) => ({
  ...(await importActual<typeof import('../../../widgets/marketplaceRegistry')>()),
  reloadMarketplaceApps: () => registry.reload(),
}));
const prefs = vi.hoisted(() => ({ layout: null as unknown }));
vi.mock('../../../api/profiles', () => ({
  fetchPreferences: () => Promise.resolve({ panel: { dashboardLayout: prefs.layout } }),
}));
const topics = vi.hoisted(() => ({ handlers: new Map<string, (d: unknown) => void>() }));
vi.mock('../../../hooks/useMultiplexSocket', () => ({
  useTopicCallback: (topic: string, enabled: boolean, fn: (d: unknown) => void) => { if (enabled) topics.handlers.set(topic, fn); },
}));
vi.mock('./WingmanWidgetPreview', () => ({
  WingmanWidgetPreview: ({ appId, size, maxHeight, grantsKey }: { appId: string; size: string; maxHeight: number; grantsKey: string }) => (
    <div data-testid="preview">{`${appId} ${size} max=${maxHeight} grants=${grantsKey}`}</div>
  ),
}));

import {
  approveWingmanWidget, deleteWingmanWidget, fetchWingmanWidgets, renameWingmanWidget, revokeWingmanWidget, type WingmanWidget,
} from '../../../api/wingmanWidgets';
import { useWidgetsWorkspace, WingmanWidgetsList, WingmanWidgetsPreviewPane } from './WingmanWidgetsTab';
import type { WingmanExchange } from '../../../api/wingman';

function widget(over: Partial<WingmanWidget> = {}): WingmanWidget {
  return {
    id: 'local.wingman.weather', name: 'Weather', version: '1.0.0',
    sizes: ['2x2', '4x2'], defaultSize: '4x2', sensorsRead: [], appData: false,
    requested: { hosts: ['api.open-meteo.com'] },
    approved: { hosts: [] },
    pending: { hosts: ['api.open-meteo.com'] },
    errorCount: 0,
    ...over,
  };
}
const approvedAll = widget({
  approved: { hosts: ['api.open-meteo.com'] },
  pending: { hosts: [] },
});
const cpu = widget({ id: 'local.wingman.cpu', name: 'CPU', defaultSize: '2x2', pending: { hosts: [] } });

function authored(id: string, tool: string, args: Record<string, unknown>): WingmanExchange {
  return {
    id, ts: '2026-12-01T10:00:00Z', question: 'q', answer: 'a', provider: 'p', model: 'm', effort: 'low', durationMs: 1, error: null,
    actions: [{ tool, args, ok: true, summary: '', ts: '2026-12-01T10:00:00Z' }],
  } as unknown as WingmanExchange;
}

const probe: { current: ReturnType<typeof useWidgetsWorkspace> | null } = { current: null };
const onSelect = vi.fn();
const onAdd = vi.fn();

function Harness({ exchanges = [] }: { exchanges?: WingmanExchange[] }) {
  const workspace = useWidgetsWorkspace(true, exchanges);
  useEffect(() => { probe.current = workspace; });
  return (
    <>
      <WingmanWidgetsPreviewPane workspace={workspace} />
      <WingmanWidgetsList workspace={workspace} onSelect={(id) => { onSelect(id); workspace.select(id); }} onAdd={onAdd} onNew={workspace.startNew} />
    </>
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  prefs.layout = null;
  registry.reload.mockResolvedValue(true);
  topics.handlers.clear();
  probe.current = null;
});

describe('preview size picker', () => {
  it('switches the preview between the declared sizes, starting at the default size when the widget is not placed', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget()]);
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('preview')).toHaveTextContent('local.wingman.weather 4x2'));
    const group = screen.getByRole('radiogroup', { name: 'wingman.widgets.preview.size' });
    expect(within(group).getAllByRole('radio').map(r => r.textContent)).toEqual(['2x2', '4x2']);
    expect(within(group).getByRole('radio', { name: '4x2' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(within(group).getByRole('radio', { name: '2x2' }));
    expect(screen.getByTestId('preview')).toHaveTextContent('local.wingman.weather 2x2');
    expect(within(group).getByRole('radio', { name: '2x2' })).toHaveAttribute('aria-checked', 'true');
  });

  it('starts at the size the widget is placed at on the dashboard', async () => {
    prefs.layout = { pages: [{ widgets: [{ type: 'app:local.wingman.weather', size: '2x2' }] }] };
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget()]);
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('preview')).toHaveTextContent('local.wingman.weather 2x2'));
  });

  it('never offers or previews a single-cell size, even for a widget made when it was allowed', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget({ sizes: ['1x1', '2x2', '4x2'], defaultSize: '1x1' })]);
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('preview')).toHaveTextContent('local.wingman.weather 2x2'));
    const group = screen.getByRole('radiogroup', { name: 'wingman.widgets.preview.size' });
    expect(within(group).getAllByRole('radio').map(r => r.textContent)).toEqual(['2x2', '4x2']);
  });

  it('shows no picker for a widget with a single allowed size, and shows a withdrawn-only widget at the smallest allowed size', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget({ sizes: ['1x1'], defaultSize: '1x1' })]);
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('preview')).toHaveTextContent('local.wingman.weather 2x2'));
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });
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
    const exchanges = [authored('e1', 'create_widget', { id: 'weather' }), authored('e2', 'create_widget', { id: 'cpu' })];
    render(<Harness exchanges={exchanges} />);
    await waitFor(() => expect(screen.getByTestId('preview')).toHaveTextContent('local.wingman.cpu 2x2 max=184'));
    const entries = screen.getAllByRole('button', { pressed: undefined }).filter(b => b.hasAttribute('aria-pressed'));
    expect(entries.map(b => b.textContent)).toEqual(['CPU', 'Weatherwingman.widgets.waiting']);
    expect(entries[0]).toHaveAttribute('aria-pressed', 'true');
    expect(probe.current?.exchangeIdFor('local.wingman.cpu')).toBe('e2');
    expect(probe.current?.changing?.id).toBe('local.wingman.cpu');
  });

  it('previews the picked widget and targets changes at it, until + clears the selection', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget(), cpu]);
    render(<Harness />);
    await screen.findByText('Weather');
    fireEvent.click(screen.getByRole('button', { name: /^CPU/ }));
    expect(onSelect).toHaveBeenCalledWith('local.wingman.cpu');
    expect(screen.getByTestId('preview')).toHaveTextContent('local.wingman.cpu');
    fireEvent.click(screen.getByRole('button', { name: 'wingman.widgets.createNew' }));
    expect(probe.current?.changing).toBeNull();
    expect(probe.current?.selected).toBeNull();
    expect(screen.queryByTestId('preview')).toBeNull();
    expect(screen.getByRole('region', { name: 'wingman.widgets.preview.empty' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Weather/ }));
    expect(probe.current?.changing?.id).toBe('local.wingman.weather');
    expect(screen.getByTestId('preview')).toHaveTextContent('local.wingman.weather');
  });

  it('has only the + and the list in the right column: no description, no suggestions', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget()]);
    const { container } = render(<Harness />);
    await screen.findByText('Weather');
    expect(screen.queryByText('wingman.widgets.description')).toBeNull();
    expect(container.querySelector('[role="group"]')).toBeNull();
    expect(screen.queryByText(/wingman\.widgets\.example/)).toBeNull();
  });

  it('renders no description, even for a widget whose stored data still has one', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([{ ...widget(), description: 'live animated chart for any sensor' } as WingmanWidget]);
    const { container } = render(<Harness />);
    await screen.findByText('Weather');
    expect(container.textContent).not.toContain('live animated chart');
  });

  describe('rename', () => {
    async function openRename(list: WingmanWidget[] = [widget(), cpu]) {
      vi.mocked(fetchWingmanWidgets).mockResolvedValue(list);
      render(<Harness />);
      await screen.findByText('Weather');
      fireEvent.click(screen.getByRole('button', { name: 'wingman.widgets.rename' }));
      return screen.getByRole('textbox');
    }
    const confirm = () => screen.getAllByRole('button', { name: 'wingman.widgets.rename' }).at(-1)!;

    it.each([
      ['another Wingman widget, any case and padding', '  cpu '],
      ['a built-in widget', 'CLOCK'],
      ['a built-in widget name in the current UI language', 'uhr'],
    ])('blocks a name that is taken by %s, with an inline error and no request', async (_label, typed) => {
      const input = await openRename();
      fireEvent.change(input, { target: { value: typed } });
      fireEvent.click(confirm());
      expect(await screen.findByText('wingman.widgets.rename.taken')).toBeInTheDocument();
      expect(renameWingmanWidget).not.toHaveBeenCalled();
    });

    it('does not block a name that only another locale gives a built-in widget', async () => {
      vi.mocked(renameWingmanWidget).mockResolvedValue({ kind: 'ok' });
      const input = await openRename();
      fireEvent.change(input, { target: { value: 'Horloge' } });
      fireEvent.click(confirm());
      await waitFor(() => expect(renameWingmanWidget).toHaveBeenCalledExactlyOnceWith('local.wingman.weather', 'Horloge'));
    });

    it('blocks an empty name', async () => {
      const input = await openRename();
      fireEvent.change(input, { target: { value: '   ' } });
      fireEvent.click(confirm());
      expect(await screen.findByText('wingman.widgets.rename.empty')).toBeInTheDocument();
      expect(renameWingmanWidget).not.toHaveBeenCalled();
    });

    it('allows the widget\'s own name with a case change, and sends the trimmed name', async () => {
      vi.mocked(renameWingmanWidget).mockResolvedValue({ kind: 'ok' });
      const input = await openRename();
      fireEvent.change(input, { target: { value: ' WEATHER ' } });
      fireEvent.click(confirm());
      await waitFor(() => expect(renameWingmanWidget).toHaveBeenCalledExactlyOnceWith('local.wingman.weather', 'WEATHER'));
      await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
    });

    it('shows the service refusal inline and keeps the prompt open', async () => {
      vi.mocked(renameWingmanWidget).mockResolvedValue({ kind: 'taken' });
      const input = await openRename();
      fireEvent.change(input, { target: { value: 'Forecast' } });
      fireEvent.click(confirm());
      expect(await screen.findByText('wingman.widgets.rename.taken')).toBeInTheDocument();
      expect(screen.getByRole('textbox')).toBeInTheDocument();
    });
  });

  it('takes the selection when a widget is created or changed, and refreshes the registry when apps change', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget()]);
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('preview')).toHaveTextContent('local.wingman.weather'));
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget(), cpu]);
    await act(async () => { topics.handlers.get('wingman/widgets')?.({ revision: 1, kind: 'created', appId: 'local.wingman.cpu' }); });
    await waitFor(() => expect(screen.getByTestId('preview')).toHaveTextContent('local.wingman.cpu'));
    const before = registry.reload.mock.calls.length;
    await act(async () => { topics.handlers.get('apps/changed')?.({}); });
    expect(registry.reload.mock.calls.length).toBe(before + 1);
    expect(screen.getByTestId('preview')).toHaveTextContent('local.wingman.cpu');
  });

  it('refreshes the registry when an approval lands, so the preview restarts with the new grants', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget()]);
    render(<Harness />);
    await screen.findByText('Weather');
    const before = registry.reload.mock.calls.length;
    await act(async () => { topics.handlers.get('wingman/widgets')?.({ revision: 2, kind: 'approval', appId: 'local.wingman.weather' }); });
    expect(registry.reload.mock.calls.length).toBe(before + 1);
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
    expect(approveWingmanWidget).toHaveBeenCalledWith('local.wingman.weather', { hosts: ['api.open-meteo.com'] });
    await waitFor(() => expect(screen.queryByText(/approvalTitle/)).toBeNull());
  });

  it('restarts the selected preview when an approval lands, from the real widget approvals', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget()]);
    vi.mocked(approveWingmanWidget).mockResolvedValue(approvedAll);
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('preview')).toHaveTextContent(/grants=$/));
    fireEvent.click((await screen.findAllByRole('button', { name: 'wingman.widgets.approveAll' }))[0]);
    await waitFor(() => expect(screen.getByTestId('preview')).toHaveTextContent('grants=api.open-meteo.com'));
  });

  it('says plainly that a widget which can read the PC identity could send it to an approved host', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget({ readsPcIdentity: true })]);
    render(<Harness />);
    // Once above the preview with the approval, once in the widget's own entry.
    await waitFor(() => expect(screen.getAllByText('wingman.widgets.identityWarning')).toHaveLength(2));
  });

  it('shows no identity warning for a widget that cannot read it', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget()]);
    render(<Harness />);
    await screen.findAllByText('api.open-meteo.com');
    expect(screen.queryByText('wingman.widgets.identityWarning')).toBeNull();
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

  it('hands the selected widget to the screen picker from its Add button', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue([widget()]);
    render(<Harness />);
    fireEvent.click(await screen.findByRole('button', { name: 'store.place.add' }));
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ id: 'local.wingman.weather', defaultSize: '4x2' }));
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
