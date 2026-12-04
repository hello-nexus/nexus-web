import { act, render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SettingsView } from './SettingsView';
import { fetchService } from '../../../api/service';

vi.mock('../../../api/smartPoll', async (importActual) => ({
  ...(await importActual<typeof import('../../../api/smartPoll')>()),
  fetchSmartPoll: vi.fn(async () => null),
}));

vi.mock('../../../api/service', () => ({
  fetchService: vi.fn().mockResolvedValue(null),
  postService: vi.fn().mockResolvedValue(null),
  isRemoteOrigin: false,
  isRemotePaired: false,
}));

vi.mock('../../../hooks/useUiSettings', () => ({
  useUiSettings: () => ({
    settings: {
      language: 'en',
      themeMode: 'dark',
      accentColor: '#7c5cff',
      startOnLogin: false,
      showConflictAlerts: false,
      showMacStatusBarIcon: false,
      showWindowsTrayIcon: false,
      fanChannelOrder: [],
      monitoringTempUnit: 'c',
      timeFormat: 'system',
      numberFormat: 'system',
      startupDelaySeconds: 0,
      featureLightingEnabled: true,
      featureCoolingEnabled: true,
      featureMonitoringEnabled: true,
      featureDiagnosticsEnabled: true,
    },
    update: vi.fn(),
    reload: vi.fn(),
  }),
  useFeatureFlags: () => ({ lighting: true, cooling: true, monitoring: true, diagnostics: true }),
}));

vi.mock('../../../hooks/useSensors', () => ({
  useSensors: () => ({ cpu: [], gpu: [], gpuComponents: [] }),
}));

vi.mock('./DiagnosticsSettingsSections', () => ({ DiagnosticsNotificationsSection: () => null, DiagnosticsResetSection: () => null }));
vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, string>) => (
      vars?.os ? `${key}:${vars.os}` : key
    ),
  }),
}));

vi.mock('../ScreenTimeBrowse/ScreenTimeDataControl', () => ({
  ScreenTimeDataControl: () => null,
}));

