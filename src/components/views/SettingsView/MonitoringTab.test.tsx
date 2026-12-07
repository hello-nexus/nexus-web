import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MonitoringTab } from './MonitoringTab';
import { getDefaultSettings } from '../../../lib/settings';

vi.mock('./DiagnosticsSettingsSections', () => ({ DiagnosticsNotificationsSection: () => null, DiagnosticsResetSection: () => null }));
vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string>) => (params ? `${key} ${Object.values(params).join(' ')}` : key),
  }),
}));
vi.mock('../../../panel/widgets/monitoring/page/MonitoringEventsSettings', () => ({ MonitoringEventsSettings: () => null }));
vi.mock('./SmartPollSection', () => ({ SmartPollSection: () => null }));
vi.mock('./RamTemperatureSection', () => ({ RamTemperatureSection: () => null }));

const update = vi.fn();
const uiSettings = { powerMonitorsEnabled: true, liveDriveActivity: true, historyRetentionDays: 90, numberFormat: 'en' as const };
const fetchHistoryStorage = vi.fn().mockResolvedValue(null);
vi.mock('../../../api/historyStorage', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../api/historyStorage')>()),
  fetchHistoryStorage: () => fetchHistoryStorage(),
}));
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

describe('MonitoringTab history retention picker', () => {
  const MB = 1024 * 1024;
  beforeEach(() => {
    update.mockClear();
    uiSettings.historyRetentionDays = 90;
    fetchHistoryStorage.mockReset();
    fetchHistoryStorage.mockResolvedValue(null);
  });

  const renderTab = () => render(
    <MonitoringTab settings={getDefaultSettings()} updateGeneral={vi.fn()} serviceOnline />,
  );

  it('renders the current value', async () => {
    fetchHistoryStorage.mockResolvedValue(null);
    renderTab();
    const trigger = screen.getByRole('button', { name: /settings.historyRetention.label/ });
    expect(trigger.textContent).toContain('settings.historyRetention.period.90d');
    await waitFor(() => expect(fetchHistoryStorage).toHaveBeenCalled());
  });

  it('writes historyRetentionDays when a value is chosen', async () => {
    fetchHistoryStorage.mockResolvedValue(null);
    renderTab();
    fireEvent.click(screen.getByRole('button', { name: /settings.historyRetention.label/ }));
    fireEvent.click(await screen.findByRole('option', { name: /settings.historyRetention.period.1y/ }));
    expect(update).toHaveBeenCalledWith({ historyRetentionDays: 365 });
  });

  it('shows the estimated size next to each option', async () => {
    fetchHistoryStorage.mockResolvedValue({
      retentionDays: 90,
      choices: [{ days: 7, estimatedBytes: 10 * MB }, { days: 365, estimatedBytes: 120 * MB }],
    });
    renderTab();
    fireEvent.click(screen.getByRole('button', { name: /settings.historyRetention.label/ }));
    expect(await screen.findByRole('option', { name: /period.1y.*120 MB/ })).toBeTruthy();
    expect(screen.getByRole('option', { name: /period.7d.*10 MB/ })).toBeTruthy();
    expect(screen.getByRole('option', { name: /period.30d$/ })).toBeTruthy();
  });

  it('still lets the user pick when the storage endpoint fails', async () => {
    fetchHistoryStorage.mockRejectedValue(new Error('offline'));
    renderTab();
    await waitFor(() => expect(fetchHistoryStorage).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: /settings.historyRetention.label/ }));
    fireEvent.click(await screen.findByRole('option', { name: /settings.historyRetention.period.30d/ }));
    expect(update).toHaveBeenCalledWith({ historyRetentionDays: 30 });
  });
});
