import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const fetchPanelDevicesMock = vi.fn();
const fetchPanelStatusMock = vi.fn();

vi.mock('../../../api/service', () => ({
  fetchService: vi.fn().mockResolvedValue(null),
  postService: vi.fn().mockResolvedValue(null),
}));
vi.mock('../../../api/displays', () => ({
  demoteDisplayPanel: vi.fn().mockResolvedValue(null),
  fetchDisplays: vi.fn().mockResolvedValue({ displays: [] }),
  fetchDisplayTopology: vi.fn().mockResolvedValue({
    hostingSupported: false,
    rotationSupported: false,
    reserveSupported: false,
    positionsAvailable: false,
    revision: 1,
    displays: [],
    hint: '',
  }),
  fetchXeneonEdgeSettings: vi.fn().mockResolvedValue(null),
  rotateDisplay: vi.fn().mockResolvedValue(null),
  setDisplayBrightness: vi.fn().mockResolvedValue(null),
  setXeneonEdgeSettings: vi.fn().mockResolvedValue(null),
}));
vi.mock('../../../api/profiles', () => ({
  fetchPreferences: vi.fn().mockResolvedValue({ panel: { autoLaunch: false, reserveMonitor: true } }),
  savePreferences: vi.fn().mockResolvedValue(null),
}));
vi.mock('./PanelPresetToolbar', () => ({ PanelPresetToolbar: () => null }));
vi.mock('../../../api/panel', () => ({
  fetchPanelDeviceWithStatus: vi.fn().mockResolvedValue({ found: false, status: 404 }),
  allocatePanelDevice: vi.fn().mockResolvedValue({ id: 'rec1' }),
  fetchPanelDevice: vi.fn().mockResolvedValue(null),
  fetchPanelDevices: (...a: unknown[]) => fetchPanelDevicesMock(...a),
  patchPanelDevice: vi.fn().mockResolvedValue({ ok: true }),
  fetchPanelStatus: (...a: unknown[]) => fetchPanelStatusMock(...a),
}));
vi.mock('../../../hooks/useMultiplexSocket', () => ({
  useTopicCallback: () => {},
}));
vi.mock('../../../panel/engine/panelSync', () => ({
  broadcastLayoutChanged: vi.fn(),
}));
vi.mock('../../../panel/theme/panelTheme', () => ({
  usePanelTheme: () => ({
    theme: { themeSyncWithDesktop: false, themeMode: 'dark', appThemeMode: 'dark', appResolvedThemeMode: 'dark', gaugeGradient: [] },
    commitThemeSync: vi.fn(), commitThemeMode: vi.fn(), commitAccentSync: vi.fn(),
    previewAccent: vi.fn(), commitAccent: vi.fn(), previewBackground: vi.fn(),
    commitBackground: vi.fn(), commitBackgroundMode: vi.fn(), commitBackgroundEffect: vi.fn(),
    commitBackgroundTemplate: vi.fn(), previewBackgroundEffectState: vi.fn(), commitBackgroundEffectState: vi.fn(),
    previewBackgroundOpacity: vi.fn(), commitBackgroundOpacity: vi.fn(), previewWidgetOpacity: vi.fn(),
    commitWidgetOpacity: vi.fn(), commitWidgetLabels: vi.fn(), commitBackgroundFrost: vi.fn(),
  }),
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
    meta: { type, i18nKey: 'k', sizes: ['2x2'], defaultSize: '2x2', icon: () => null },
    Widget: () => <div data-testid="widget-preview" />,
    Settings: undefined,
  }),
  sizesForSurface: () => ['2x2'],
  appAvailableForSurface: () => true,
}));
vi.mock('./PanelEmbedFrame', () => ({
  PanelEmbedFrame: () => <div data-testid="embed" />,
}));

import { PanelDevicePage } from './PanelDevicePage';
import type { PanelDevice } from '../../../panel/device/panelDevices';

const DEVICE: PanelDevice = {
  id: 'lianli-galahad2-lcd',
  name: 'Lian Li Galahad II LCD',
  connectionKind: 'usb',
  surfaceProfileKey: 'lcd-round',
  runtimeSurface: 'lcd-round',
  panelRecordId: 'rec1',
  capabilities: {
    layout: true, theme: true, displayControls: false, launchClose: false,
    pairing: false, presence: false, touch: false,
  },
} as PanelDevice;

const record = (extra: { streamed?: boolean; displayId?: string }) => ({
  devices: [{
    id: 'rec1',
    ...extra,
    capabilities: { surface: 'lcd-round', touch: false, family: 'lianli-galahad2-lcd' },
  }],
});

const TITLE = 'devices.panels.rendererUnavailable.title';

beforeEach(() => {
  fetchPanelDevicesMock.mockReset().mockResolvedValue(record({ streamed: true }));
  fetchPanelStatusMock.mockReset().mockResolvedValue({ msg: '' });
});

async function renderPage() {
  await act(async () => { render(<PanelDevicePage device={DEVICE} />); });
  await screen.findByRole('tab', { name: 'devices.y70.tab.settings' });
}

describe('PanelDevicePage renderer notice', () => {
  it.each(['noBrowser', 'flatpak'])('shows the %s notice on a streamed panel', async reason => {
    fetchPanelStatusMock.mockResolvedValue({ rendererUnavailable: reason });
    await renderPage();
    expect(await screen.findByText(TITLE)).toBeInTheDocument();
    expect(screen.getByText(`devices.panels.rendererUnavailable.${reason}`)).toBeInTheDocument();
  });

  it('shows nothing when the field is absent', async () => {
    await renderPage();
    await waitFor(() => expect(fetchPanelStatusMock).toHaveBeenCalled());
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
  });

  it.each([{}, { streamed: true, displayId: 'd1' }])('stays off a panel that is not streamed (%o)', async extra => {
    fetchPanelDevicesMock.mockResolvedValue(record(extra));
    fetchPanelStatusMock.mockResolvedValue({ rendererUnavailable: 'noBrowser' });
    await renderPage();
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
    expect(fetchPanelStatusMock).not.toHaveBeenCalled();
  });
});