describe('SettingsView', () => {
  it('shows the top of a tab after switching tabs from a scrolled one', () => {
    const { rerender } = render(
      <SettingsView serviceOnline connectionState="online" platform="windows" tab="general" onTabChange={() => {}} />,
    );
    screen.getByTestId('settings-tab-content').scrollTop = 400;

    rerender(
      <SettingsView serviceOnline connectionState="online" platform="windows" tab="appearance" onTabChange={() => {}} />,
    );

    expect(screen.getByTestId('settings-tab-content').scrollTop).toBe(0);
  });

  it('renders service-required after the service goes offline', () => {
    const { rerender } = render(
      <SettingsView serviceOnline connectionState="online" platform="windows" tab="general" onTabChange={() => {}} />,
    );

    rerender(
      <SettingsView serviceOnline={false} connectionState="offline-installed" platform="" tab="general" onTabChange={() => {}} />,
    );

    expect(screen.getByText('service.required.badge')).toBeInTheDocument();
  });

  it('still shows the tab strip while the service is offline', () => {
    render(
      <SettingsView serviceOnline={false} connectionState="offline-installed" platform="" tab="general" onTabChange={() => {}} />,
    );

    expect(screen.getByRole('tab', { name: 'settings.tab.privacyData' })).toBeInTheDocument();
  });

  it('renders exactly 7 tabs, with no Advanced tab', () => {
    render(
      <SettingsView serviceOnline connectionState="online" platform="windows" tab="general" onTabChange={() => {}} />,
    );

    expect(screen.getAllByRole('tab')).toHaveLength(7);
    expect(screen.queryByRole('tab', { name: 'settings.tab.advanced' })).not.toBeInTheDocument();
  });

  it('lists Hotkeys as a tab and routes to it', () => {
    const onTabChange = vi.fn();
    render(
      <SettingsView serviceOnline connectionState="online" platform="windows" tab="general" onTabChange={onTabChange} />,
    );
    fireEvent.click(screen.getByRole('tab', { name: 'settings.tab.hotkeys' }));
    expect(onTabChange).toHaveBeenCalledWith('hotkeys', expect.anything());
  });

  it('defaults to the general tab when no subtab is given', () => {
    render(
      <SettingsView serviceOnline connectionState="online" platform="windows" tab={null} onTabChange={() => {}} />,
    );

    expect(screen.getByText('settings.language')).toBeInTheDocument();
  });

  it('falls back to general for an unrecognized tab key', () => {
    render(
      <SettingsView serviceOnline connectionState="online" platform="windows" tab="nonsense" onTabChange={() => {}} />,
    );

    expect(screen.getByText('settings.language')).toBeInTheDocument();
  });

  it('renders each tab’s redistributed content', () => {
    const { rerender } = render(
      <SettingsView serviceOnline connectionState="online" platform="windows" tab="general" onTabChange={() => {}} />,
    );
    // Updates folded into General; Theme/Units no longer live here. Diagnostics
    // & support and the Danger Zone moved here from the dissolved Advanced tab.
    expect(screen.getByText('settings.language')).toBeInTheDocument();
    expect(screen.getByText('settings.updates.title')).toBeInTheDocument();
    expect(screen.getByText('settings.diagnostics.title')).toBeInTheDocument();
    expect(screen.getByText('settings.dangerZone')).toBeInTheDocument();
    expect(screen.queryByText('settings.theme')).not.toBeInTheDocument();

    rerender(
      <SettingsView serviceOnline connectionState="online" platform="windows" tab="appearance" onTabChange={() => {}} />,
    );
    // 'settings.theme' labels both the section title and the mode row inside it.
    expect(screen.getAllByText('settings.theme').length).toBeGreaterThan(0);
    expect(screen.getByText('settings.background')).toBeInTheDocument();
    expect(screen.getByText('settings.units.time.label')).toBeInTheDocument();
    expect(screen.getByText('settings.units.number.label')).toBeInTheDocument();
    expect(screen.getByText('settings.units.temperature.label')).toBeInTheDocument();
    expect(screen.queryByText('settings.dangerZone')).not.toBeInTheDocument();

    rerender(
      <SettingsView serviceOnline connectionState="online" platform="windows" tab="lighting-cooling" onTabChange={() => {}} />,
    );
    // Lighting + Cooling master toggles now lead this tab, above the moved
    // LightingCoolingSection sensor/GPU controls.
    expect(screen.getByText('settings.features.lighting.label')).toBeInTheDocument();
    expect(screen.getByText('settings.features.cooling.label')).toBeInTheDocument();
    // 'settings.lightingCooling.title' labels both the active tab strip entry
    // and the moved LightingCoolingSection's own box title.
    expect(screen.getAllByText('settings.lightingCooling.title').length).toBeGreaterThan(0);
    expect(screen.queryByText('settings.dangerZone')).not.toBeInTheDocument();

    rerender(
      <SettingsView serviceOnline connectionState="online" platform="windows" tab="monitoring" onTabChange={() => {}} />,
    );
    // Monitoring + Diagnostics master toggles now lead this tab; the
    // LightingCoolingSection moved out to its own tab.
    expect(screen.getByText('settings.features.monitoring.label')).toBeInTheDocument();
    expect(screen.getByText('settings.features.diagnostics.label')).toBeInTheDocument();
    expect(screen.queryByText('settings.units.temperature.label')).not.toBeInTheDocument();
    // 'settings.lightingCooling.title' always shows as the (inactive) tab
    // strip entry now, so absence of its section is asserted via section-only
    // content instead.
    expect(screen.queryByText('settings.features.lighting.label')).not.toBeInTheDocument();
    expect(screen.queryByText('settings.dangerZone')).not.toBeInTheDocument();

    rerender(
      <SettingsView serviceOnline connectionState="online" platform="windows" tab="privacy" onTabChange={() => {}} />,
    );
    expect(screen.getByText('settings.screentime.title')).toBeInTheDocument();
    expect(screen.queryByText('settings.features.lighting.label')).not.toBeInTheDocument();
    expect(screen.queryByText('settings.dangerZone')).not.toBeInTheDocument();
  });

  it('lists the Wingman tab last in the strip', () => {
    render(
      <SettingsView serviceOnline connectionState="online" platform="windows" tab="general" onTabChange={() => {}} />,
    );
    const tabs = screen.getAllByRole('tab');
    expect(tabs[tabs.length - 1]).toHaveTextContent('wingman.title');
  });

  it('shows update settings off Windows only when the service can install updates', async () => {
    const statusWith = (canAutoInstall: boolean) => async (path: string) =>
      (path === '/update/status' ? { canAutoInstall } : null) as never;
    try {
      vi.mocked(fetchService).mockImplementation(statusWith(true));
      const { unmount } = render(
        <SettingsView serviceOnline connectionState="online" platform="macos" tab="general" onTabChange={() => {}} />,
      );
      expect(await screen.findByText('settings.updates.title')).toBeInTheDocument();
      unmount();

      vi.mocked(fetchService).mockClear();
      vi.mocked(fetchService).mockImplementation(statusWith(false));
      render(
        <SettingsView serviceOnline connectionState="online" platform="linux" tab="general" onTabChange={() => {}} />,
      );
      await vi.waitFor(() => expect(fetchService).toHaveBeenCalledWith('/update/status'));
      // Let the status response land before asserting the section stays hidden.
      await act(async () => {
        await Promise.all(vi.mocked(fetchService).mock.results.map((r) => r.value));
      });
      expect(screen.queryByText('settings.updates.title')).not.toBeInTheDocument();
    } finally {
      vi.mocked(fetchService).mockReset();
      vi.mocked(fetchService).mockResolvedValue(null);
    }
  });

  it('calls onTabChange when a different tab is clicked', () => {
    const onTabChange = vi.fn();
    render(
      <SettingsView serviceOnline connectionState="online" platform="windows" tab="general" onTabChange={onTabChange} />,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'settings.tab.appearance' }));

    expect(onTabChange).toHaveBeenCalledWith('appearance', expect.anything());
  });
});
