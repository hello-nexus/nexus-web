import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PanelLayout } from '../../../panel/types';

// Undo/redo of the panel page's edits: a layout edit (drag, resize, add,
// remove, page and widget settings all arrive through the same writer) and a
// theme edit, one entry each, never recording their own restore.

const fetchPanelDevicesMock = vi.fn();
const patchPanelDeviceMock = vi.fn();
// A stand-in for the service's record: a patch writes it, a read returns it.
const service = vi.hoisted(() => ({ layout: null as unknown, topic: null as ((raw: unknown) => void) | null }));
const themeApi = vi.hoisted(() => ({
  settled: { backgroundColor: '#000001' } as Record<string, unknown>,
  history: null as null | { beforePersist: (t: unknown, keys: string[]) => void; beforeTemplate: (s: unknown) => void; recordRead: (t: unknown, first: boolean) => void },
  restore: vi.fn(),
  restoreTemplate: vi.fn(),
  template: undefined as unknown,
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
  fetchPanelDevice: vi.fn(async () => ({ id: 'dev1', capabilities: { surface: 'y70', touch: true }, layout: service.layout })),
  fetchPanelDevices: (...a: unknown[]) => fetchPanelDevicesMock(...a),
  patchPanelDevice: (...a: unknown[]) => patchPanelDeviceMock(...a),
}));
vi.mock('../../../hooks/useMultiplexSocket', () => ({
  useTopicCallback: (topic: string, _on: boolean, cb: (raw: unknown) => void) => { if (topic === 'panel/device') service.topic = cb; },
  useMultiplex: () => ({ connected: true }),
}));
vi.mock('../../../panel/engine/panelSync', () => ({
  broadcastLayoutChanged: vi.fn(),
}));
vi.mock('../../../panel/theme/panelTheme', () => ({
  usePanelTheme: (_r: unknown, _d: unknown, _e: unknown, _p: unknown, history: typeof themeApi.history) => {
    themeApi.history = history;
    return {
      getSettledTheme: () => themeApi.settled,
      restoreTheme: themeApi.restore,
      restoreTemplate: themeApi.restoreTemplate,
      getTemplateState: () => themeApi.template,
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
  keepsFreeformSpan: () => false,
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
  service.layout = layoutOf(widget('a', 0));
  patchPanelDeviceMock.mockReset().mockImplementation(async (_id: string, patch: { layout?: PanelLayout }) => {
    if (patch.layout) service.layout = patch.layout;
    return { id: 'dev1', layout: service.layout };
  });
  themeApi.restore.mockReset();
  themeApi.restoreTemplate.mockReset();
  themeApi.template = undefined;
  themeApi.settled = { backgroundColor: '#000001' };
  fetchPanelDevicesMock.mockReset().mockImplementation(async () => ({
    devices: [{ id: 'dev1', capabilities: { surface: 'y70', touch: true }, layout: service.layout, reserveMonitor: true }],
  }));
});

afterEach(() => vi.restoreAllMocks());

describe('PanelDevicePage edit history', () => {
  async function mount() {
    const view = render(<PanelDevicePage device={{ ...DEVICE, id: `dev-${Math.random()}` }} />);
    await waitFor(() => screen.getByTestId('embed'));
    await waitFor(() => expect(screen.getByTestId('undo')).toBeTruthy());
    return view;
  }
  const press = async (init: KeyboardEventInit = {}, prevent = false) => {
    const e = new KeyboardEvent('keydown', { code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true, ...init });
    if (prevent) document.addEventListener('keydown', ev => ev.preventDefault(), { once: true });
    await act(async () => { document.body.dispatchEvent(e); });
  };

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

  it('makes quick edits of different things separate entries', async () => {
    await mount();
    await act(async () => {
      embed.onLayoutChange?.(layoutOf(widget('a', 0), widget('b', 2)));
      embed.onLayoutChange?.(layoutOf(widget('a', 2), widget('b', 0)));
      embed.onLayoutChange?.(layoutOf(widget('a', 2)));
    });
    await click('undo');
    expect(ids()).toBe('a@2,b@0');
    await click('undo');
    expect(ids()).toBe('a@0,b@2');
    await click('undo');
    expect(ids()).toBe('a@0');
  });

  it('folds the repeated saves of one widget setting into one entry', async () => {
    await mount();
    const withConfig = (v: number) => ({ ...layoutOf(widget('a', 0)), pages: [{ id: 'p1', widgets: [{ ...widget('a', 0), config: { v } }] }] });
    await act(async () => {
      embed.onLayoutChange?.(withConfig(1));
      embed.onLayoutChange?.(withConfig(2));
      embed.onLayoutChange?.(withConfig(3));
    });
    await click('undo');
    expect(screen.getByTestId('undo')).toBeDisabled();
  });

  it('records nothing for an echo or a page switch, and never records an undo', async () => {
    await mount();
    await edit(layoutOf(widget('a', 0)));
    await edit({ ...layoutOf(widget('a', 0)), activePageId: 'other' });
    expect(screen.getByTestId('undo')).toBeDisabled();
    await edit(layoutOf(widget('a', 0), widget('b', 2)));
    await click('undo');
    expect(screen.getByTestId('undo')).toBeDisabled();
    expect(screen.getByTestId('redo')).not.toBeDisabled();
  });

  it('does not count a playlist step as an edit', async () => {
    await mount();
    const stepped = (at: number) => ({ ...layoutOf(widget('a', 0)), widgetPlaylist: { enabled: true, interval: 15, shuffle: false, types: ['cooling'], order: ['cooling'], cursor: { type: 'cooling', at } } } as PanelLayout);
    await edit(stepped(1));
    await edit(stepped(2));
    await edit(stepped(3));
    // At most the entry that added the playlist, however many steps followed.
    await click('undo');
    expect(screen.getByTestId('undo')).toBeDisabled();
  });

  it('records a theme edit as its own entry, restores only the fields it wrote, and leaves the layout alone', async () => {
    await mount();
    await edit(layoutOf(widget('a', 0), widget('b', 2)));
    await act(async () => { themeApi.history?.beforePersist({ backgroundColor: '#000001' }, ['backgroundColor']); });
    themeApi.settled = { backgroundColor: '#000002' };
    await click('undo');
    expect(themeApi.restore).toHaveBeenCalledWith({ backgroundColor: '#000001' }, ['backgroundColor']);
    expect(ids()).toBe('a@0,b@2');
    await click('undo');
    expect(ids()).toBe('a@0');
  });

  it('records an edit of a global background preset slot and puts the slot back', async () => {
    await mount();
    await act(async () => { themeApi.history?.beforeTemplate({ effect: 'plasma', index: 1, state: { speed: 1 } }); });
    themeApi.template = { speed: 5 };
    await click('undo');
    expect(themeApi.restoreTemplate).toHaveBeenCalledWith({ effect: 'plasma', index: 1, state: { speed: 1 } });
    themeApi.template = { speed: 1 };
    await click('redo');
    expect(themeApi.restoreTemplate).toHaveBeenLastCalledWith({ effect: 'plasma', index: 1, state: { speed: 5 } });
  });

  it('ends the history when the layout is replaced from outside, but not for the echo of its own write', async () => {
    await mount();
    await edit(layoutOf(widget('a', 0), widget('b', 2)));
    await act(async () => { service.topic?.({ deviceId: 'dev1' }); });
    await waitFor(() => expect(patchPanelDeviceMock).toHaveBeenCalled());
    expect(screen.getByTestId('undo')).not.toBeDisabled();
    service.layout = layoutOf(widget('z', 4));
    await act(async () => { service.topic?.({ deviceId: 'dev1' }); });
    await waitFor(() => expect(screen.getByTestId('undo')).toBeDisabled());
  });

  it('leaves the key to a nested editor that took it, so one press undoes one thing', async () => {
    await mount();
    await edit(layoutOf(widget('a', 0), widget('b', 2)));
    await press({}, true);
    expect(ids()).toBe('a@0,b@2');
    await press();
    expect(ids()).toBe('a@0');
  });
});
