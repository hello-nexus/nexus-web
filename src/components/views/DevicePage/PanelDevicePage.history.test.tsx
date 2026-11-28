import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PanelLayout } from '../../../panel/types';

// Undo/redo of the panel page's edits: a layout edit (drag, resize, add,
// remove, page and widget settings all arrive through the same writer) and a
// theme edit, one entry each, never recording their own restore.

const fetchPanelDevicesMock = vi.fn();
const patchPanelDeviceMock = vi.fn();
const themeApi = vi.hoisted(() => ({
  settled: { backgroundColor: '#000001' } as Record<string, unknown>,
  onBeforePersist: null as ((t: unknown) => void) | null,
  restore: vi.fn(),
}));
const embed = vi.hoisted(() => ({ onLayoutChange: null as ((l: unknown) => void) | null }));

vi.mock('../../../api/service', () => ({
  fetchService: vi.fn().mockResolvedValue(null),
  postService: vi.fn().mockResolvedValue(null),
}));
vi.mock('../../../api/displays', () => ({
  demoteDisplayPanel: vi.fn().mockResolvedValue(null),
  fetchDisplays: vi.fn().mockResolvedValue({ displays: [] }),
  fetchDisplayTopology: vi.fn().mockResolvedValue(null),
  rotateDisplay: vi.fn().mockResolvedValue(null),
  setDisplayBrightness: vi.fn().mockResolvedValue(null),
}));
vi.mock('../../../api/profiles', () => ({
  fetchPreferences: vi.fn().mockResolvedValue({ panel: { autoLaunch: false, reserveMonitor: true } }),
  savePreferences: vi.fn().mockResolvedValue(null),
}));
vi.mock('./PanelPresetToolbar', () => ({
  PanelPresetToolbar: ({ history }: { history?: { canUndo: boolean; canRedo: boolean; onUndo: () => void; onRedo: () => void } }) => (
    <div>
      <button data-testid="undo" disabled={!history?.canUndo} onClick={history?.onUndo} />
      <button data-testid="redo" disabled={!history?.canRedo} onClick={history?.onRedo} />
    </div>
  ),
}));
vi.mock('../../../api/panel', () => ({
  fetchPanelDeviceWithStatus: vi.fn().mockResolvedValue({ found: false, status: 404 }),
  allocatePanelDevice: vi.fn().mockResolvedValue({ id: 'dev1' }),
  fetchPanelDevice: vi.fn().mockResolvedValue(null),
  fetchPanelDevices: (...a: unknown[]) => fetchPanelDevicesMock(...a),
  patchPanelDevice: (...a: unknown[]) => patchPanelDeviceMock(...a),
}));
vi.mock('../../../hooks/useMultiplexSocket', () => ({
  useTopicCallback: () => {},
  useMultiplex: () => ({ connected: true }),
}));
vi.mock('../../../panel/engine/panelSync', () => ({
  broadcastLayoutChanged: vi.fn(),
}));
vi.mock('../../../panel/theme/panelTheme', () => ({
  usePanelTheme: (_r: unknown, _d: unknown, _e: unknown, _p: unknown, onBeforePersist: (t: unknown) => void) => {
    themeApi.onBeforePersist = onBeforePersist;
    return {
      getSettledTheme: () => themeApi.settled,
      restoreTheme: themeApi.restore,
      theme: { themeSyncWithDesktop: false, themeMode: 'dark', appThemeMode: 'dark', appResolvedThemeMode: 'dark', gaugeGradient: [] },
    };
  },
  buildPanelThemeVars: () => ({}),
  panelAccentColor: () => '#2563eb',
  useResolvedPanelThemeMode: () => 'dark',
}));
vi.mock('../../../panel/editor/PanelWidgetCatalog', () => ({
  PanelWidgetCatalog: () => <div data-testid="catalog" />,
}));
vi.mock('../../../panel/editor/PanelThemeSettings', () => ({
  PanelThemeSettings: () => <div data-testid="theme" />,
}));
vi.mock('../../../panel/widgets/registry', () => ({
  lookupApp: (type: string) => ({
    meta: { type, i18nKey: 'k', sizes: ['2x2', '4x4'], defaultSize: '2x2', icon: () => null },
    Widget: () => <div />,
    Settings: () => <div />,
  }),
  sizesForSurface: () => ['2x2', '4x4'],
  appAvailableForSurface: () => true,
}));
vi.mock('./PanelEmbedFrame', () => ({
  PanelEmbedFrame: (props: { layout: PanelLayout; onLayoutChange: (l: PanelLayout) => void }) => {
    embed.onLayoutChange = props.onLayoutChange as (l: unknown) => void;
    return <div data-testid="embed" data-ids={props.layout.pages.map(p => p.widgets.map(w => `${w.id}@${w.col}`).join(',')).join('|')} />;
  },
}));

