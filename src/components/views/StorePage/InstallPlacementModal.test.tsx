import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Boxes } from 'lucide-react';
import { ToastProvider } from '../../common/Toast/Toast';
import type { PlacementPlan, PlacementTarget } from './installPlacement';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    language: 'en',
    t: (key: string, params?: Record<string, string | number>) => {
      let text = key;
      if (params) for (const [k, v] of Object.entries(params)) text += ` ${k}=${v}`;
      return text;
    },
  }),
}));

const fetchStoreApp = vi.fn();
// Per-test control of what the mocked screens say: which cannot take the widget, and which already show it.
const screens = vi.hoisted(() => ({ unplannable: new Set<string>(), holding: new Set<string>(), unreadable: new Set<string>(), noMeta: false, single: true }));

vi.mock('../../../api/store', () => ({
  fetchStoreApp: () => fetchStoreApp(),
}));

vi.mock('../../../panel/widgets/registry', () => ({
  lookupApp: (type: string) => (screens.noMeta ? undefined : { meta: { type, i18nKey: type === 'clock' ? 'Clock' : 'Fish', icon: Boxes, singleInstance: screens.single } }),
}));

const targets: PlacementTarget[] = [
  { key: 'dashboard', name: 'Apps dashboard', iconSrc: null, surface: 'desktop' },
  { key: 'panel-q60', name: 'Q60', iconSrc: '/q60.svg', surface: 'q60' },
];
const commitPlacement = vi.fn();

vi.mock('./installPlacement', () => ({
  DASHBOARD_TARGET_KEY: 'dashboard',
  placementTargets: () => targets,
  loadTarget: (target: PlacementTarget) => screens.unreadable.has(target.key) ? Promise.resolve(null) : Promise.resolve({
    layout: { layoutSchemaVersion: 1, surface: 'desktop', pages: screens.holding.has(target.key) ? [{ id: 'h', widgets: [{ type: 'app:local.wingman.cpu' }] }] : [] },
  }),
  holdsWidget: (layout: { pages: { widgets: { type: string }[] }[] }, type: string) => layout.pages.some(p => p.widgets.some(w => w.type === type)),
  planPlacement: (target: PlacementTarget): PlacementPlan | null => {
    if (screens.unplannable.has(target.key)) return null;
    const widget = { id: 'new', type: 'app:fish', size: target.surface === 'q60' ? '2x4' as const : '4x2' as const, col: 0, row: 0 };
    const page = { id: 'p', widgets: [widget] };
    return {
      target, widget, page,
      layout: { layoutSchemaVersion: 1, surface: target.surface, pages: [page] },
      capacity: target.surface === 'q60' ? { gridCols: 2, pageRows: 4 } : { gridCols: 6, pageRows: 4 },
      replaces: target.surface === 'q60' ? 'clock' : undefined,
      screen: target.surface === 'q60' ? { width: 720, height: 1280 } : undefined,
    };
  },
  commitPlacement: (...args: unknown[]) => commitPlacement(...args),
}));

const { InstallPlacementModal } = await import('./InstallPlacementModal');

function renderModal(onDone = vi.fn(), app = { id: 'com.example.fish', name: 'Fish' }) {
  render(
    <ToastProvider>
      <InstallPlacementModal
        app={app}
        iconSrc={null}
        devices={[]}
        dashboardColumns={6}
        onDone={onDone}
      />
    </ToastProvider>,
  );
  return onDone;
}

beforeEach(() => {
  screens.unplannable.clear();
  screens.holding.clear();
  screens.unreadable.clear();
  screens.noMeta = false;
  screens.single = true;
  commitPlacement.mockReset();
  commitPlacement.mockResolvedValue(true);
  fetchStoreApp.mockReset();
  fetchStoreApp.mockResolvedValue({ screenshots: ['/shot.png'] });
});

