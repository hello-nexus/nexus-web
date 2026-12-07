import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportsTab } from './GameReports';
import type { GameReport, GameReportSummary } from '../../../api/fps';

const fetchGameReportsMock = vi.fn();
const fetchGameReportMock = vi.fn();
const deleteGameReportMock = vi.fn();
const getGameReportsEnabledMock = vi.fn();
const setGameReportsEnabledMock = vi.fn();
vi.mock('../../../api/fps', () => ({
  fetchGameReports: () => fetchGameReportsMock(),
  fetchGameReport: (id: string) => fetchGameReportMock(id),
  deleteGameReport: (id: string) => deleteGameReportMock(id),
  getGameReportsEnabled: () => getGameReportsEnabledMock(),
  setGameReportsEnabled: (enabled: boolean) => setGameReportsEnabledMock(enabled),
}));

const saveBlobToFileMock = vi.fn();
vi.mock('../../../lib/saveFile', () => ({
  saveBlobToFile: (blob: Blob, name: string) => saveBlobToFileMock(blob, name),
}));

let retentionDays = 7;
vi.mock('../../../hooks/useMonitoringRetentionDays', () => ({ useMonitoringRetentionDays: () => retentionDays }));

vi.mock('../../../hooks/useUiSettings', () => ({
  useUnitPrefs: () => ({ monitoringTempUnit: 'f', timeFormat: 'system', numberFormat: 'system', dateFormat: 'system' }),
}));

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, string | number>) => (
      vars ? `${key}(${Object.entries(vars).map(([k, v]) => `${k}=${v}`).join(',')})` : key
    ),
  }),
}));

const summary: GameReportSummary = {
  id: 'a'.repeat(32), gameKey: 'steam:1', gameName: 'Test Game', store: 'steam',
  startedUtcMs: Date.UTC(2026, 11, 7, 20), endedUtcMs: Date.UTC(2026, 11, 7, 21, 30),
  focusedSec: 4800, avgFps: 143.6, low1Fps: 98.2, maxCpuTemp: 80, maxGpuTemp: 70,
};

const report: GameReport = {
  ...summary,
  stepSec: 3,
  series: { fps: [140, null, 150], 'fps.low1': [90, null, 100], 'cpu.temp': [70, 72, 80] },
  away: [{ startUtcMs: summary.startedUtcMs + 3000, endUtcMs: summary.startedUtcMs + 6000 }],
};

beforeEach(() => {
  vi.clearAllMocks();
  retentionDays = 7;
  getGameReportsEnabledMock.mockResolvedValue({ enabled: true });
  fetchGameReportsMock.mockResolvedValue({ reports: [summary] });
  fetchGameReportMock.mockResolvedValue(report);
  deleteGameReportMock.mockResolvedValue(true);
});

describe('ReportsTab', () => {
  const twentyDaysAgo = () => {
    const endedUtcMs = Date.now() - 20 * 86_400_000;
    return { ...summary, startedUtcMs: endedUtcMs - 3_600_000, endedUtcMs };
  };

  it('offers View in Monitoring for a report older than a week when the retention is 90 days', async () => {
    retentionDays = 90;
    const old = twentyDaysAgo();
    fetchGameReportsMock.mockResolvedValue({ reports: [old] });
    fetchGameReportMock.mockResolvedValue({ ...report, ...old });
    render(<ReportsTab supported />);
    fireEvent.click(await screen.findByText('Test Game'));
    expect(await screen.findByRole('button', { name: 'frames.viewInMonitoring' })).toBeInTheDocument();
  });

  it('hides View in Monitoring for the same report when the retention is a week', async () => {
    const old = twentyDaysAgo();
    fetchGameReportsMock.mockResolvedValue({ reports: [old] });
    fetchGameReportMock.mockResolvedValue({ ...report, ...old });
    render(<ReportsTab supported />);
    fireEvent.click(await screen.findByText('Test Game'));
    await screen.findByRole('button', { name: 'frames.reports.export' });
    expect(screen.queryByRole('button', { name: 'frames.viewInMonitoring' })).not.toBeInTheDocument();
  });

  it('offers the switch on an empty list when reports are off', async () => {
    fetchGameReportsMock.mockResolvedValue({ reports: [] });
    getGameReportsEnabledMock.mockResolvedValue({ enabled: false });
    setGameReportsEnabledMock.mockResolvedValue({ enabled: true });
    render(<ReportsTab supported />);

    fireEvent.click(await screen.findByRole('switch', { name: 'settings.localDataStore.reports.label' }));

    await waitFor(() => expect(setGameReportsEnabledMock).toHaveBeenCalledWith(true));
  });

  it('opens a report with its stats in the chosen temperature unit, and exports it as CSV', async () => {
    render(<ReportsTab supported />);
    fireEvent.click(await screen.findByText('Test Game'));

    expect(await screen.findByText('176°F')).toBeInTheDocument();
    expect(screen.getByText('144')).toBeInTheDocument();
    expect(screen.getByText('frames.reports.awayNote')).toBeInTheDocument();
    expect(fetchGameReportMock).toHaveBeenCalledWith(summary.id);

    fireEvent.click(screen.getByRole('button', { name: 'frames.reports.export' }));
    const [blob, name] = saveBlobToFileMock.mock.calls[0] as [Blob, string];
    expect(name).toBe('Test-Game-2026-12-07.csv');
    expect(await blob.text()).toContain('fps');
  });

  it('deletes a report after confirmation and returns to the list', async () => {
    render(<ReportsTab supported />);
    fireEvent.click(await screen.findByText('Test Game'));
    await screen.findByText('176°F');

    fireEvent.click(screen.getByRole('button', { name: 'frames.reports.delete' }));
    fetchGameReportsMock.mockResolvedValue({ reports: [] });
    const confirm = screen.getAllByRole('button', { name: 'frames.reports.delete' }).at(-1)!;
    fireEvent.click(confirm);

    await waitFor(() => expect(deleteGameReportMock).toHaveBeenCalledWith(summary.id));
    expect(await screen.findByText('frames.reports.empty.title')).toBeInTheDocument();
  });

  it('shows the unsupported state off Windows', () => {
    render(<ReportsTab supported={false} />);
    expect(screen.getByText('frames.unsupported')).toBeInTheDocument();
  });
});
