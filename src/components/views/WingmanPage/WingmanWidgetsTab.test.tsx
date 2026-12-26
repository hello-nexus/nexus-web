import { useEffect } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
  deleteWingmanWidget: vi.fn(),
  undoWingmanWidget: vi.fn(),
  renameWingmanWidget: vi.fn(),
  fetchWingmanWidgetUsage: vi.fn(),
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
// The shared Add a widget catalog is covered by its own suite; this stands in for its tiles, selection and slots.
vi.mock('../../../panel/editor/PanelWidgetCatalog', () => ({
  PanelWidgetCatalog: ({ collection, selectedWidgetType, onAdd }: {
    collection: {
      items: { type: string; name: string; badge?: string }[];
      emptyLabel: string;
      onCreate: () => void;
      createLabel: string;
      selection?: React.ReactNode;
      onRename?: (type: string) => void;
      renameAriaLabel?: string;
      onDelete?: (type: string) => void;
      deleteAriaLabel?: string;
    };
    selectedWidgetType?: string;
    onAdd: (type: string, size: string) => void;
  }) => (
    <div data-testid="catalog">
      <button type="button" onClick={collection.onCreate}>{collection.createLabel}</button>
      {collection.selection}
      {collection.items.length === 0 && <span>{collection.emptyLabel}</span>}
      {collection.items.map(item => (
        <div key={item.type} data-tile={item.type}>
          <button type="button" aria-pressed={selectedWidgetType === item.type} onClick={() => onAdd(item.type, '2x2')}>{item.name}{item.badge && <span data-testid="badge">{item.badge}</span>}</button>
          {collection.onRename && <button type="button" aria-label={collection.renameAriaLabel ?? 'rename'} onClick={() => collection.onRename!(item.type)} />}
          {collection.onDelete && <button type="button" aria-label={collection.deleteAriaLabel ?? 'delete'} onClick={() => collection.onDelete!(item.type)} />}
        </div>
      ))}
    </div>
  ),
}));
vi.mock('../../../hooks/useUiSettings', () => ({ useUiSettings: () => ({ settings: { accentColor: '' } }) }));
vi.mock('../../../panel/theme/panelTheme', () => ({ buildEmbeddedPanelThemeVars: () => ({}), useDocumentResolvedThemeMode: () => 'dark' }));
vi.mock('./WingmanWidgetPreview', () => ({
  WingmanWidgetPreview: ({ appId, size, maxHeight, grantsKey }: { appId: string; size: string; maxHeight: number; grantsKey: string }) => (
    <div data-testid="preview">{`${appId} ${size} max=${maxHeight} grants=${grantsKey}`}</div>
  ),
}));

import {
  approveWingmanWidget, deleteWingmanWidget, fetchWingmanWidgets, fetchWingmanWidgetUsage, renameWingmanWidget, undoWingmanWidget, type WingmanWidget,
} from '../../../api/wingmanWidgets';
import { CHAT_MIN_HEIGHT } from './widgetsWorkspace';
import { useWidgetsWorkspace, WingmanPreviewAddButton, WingmanPreviewSizeChips, WingmanWidgetsList, WingmanWidgetsPreviewPane } from './WingmanWidgetsTab';

