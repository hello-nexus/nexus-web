import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionCapture } from './GameReports';
import type { GameReport, GameReportSummary } from '../../../api/fps';

const fetchGameReportMock = vi.fn();
const deleteGameReportMock = vi.fn();
vi.mock('../../../api/fps', () => ({
  fetchGameReport: (id: string) => fetchGameReportMock(id),
  deleteGameReport: (id: string) => deleteGameReportMock(id),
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
  fetchGameReportMock.mockResolvedValue(report);
  deleteGameReportMock.mockResolvedValue(true);
});

const FALLBACK = 'fps-only-fallback';
const renderCapture = (reportId: string | null = summary.id, onDeleted = vi.fn()) =>
  render(<SessionCapture reportId={reportId} fallback={<div>{FALLBACK}</div>} onDeleted={onDeleted} />);

describe('SessionCapture', () => {
  const twentyDaysAgo = () => {
    const endedUtcMs = Date.now() - 20 * 86_400_000;
    return { ...summary, startedUtcMs: endedUtcMs - 3_600_000, endedUtcMs };
  };

  it('shows the fallback when the session has no report, without fetching one', () => {
    renderCapture(null);
    expect(screen.getByText(FALLBACK)).toBeInTheDocument();
    expect(fetchGameReportMock).not.toHaveBeenCalled();
  });

  it('shows the fallback when the report only recorded FPS', async () => {
    fetchGameReportMock.mockResolvedValue({ ...report, series: { fps: [140, 150], 'fps.low1': [90, 100] } });
    renderCapture();
    expect(await screen.findByText(FALLBACK)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'frames.reports.export' })).not.toBeInTheDocument();
  });

  it('shows the fallback when the report is gone', async () => {
    fetchGameReportMock.mockResolvedValue(null);
    renderCapture();
    expect(await screen.findByText(FALLBACK)).toBeInTheDocument();
  });

  it('offers View in Monitoring for a report older than a week when the retention is 90 days', async () => {
    retentionDays = 90;
    const old = twentyDaysAgo();
    fetchGameReportMock.mockResolvedValue({ ...report, ...old });
    renderCapture(old.id);
    expect(await screen.findByRole('button', { name: 'frames.viewInMonitoring' })).toBeInTheDocument();
  });

  it('hides View in Monitoring for the same report when the retention is a week', async () => {
    const old = twentyDaysAgo();
    fetchGameReportMock.mockResolvedValue({ ...report, ...old });
    renderCapture(old.id);
    await screen.findByRole('button', { name: 'frames.reports.export' });
    expect(screen.queryByRole('button', { name: 'frames.viewInMonitoring' })).not.toBeInTheDocument();
  });

  it('shows the stats as label/value rows in the chosen temperature unit, and exports CSV', async () => {
    renderCapture();

    expect(await screen.findByText('176°F')).toBeInTheDocument();
    expect(screen.getByText('frames.reports.stat.maxCpuTemp')).toBeInTheDocument();
    expect(screen.getByText('144')).toBeInTheDocument();
    expect(screen.getByText('frames.reports.awayNote')).toBeInTheDocument();
    expect(fetchGameReportMock).toHaveBeenCalledWith(summary.id);
    expect(screen.queryByText(FALLBACK)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'frames.reports.export' }));
    const [blob, name] = saveBlobToFileMock.mock.calls[0] as [Blob, string];
    expect(name).toBe('Test-Game-2026-12-07.csv');
    expect(await blob.text()).toContain('fps');
  });

  it('deletes a report after confirmation and tells the parent', async () => {
    const onDeleted = vi.fn();
    renderCapture(summary.id, onDeleted);
    await screen.findByText('176°F');

    fireEvent.click(screen.getByRole('button', { name: 'frames.reports.delete' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'frames.reports.delete' }).at(-1)!);

    await waitFor(() => expect(deleteGameReportMock).toHaveBeenCalledWith(summary.id));
    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
  });
});