import { PanelDevicePage } from './PanelDevicePage';
import type { PanelDevice } from '../../../panel/device/panelDevices';

const widget = (id: string, col: number) => ({ id, type: 'cooling', size: '2x2', col, row: 0, config: {} });
const layoutOf = (...widgets: ReturnType<typeof widget>[]): PanelLayout => ({
  layoutSchemaVersion: 2,
  surface: 'y70',
  pages: [{ id: 'p1', widgets }],
});

const DEVICE: PanelDevice = {
  id: 'dev1',
  name: 'Y70',
  sourceId: 'y70',
  connectionKind: 'simulated',
  surfaceProfileKey: 'y70',
  runtimeSurface: 'y70',
  capabilities: { surface: 'y70', touch: true } as PanelDevice['capabilities'],
} as PanelDevice;

const ids = () => screen.getByTestId('embed').getAttribute('data-ids');
const edit = async (next: PanelLayout) => {
  await act(async () => { embed.onLayoutChange?.(next); });
  // Past the coalescing window so the next edit is its own entry.
  await act(async () => { await new Promise(r => setTimeout(r, 450)); });
};
const click = async (id: string) => { await act(async () => { fireEvent.click(screen.getByTestId(id)); }); };
const lastPatchedLayout = () => (patchPanelDeviceMock.mock.calls.at(-1)?.[1] as { layout: PanelLayout }).layout;

beforeEach(() => {
  localStorage.setItem('nexus_simulated_panel_records', JSON.stringify({ y70: 'dev1' }));
  patchPanelDeviceMock.mockReset().mockResolvedValue({ ok: true });
  themeApi.restore.mockReset();
  themeApi.settled = { backgroundColor: '#000001' };
  fetchPanelDevicesMock.mockReset().mockResolvedValue({
    devices: [{ id: 'dev1', capabilities: { surface: 'y70', touch: true }, layout: layoutOf(widget('a', 0)), reserveMonitor: true }],
  });
});

afterEach(() => vi.restoreAllMocks());

describe('PanelDevicePage edit history', () => {
  async function mount() {
    const view = render(<PanelDevicePage device={{ ...DEVICE, id: `dev-${Math.random()}` }} />);
    await waitFor(() => screen.getByTestId('embed'));
    await waitFor(() => expect(screen.getByTestId('undo')).toBeTruthy());
    return view;
  }

  it('records widget add, move and remove as separate entries and undoes them, writing each restore', async () => {
    await mount();
    expect(screen.getByTestId('undo')).toBeDisabled();
    await edit(layoutOf(widget('a', 0), widget('b', 2)));
    await edit(layoutOf(widget('a', 2), widget('b', 0)));
    await edit(layoutOf(widget('a', 2)));
    expect(ids()).toBe('a@2');

    await click('undo');
    expect(ids()).toBe('a@2,b@0');
    expect(lastPatchedLayout().pages[0].widgets).toHaveLength(2);
    await click('undo');
    expect(ids()).toBe('a@0,b@2');
    await click('undo');
    expect(ids()).toBe('a@0');
    expect(screen.getByTestId('undo')).toBeDisabled();

    await click('redo');
    expect(ids()).toBe('a@0,b@2');
  });

  it('records nothing for an echo that changes no content, and never records an undo', async () => {
    await mount();
    await edit(layoutOf(widget('a', 0)));
    expect(screen.getByTestId('undo')).toBeDisabled();
    await edit(layoutOf(widget('a', 0), widget('b', 2)));
    await click('undo');
    expect(screen.getByTestId('undo')).toBeDisabled();
    expect(screen.getByTestId('redo')).not.toBeDisabled();
  });

  it('folds writes inside one gesture into a single entry', async () => {
    await mount();
    await act(async () => {
      embed.onLayoutChange?.(layoutOf(widget('a', 1)));
      embed.onLayoutChange?.(layoutOf(widget('a', 2)));
      embed.onLayoutChange?.(layoutOf(widget('a', 3)));
    });
    await click('undo');
    expect(ids()).toBe('a@0');
    expect(screen.getByTestId('undo')).toBeDisabled();
  });

  it('records a theme edit and restores the theme it replaced', async () => {
    await mount();
    await act(async () => { themeApi.onBeforePersist?.({ backgroundColor: '#000001' }); });
    themeApi.settled = { backgroundColor: '#000002' };
    await click('undo');
    expect(themeApi.restore).toHaveBeenCalledWith({ backgroundColor: '#000001' });
  });
});