function widget(over: Partial<WingmanWidget> = {}): WingmanWidget {
  return {
    id: 'local.wingman.weather', name: 'Weather', version: '1.0.0', revision: 'rev-1',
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

const probe: { current: ReturnType<typeof useWidgetsWorkspace> | null } = { current: null };
const onSelect = vi.fn();
const onAdd = vi.fn();

function Harness() {
  const workspace = useWidgetsWorkspace(true);
  useEffect(() => { probe.current = workspace; });
  return (
    <div ref={workspace.columnRef}>
      <div data-testid="preview-add"><WingmanPreviewAddButton workspace={workspace} onAdd={onAdd} /></div>
      <div data-testid="chips"><WingmanPreviewSizeChips workspace={workspace} /></div>
      <div ref={workspace.previewBlockRef} data-preview-block>
        <WingmanWidgetsPreviewPane workspace={workspace} />
      </div>
      <WingmanWidgetsList workspace={workspace} onSelect={(id) => { onSelect(id); workspace.select(id); }} onNew={workspace.startNew} />
    </div>
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  prefs.layout = null;
  registry.reload.mockResolvedValue(true);
  topics.handlers.clear();
  probe.current = null;
});

// The column and the preview section are measured, not the window: a test sets the column's height, and the section is
// its stage plus a fixed title row plus the approval notice when one shows.
const column = vi.hoisted(() => ({ height: 0, observers: new Set<() => void>() }));
const TITLE_ROW = 110;
const NOTICE = 60;

describe('preview size and layout', () => {
  // jsdom has no layout: these getters stand in for it, and the originals come back afterwards.
  const saved = {
    clientHeight: Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight'),
    offsetHeight: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight'),
  };
  beforeEach(() => {
    column.observers.clear();
    vi.stubGlobal('ResizeObserver', class {
      private readonly cb: () => void;
      constructor(cb: () => void) { this.cb = cb; }
      observe() { column.observers.add(this.cb); }
      disconnect() { column.observers.delete(this.cb); }
    });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => column.height });
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get(this: HTMLElement) {
        if (this.hasAttribute('data-preview-stage')) return Number.parseInt(this.style.height, 10) || 0;
        if (this.hasAttribute('data-preview-block')) {
          const stage = this.querySelector<HTMLElement>('[data-preview-stage]');
          const notice = this.textContent?.includes('wingman.widgets.approvalTitle') ? NOTICE : 0;
          return (stage ? Number.parseInt(stage.style.height, 10) || 0 : 0) + TITLE_ROW + notice;
        }
        return 0;
      },
    });
  });
  afterEach(() => {
    delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight;
    if (saved.clientHeight) Object.defineProperty(Element.prototype, 'clientHeight', saved.clientHeight);
    if (saved.offsetHeight) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', saved.offsetHeight);
    else delete (HTMLElement.prototype as { offsetHeight?: number }).offsetHeight;
    column.height = 0;
    vi.unstubAllGlobals();
  });
  // The browser reports a resize when the section's content changes; jsdom has no layout, so the test does.
  const resized = () => act(() => { column.observers.forEach(cb => cb()); });

  const big = widget({ id: 'local.wingman.big', name: 'Big', sizes: ['2x2', '4x2', '4x4'], defaultSize: '2x2', pending: { hosts: [] } });
  const stageHeight = () => Number.parseInt((screen.getByRole('region', { name: /wingman\.widgets\.preview\.label/ }) as HTMLElement).style.height, 10);
  // What the chat has left of the column, from the heights the DOM carries.
  const pick = (size: string) => fireEvent.click(within(screen.getByRole('radiogroup', { name: 'wingman.widgets.preview.size' })).getByRole('radio', { name: size }));
  const blockHeight = () => (document.querySelector('[data-preview-block]') as HTMLElement).offsetHeight;

  it('makes the preview taller at 4x4 (square, true aspect) and leaves the chat less; 2x2 and 4x2 keep their own heights', async () => {
    column.height = 1200;
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [big] });
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('preview')).toHaveTextContent('local.wingman.big 2x2 max=186'));
    const small = { stage: stageHeight(), chat: column.height - blockHeight() };

    pick('4x2');
    expect(screen.getByTestId('preview')).toHaveTextContent('local.wingman.big 4x2 max=186');
    expect(stageHeight()).toBe(small.stage);

    pick('4x4');
    expect(screen.getByTestId('preview')).toHaveTextContent('local.wingman.big 4x4 max=378');
    expect(stageHeight()).toBe(378);
    expect(stageHeight()).toBeGreaterThan(small.stage);
    expect(column.height - blockHeight()).toBeLessThan(small.chat);
  });

  it('caps the preview in a short column and keeps the chat at its minimum', async () => {
    column.height = 560;
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [big] });
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('preview')).toBeInTheDocument());
    pick('4x4');
    expect(stageHeight()).toBeLessThan(378);
    expect(stageHeight()).toBeGreaterThanOrEqual(120);
    expect(column.height - blockHeight()).toBeGreaterThanOrEqual(CHAT_MIN_HEIGHT);
  });

  it('counts the pending-approval notice in what the preview section takes, so the chat still keeps its minimum', async () => {
    column.height = 600;
    const withNotice = widget({ id: 'local.wingman.big', name: 'Big', sizes: ['2x2', '4x2', '4x4'], defaultSize: '2x2' });
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [withNotice] });
    render(<Harness />);
    await waitFor(() => expect(screen.getByText(/wingman\.widgets\.approvalTitle/)).toBeInTheDocument());
    resized();
    pick('4x4');
    resized();
    // The notice's height comes off the stage, so the chat keeps its minimum.
    expect(stageHeight()).toBe(Math.max(120, 600 - (TITLE_ROW + NOTICE) - CHAT_MIN_HEIGHT));
    expect(column.height - blockHeight()).toBeGreaterThanOrEqual(CHAT_MIN_HEIGHT);
  });

  it('puts the size chips in the section header slot, not in the preview pane', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [big] });
    render(<Harness />);
    const chips = await screen.findByTestId('chips');
    expect(within(chips).getAllByRole('radio').map(r => r.textContent)).toEqual(['2x2', '4x2', '4x4']);
    expect(within(screen.getByRole('region', { name: /wingman\.widgets\.preview\.label/ })).queryByRole('radiogroup')).toBeNull();
  });
});