describe('InstallPlacementModal', () => {
  it('offers every target checked, names the one-widget screen it would replace, and counts the selection', async () => {
    renderModal();

    const cards = await screen.findAllByRole('checkbox');
    expect(cards.map(c => c.getAttribute('aria-checked'))).toEqual(['true', 'true']);
    expect(screen.getByText('store.place.replaces widget=Clock')).toBeInTheDocument();
    expect(screen.getByText('store.place.selected selected=2 total=2')).toBeInTheDocument();
    expect(screen.getByText('store.place.subtitle')).toBeInTheDocument();
  });

  it('adds only to the checked targets', async () => {
    const onDone = renderModal();

    fireEvent.click(await screen.findByRole('checkbox', { name: /Q60/ }));
    fireEvent.click(screen.getByRole('button', { name: /store\.place\.add/ }));

    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(commitPlacement).toHaveBeenCalledTimes(1);
    expect(commitPlacement.mock.calls[0][0]).toMatchObject({ key: 'dashboard' });
    expect(screen.getByText('store.place.added name=Fish places=Apps dashboard')).toBeInTheDocument();
  });

  it('turns Add off with nothing checked, and Skip closes without writing', async () => {
    const onDone = renderModal();

    for (const card of await screen.findAllByRole('checkbox')) fireEvent.click(card);
    expect(screen.getByRole('button', { name: /store\.place\.add/ })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'store.place.skip' }));
    expect(onDone).toHaveBeenCalled();
    expect(commitPlacement).not.toHaveBeenCalled();
  });

  it('closes rather than hang when the targets cannot be read', async () => {
    fetchStoreApp.mockRejectedValue(new SyntaxError('bad json'));
    const onDone = renderModal();

    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('names the targets a write failed for', async () => {
    commitPlacement.mockImplementation((target: PlacementTarget) => Promise.resolve(target.key === 'dashboard'));
    renderModal();

    fireEvent.click(await screen.findByRole('button', { name: /store\.place\.add/ }));

    expect(await screen.findByText('store.place.failed name=Fish places=Q60')).toBeInTheDocument();
  });

  it('places a widget Wingman made on the chosen screen without a store lookup, and skipping it toasts nothing', async () => {
    const onDone = renderModal(vi.fn(), { id: 'local.wingman.cpu', name: 'CPU' });

    fireEvent.click(await screen.findByRole('checkbox', { name: /Apps dashboard/ }));
    fireEvent.click(screen.getByRole('button', { name: /store\.place\.add/ }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(commitPlacement).toHaveBeenCalledTimes(1);
    expect(commitPlacement.mock.calls[0][0]).toMatchObject({ key: 'dashboard' });
    expect(commitPlacement.mock.calls[0][1]).toBe('app:local.wingman.cpu');
    expect(fetchStoreApp).not.toHaveBeenCalled();
  });

  it('skips a widget Wingman made without the installed toast', async () => {
    const onDone = renderModal(vi.fn(), { id: 'local.wingman.cpu', name: 'CPU' });

    fireEvent.click(await screen.findByRole('button', { name: 'store.place.skip' }));
    expect(onDone).toHaveBeenCalled();
    expect(screen.queryByText(/store\.place\.skipped/)).toBeNull();
  });

  it('pre-selects nothing for a widget Wingman made, so Add places only where the user chose', async () => {
    renderModal(vi.fn(), { id: 'local.wingman.cpu', name: 'CPU' });

    const cards = await screen.findAllByRole('checkbox');
    expect(cards.map(c => c.getAttribute('aria-checked'))).toEqual(['false', 'false']);
    expect(screen.getByText('store.place.subtitlePick')).toBeInTheDocument();
    expect(screen.queryByText('store.place.subtitle')).toBeNull();
    expect(screen.getByRole('button', { name: /store\.place\.add/ })).toBeDisabled();
  });

  it('lists a screen that already shows a widget that cannot be added twice, without offering it', async () => {
    screens.unplannable.add('dashboard');
    screens.holding.add('dashboard');
    renderModal(vi.fn(), { id: 'local.wingman.cpu', name: 'CPU' });

    expect(await screen.findAllByRole('checkbox')).toHaveLength(1);
    expect(screen.getByText('Apps dashboard')).toBeInTheDocument();
    expect(screen.getByText('store.place.alreadyAdded')).toBeInTheDocument();
  });

  it('says so, instead of closing, when an explicit Add has no screen to go to', async () => {
    screens.unplannable.add('dashboard');
    screens.unplannable.add('panel-q60');
    const onDone = renderModal(vi.fn(), { id: 'local.wingman.cpu', name: 'CPU' });

    expect(await screen.findByText('store.place.nowhere name=CPU')).toBeInTheDocument();
    expect(onDone).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'store.place.close' }));
    expect(onDone).toHaveBeenCalled();
  });

  it('says so when the widget is not known to the registry', async () => {
    screens.noMeta = true;
    renderModal(vi.fn(), { id: 'local.wingman.cpu', name: 'CPU' });
    expect(await screen.findByText('store.place.unknown name=CPU')).toBeInTheDocument();
  });

  it('says the screens could not be read, not that the widget does not fit', async () => {
    screens.unreadable.add('dashboard');
    screens.unreadable.add('panel-q60');
    renderModal(vi.fn(), { id: 'local.wingman.cpu', name: 'CPU' });
    expect(await screen.findByText('store.place.loadFailed name=CPU')).toBeInTheDocument();
  });

  it('does not call a full screen "already added" when the widget may be placed more than once', async () => {
    screens.single = false;
    screens.unplannable.add('dashboard');
    screens.unplannable.add('panel-q60');
    screens.holding.add('dashboard');
    renderModal(vi.fn(), { id: 'local.wingman.cpu', name: 'CPU' });
    expect(await screen.findByText('store.place.nowhere name=CPU')).toBeInTheDocument();
    expect(screen.queryByText('store.place.alreadyAdded')).toBeNull();
  });

  it('still closes silently for a Marketplace install with nowhere to go', async () => {
    screens.unplannable.add('dashboard');
    screens.unplannable.add('panel-q60');
    const onDone = renderModal();

    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(screen.queryByText(/store\.place\.nowhere/)).toBeNull();
  });
});
