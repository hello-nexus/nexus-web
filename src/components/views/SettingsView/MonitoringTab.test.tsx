import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MonitoringTab } from './MonitoringTab';
import { getDefaultSettings } from '../../../lib/settings';

vi.mock('./DiagnosticsSettingsSections', () => ({ DiagnosticsNotificationsSection: () => null, DiagnosticsResetSection: () => null }));
vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('../../../panel/widgets/monitoring/page/MonitoringEventsSettings', () => ({ MonitoringEventsSettings: () => null }));
vi.mock('./SmartPollSection', () => ({ SmartPollSection: () => null }));
vi.mock('./RamTemperatureSection', () => ({ RamTemperatureSection: () => null }));

const update = vi.fn();
const uiSettings = { powerMonitorsEnabled: true, liveDriveActivity: true, peripheralBatteries: true };
vi.mock('../../../hooks/useUiSettings', () => ({
  useUiSettings: () => ({ settings: uiSettings, update }),
}));

describe('MonitoringTab power monitors toggle', () => {
  beforeEach(() => {
    update.mockClear();
    uiSettings.powerMonitorsEnabled = true;
  });

  const renderTab = () => render(
    <MonitoringTab settings={getDefaultSettings()} updateGeneral={vi.fn()} serviceOnline />,
  );

  it('writes powerMonitorsEnabled=false when toggled off', () => {
    renderTab();
    fireEvent.click(screen.getByRole('switch', { name: /settings.powerMonitors.label/ }));
    expect(update).toHaveBeenCalledWith({ powerMonitorsEnabled: false });
  });

  it('writes true when toggled back on', () => {
    uiSettings.powerMonitorsEnabled = false;
    renderTab();
    fireEvent.click(screen.getByRole('switch', { name: /settings.powerMonitors.label/ }));
    expect(update).toHaveBeenCalledWith({ powerMonitorsEnabled: true });
  });
});

describe('MonitoringTab live drive activity toggle', () => {
  beforeEach(() => {
    update.mockClear();
    uiSettings.liveDriveActivity = true;
  });

  const renderTab = () => render(
    <MonitoringTab settings={getDefaultSettings()} updateGeneral={vi.fn()} serviceOnline />,
  );

  it('writes liveDriveActivity=false when toggled off', () => {
    renderTab();
    fireEvent.click(screen.getByRole('switch', { name: /settings.driveActivity.label/ }));
    expect(update).toHaveBeenCalledWith({ liveDriveActivity: false });
  });

  it('writes true when toggled back on', () => {
    uiSettings.liveDriveActivity = false;
    renderTab();
    fireEvent.click(screen.getByRole('switch', { name: /settings.driveActivity.label/ }));
    expect(update).toHaveBeenCalledWith({ liveDriveActivity: true });
  });
});

describe('MonitoringTab wireless device batteries toggle', () => {
  beforeEach(() => {
    update.mockClear();
    uiSettings.peripheralBatteries = true;
  });

  const renderTab = () => render(
    <MonitoringTab settings={getDefaultSettings()} updateGeneral={vi.fn()} serviceOnline platform="windows" />,
  );

  it('writes peripheralBatteries=false when toggled off', () => {
    renderTab();
    fireEvent.click(screen.getByRole('switch', { name: /settings.peripheralBatteries.label/ }));
    expect(update).toHaveBeenCalledWith({ peripheralBatteries: false });
  });

  it('writes true when toggled back on', () => {
    uiSettings.peripheralBatteries = false;
    renderTab();
    fireEvent.click(screen.getByRole('switch', { name: /settings.peripheralBatteries.label/ }));
    expect(update).toHaveBeenCalledWith({ peripheralBatteries: true });
  });

  it('is disabled while the service is offline', () => {
    render(<MonitoringTab settings={getDefaultSettings()} updateGeneral={vi.fn()} serviceOnline={false} platform="windows" />);
    expect(screen.getByRole('switch', { name: /settings.peripheralBatteries.label/ })).toBeDisabled();
  });

  it.each(['macos', 'linux', ''])('is not shown on %s, where no reader runs', platform => {
    render(<MonitoringTab settings={getDefaultSettings()} updateGeneral={vi.fn()} serviceOnline platform={platform} />);
    expect(screen.queryByRole('switch', { name: /settings.peripheralBatteries.label/ })).toBeNull();
  });
});