describe('preview size picker', () => {
  it('switches the preview between the declared sizes, starting at the default size when the widget is not placed', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [widget()] });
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
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [widget()] });
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('preview')).toHaveTextContent('local.wingman.weather 2x2'));
  });

  it('never offers or previews a single-cell size, even for a widget made when it was allowed', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [widget({ sizes: ['1x1', '2x2', '4x2'], defaultSize: '1x1' })] });
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('preview')).toHaveTextContent('local.wingman.weather 2x2'));
    const group = screen.getByRole('radiogroup', { name: 'wingman.widgets.preview.size' });
    expect(within(group).getAllByRole('radio').map(r => r.textContent)).toEqual(['2x2', '4x2']);
  });

  it('shows no picker for a widget with a single allowed size, and shows a withdrawn-only widget at the smallest allowed size', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [widget({ sizes: ['1x1'], defaultSize: '1x1' })] });
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('preview')).toHaveTextContent('local.wingman.weather 2x2'));
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });
});

describe('widget list rows', () => {
  it('marks only the selected widget as selected in the shared catalog', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [cpu, widget()] });
    render(<Harness />);
    await screen.findByText('Weather');
    expect(screen.getByRole('button', { name: 'CPU' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /^Weather/ })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByRole('button', { name: /^Weather/ }));
    expect(screen.getByRole('button', { name: /^Weather/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'CPU' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('hands the catalog every widget in the service order, with a waiting note on the ones whose access is pending', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [cpu, widget()] });
    render(<Harness />);
    await screen.findByText('Weather');
    expect(screen.getByRole('button', { name: 'CPU' })).toBeInTheDocument();
    expect(screen.getAllByTestId('badge').map(b => b.textContent)).toEqual(['wingman.widgets.waiting']);
    expect(screen.getByTestId('badge').closest('button')).toHaveTextContent(/^Weather/);
  });

  it('puts the one create control in the catalog, and nowhere else', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [cpu] });
    render(<Harness />);
    await screen.findByText('CPU');
    expect(screen.getAllByRole('button', { name: 'wingman.widgets.createNew' })).toHaveLength(1);
  });

  it('wires Rename and Delete as per-thumbnail hover actions and removes them from the selection row', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [cpu, widget()] });
    render(<Harness />);
    await screen.findByText('Weather');
    // Both tiles carry their own Rename and Delete buttons, not the selection row.
    expect(screen.getAllByRole('button', { name: 'wingman.widgets.rename' })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'wingman.widgets.delete' })).toHaveLength(2);
    // CPU has no pending access, so the selection slot is omitted until a widget with pending access is picked.
    expect(document.querySelector('[data-widget-id]')).toBeNull();
    // + Add lives in the Preview header slot, not inside the catalog.
    expect(within(screen.getByTestId('catalog')).queryByRole('button', { name: 'store.place.add' })).toBeNull();
    expect(within(screen.getByTestId('preview-add')).getByRole('button', { name: 'store.place.add' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Weather/ }));
    expect((document.querySelector('[data-widget-id]') as HTMLElement).dataset.widgetId).toBe('local.wingman.weather');
  });
});

describe('widgets workspace', () => {
  it('shows a sized empty preview and an empty list when Wingman has made nothing', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [] });
    render(<Harness />);
    expect(await screen.findByText('wingman.widgets.list.empty')).toBeInTheDocument();
    const stage = screen.getByRole('region', { name: 'wingman.widgets.preview.empty' });
    expect(stage).toHaveStyle({ height: '186px' });
    expect(screen.queryByTestId('preview')).toBeNull();
    expect(probe.current?.changing).toBeNull();
  });

  it('selects the first widget by default, lists them in service order, and previews it at its default size', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [cpu, widget()] });
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('preview')).toHaveTextContent('local.wingman.cpu 2x2 max=186'));
    const entries = screen.getAllByRole('button', { pressed: undefined }).filter(b => b.hasAttribute('aria-pressed'));
    expect(entries.map(b => b.textContent)).toEqual(['CPU', 'Weatherwingman.widgets.waiting']);
    expect(entries[0]).toHaveAttribute('aria-pressed', 'true');
    expect(probe.current?.changing?.id).toBe('local.wingman.cpu');
  });

  it('previews the picked widget and targets changes at it, until + clears the selection', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [widget(), cpu] });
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
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [widget()] });
    const { container } = render(<Harness />);
    await screen.findByText('Weather');
    expect(screen.queryByText('wingman.widgets.description')).toBeNull();
    expect(container.querySelector('[role="group"]')).toBeNull();
    expect(screen.queryByText(/wingman\.widgets\.example/)).toBeNull();
  });

  it('renders no description, even for a widget whose stored data still has one', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [{ ...widget(), description: 'live animated chart for any sensor' } as WingmanWidget] });
    const { container } = render(<Harness />);
    await screen.findByText('Weather');
    expect(container.textContent).not.toContain('live animated chart');
  });

  describe('rename', () => {
    async function openRename(list: WingmanWidget[] = [widget(), cpu]) {
      vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: list });
      render(<Harness />);
      await screen.findByText('Weather');
      const tile = document.querySelector('[data-tile="app:local.wingman.weather"]') as HTMLElement;
      fireEvent.click(within(tile).getByRole('button', { name: 'wingman.widgets.rename' }));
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

    it('allows renaming an unselected widget directly from its thumbnail without changing selection', async () => {
      vi.mocked(renameWingmanWidget).mockResolvedValue({ kind: 'ok' });
      vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [widget(), cpu] });
      render(<Harness />);
      await screen.findByText('Weather');
      expect(probe.current?.selected?.id).toBe('local.wingman.weather');
      const cpuTile = document.querySelector('[data-tile="app:local.wingman.cpu"]') as HTMLElement;
      fireEvent.click(within(cpuTile).getByRole('button', { name: 'wingman.widgets.rename' }));
      const input = screen.getByRole('textbox');
      fireEvent.change(input, { target: { value: 'Processor' } });
      fireEvent.click(confirm());
      await waitFor(() => expect(renameWingmanWidget).toHaveBeenCalledExactlyOnceWith('local.wingman.cpu', 'Processor'));
      expect(probe.current?.selected?.id).toBe('local.wingman.weather');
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
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [widget()] });
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('preview')).toHaveTextContent('local.wingman.weather'));
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [widget(), cpu] });
    await act(async () => { topics.handlers.get('wingman/widgets')?.({ revision: 1, kind: 'created', appId: 'local.wingman.cpu' }); });
    await waitFor(() => expect(screen.getByTestId('preview')).toHaveTextContent('local.wingman.cpu'));
    const before = registry.reload.mock.calls.length;
    await act(async () => { topics.handlers.get('apps/changed')?.({}); });
    expect(registry.reload.mock.calls.length).toBe(before + 1);
    expect(screen.getByTestId('preview')).toHaveTextContent('local.wingman.cpu');
  });

  it('refreshes the registry when an approval lands, so the preview restarts with the new grants', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [widget()] });
    render(<Harness />);
    await screen.findByText('Weather');
    const before = registry.reload.mock.calls.length;
    await act(async () => { topics.handlers.get('wingman/widgets')?.({ revision: 2, kind: 'approval', appId: 'local.wingman.weather' }); });
    expect(registry.reload.mock.calls.length).toBe(before + 1);
  });

  it('shows the selected widget pending approval above its preview and approves it there', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [widget()] });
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
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [widget()] });
    vi.mocked(approveWingmanWidget).mockResolvedValue(approvedAll);
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('preview')).toHaveTextContent(/grants=$/));
    fireEvent.click((await screen.findAllByRole('button', { name: 'wingman.widgets.approveAll' }))[0]);
    await waitFor(() => expect(screen.getByTestId('preview')).toHaveTextContent('grants=api.open-meteo.com'));
  });

  it('says plainly that a widget which can read the PC identity could send it to an approved host', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [widget({ readsPcIdentity: true })] });
    render(<Harness />);
    // Once above the preview with the approval, once in the widget's own entry.
    await waitFor(() => expect(screen.getAllByText('wingman.widgets.identityWarning')).toHaveLength(2));
  });

  it('shows no identity warning for a widget that cannot read it', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [widget()] });
    render(<Harness />);
    await screen.findAllByText('api.open-meteo.com');
    expect(screen.queryByText('wingman.widgets.identityWarning')).toBeNull();
  });

  it('approves a single entry from the selected list entry, and the approved host leaves the list for good', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [widget()] });
    vi.mocked(approveWingmanWidget).mockResolvedValue(approvedAll);
    render(<Harness />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'wingman.widgets.approve' }))[0]);
    expect(approveWingmanWidget).toHaveBeenCalledWith('local.wingman.weather', { hosts: ['api.open-meteo.com'] });
    await waitFor(() => expect(screen.queryByText('api.open-meteo.com')).toBeNull());
    expect(screen.queryByRole('button', { name: 'wingman.widgets.approve' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'wingman.widgets.revoke' })).toBeNull();
    expect(screen.queryByText('wingman.widgets.allowed')).toBeNull();
  });

  it('drops the identity warning once nothing is left to approve', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [widget({ readsPcIdentity: true, approved: { hosts: ['api.open-meteo.com'] }, pending: { hosts: [] } })] });
    render(<Harness />);
    await screen.findByRole('region', { name: 'wingman.widgets.preview.label name=Weather' });
    expect(screen.queryByText('wingman.widgets.identityWarning')).toBeNull();
    expect(screen.queryByText('api.open-meteo.com')).toBeNull();
  });

  it('hands the selected widget to the screen picker from the Preview header Add button, and hides Add with no selection', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [widget()] });
    render(<Harness />);
    fireEvent.click(await screen.findByRole('button', { name: 'store.place.add' }));
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ id: 'local.wingman.weather', defaultSize: '4x2' }));
    fireEvent.click(screen.getByRole('button', { name: 'wingman.widgets.createNew' }));
    expect(screen.queryByRole('button', { name: 'store.place.add' })).toBeNull();
  });

  it('undo edits only the selected widget and revision', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [cpu, widget({ canUndo: true })] });
    vi.mocked(undoWingmanWidget).mockResolvedValue({ error: false, msg: '' });
    render(<Harness />);
    await screen.findByTestId('preview');
    expect(screen.queryByRole('button', { name: 'wingman.widgets.undo' })).toBeNull();
    act(() => { probe.current!.select('local.wingman.weather'); });
    fireEvent.click(await screen.findByRole('button', { name: 'wingman.widgets.undo' }));
    await waitFor(() => expect(undoWingmanWidget).toHaveBeenCalledWith('local.wingman.weather', 'rev-1'));
  });

  it('offers Undo for a model-confirmed deletion even in an empty catalog', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [], lastDeleted: { id: cpu.id, revision: 'gone', name: cpu.name } });
    vi.mocked(undoWingmanWidget).mockResolvedValue({ error: false, msg: '' });
    render(<Harness />);
    fireEvent.click(await screen.findByRole('button', { name: 'wingman.widgets.undoDelete name=CPU' }));
    await waitFor(() => expect(undoWingmanWidget).toHaveBeenCalledWith(cpu.id, 'gone'));
  });

  it('confirms before deleting and drops the widget from the list and preview', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [widget()] });
    vi.mocked(deleteWingmanWidget).mockResolvedValue({ error: false, msg: '' });
    render(<Harness />);
    vi.mocked(fetchWingmanWidgetUsage).mockResolvedValue([]);
    fireEvent.click(await screen.findByRole('button', { name: 'wingman.widgets.delete' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(fetchWingmanWidgetUsage).toHaveBeenCalledWith('local.wingman.weather');
    expect(within(dialog).getByText('wingman.widgets.deleteUnused')).toBeInTheDocument();
    expect(deleteWingmanWidget).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'wingman.widgets.delete' }));
    await waitFor(() => expect(deleteWingmanWidget).toHaveBeenCalledWith('local.wingman.weather', 'rev-1'));
    await waitFor(() => expect(screen.queryByTestId('preview')).toBeNull());
    expect(screen.getByText('wingman.widgets.list.empty')).toBeInTheDocument();
    vi.mocked(undoWingmanWidget).mockResolvedValue({ error: false, msg: '' });
    fireEvent.click(screen.getByRole('button', { name: 'wingman.widgets.undoDelete name=Weather' }));
    await waitFor(() => expect(undoWingmanWidget).toHaveBeenCalledWith('local.wingman.weather', 'rev-1'));
    expect(await screen.findByTestId('preview')).toBeInTheDocument();
  });

  it('names every screen the widget is on before deleting it', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [widget()] });
    vi.mocked(fetchWingmanWidgetUsage).mockResolvedValue([
      { surface: 'dashboard', name: '', presetOnly: false },
      { surface: 'panel', name: 'Y70 Touch', presetOnly: false },
      { surface: 'panel', name: 'Q60', presetOnly: true },
      { surface: 'panel', name: '', presetOnly: false },
    ]);
    render(<Harness />);
    fireEvent.click(await screen.findByRole('button', { name: 'wingman.widgets.delete' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('wingman.widgets.deleteInUse')).toBeInTheDocument();
    expect(within(dialog).getAllByRole('listitem').map(li => li.textContent)).toEqual([
      'gallery.page.usage.dashboard', 'Y70 Touch', 'wingman.widgets.deletePreset name=Q60', 'gallery.page.usage.panel',
    ]);
  });

  it('never says a widget is unused when the lookup failed', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [widget()] });
    vi.mocked(fetchWingmanWidgetUsage).mockResolvedValue(null);
    render(<Harness />);
    fireEvent.click(await screen.findByRole('button', { name: 'wingman.widgets.delete' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('wingman.widgets.deleteMessage')).toBeInTheDocument();
    expect(within(dialog).queryByText('wingman.widgets.deleteUnused')).toBeNull();
  });

  it('reloads the marketplace registry on mount so the preview follows the widget', async () => {
    vi.mocked(fetchWingmanWidgets).mockResolvedValue({ widgets: [] });
    render(<Harness />);
    await waitFor(() => expect(registry.reload).toHaveBeenCalledTimes(1));
  });
});
