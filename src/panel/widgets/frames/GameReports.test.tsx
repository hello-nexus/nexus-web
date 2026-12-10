import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionCapture } from './GameReports';
import type { FpsSession, GameReport, GameReportSummary } from '../../../api/fps';

const fetchGameReportMock = vi.fn();
const deleteGameReportMock = vi.fn();
vi.mock('../../../api/fps', () => ({
  fetchGameReport: (id: string) => fetchGameReportMock(id),
  deleteGameReport: (id: string) => deleteGameReportMock(id),
}));

const exportSessionReportMock = vi.fn();
vi.mock('./exportReport/exportSessionReport', () => ({
  exportSessionReport: (input: unknown) => exportSessionReportMock(input),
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
const fpsSession: FpsSession = {
  id: 's1', startedUtcMs: summary.startedUtcMs, endedUtcMs: summary.endedUtcMs, focusedSec: 4800, validSec: 4800,
  avgFps: 144, p1Fps: 98, p99Fps: 200, minFps: 40, maxFps: 240,
  dispW: 2560, dispH: 1440, refreshHz: 144, fullscreen: true, capped: false, capValue: 0,
};
const renderCapture = (reportId: string | null = summary.id, onDelete = vi.fn(), session: FpsSession = fpsSession) =>
  render(<SessionCapture session={session} reportId={reportId} fallback={<div>{FALLBACK}</div>} onDelete={onDelete} />);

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

  it('shows the stats as label/value rows in the chosen temperature unit, and exports the report', async () => {
    renderCapture();

    expect(await screen.findByText('176°F')).toBeInTheDocument();
    expect(screen.getByText('frames.reports.stat.maxCpuTemp')).toBeInTheDocument();
    expect(screen.getByText('144')).toBeInTheDocument();
    expect(screen.queryByText('frames.reports.awayNote')).not.toBeInTheDocument();
    expect(fetchGameReportMock).toHaveBeenCalledWith(summary.id);
    expect(screen.queryByText(FALLBACK)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'frames.reports.export' }));
    await waitFor(() => expect(exportSessionReportMock).toHaveBeenCalledTimes(1));
    expect(exportSessionReportMock.mock.calls[0][0]).toMatchObject({ gameName: 'Test Game', reportId: summary.id, session: fpsSession });
  });

  it('says so when the report could not be exported', async () => {
    exportSessionReportMock.mockRejectedValueOnce(new Error('viewer missing'));
    renderCapture();
    fireEvent.click(await screen.findByRole('button', { name: 'frames.reports.export' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('frames.reports.exportFailed');
  });

  it('adds display mode and frame cap to the stats block from the session data', async () => {
    renderCapture();
    await screen.findByText('176°F');
    expect(screen.getByText('frames.session.displayMode').nextSibling).toHaveTextContent('frames.session.fullscreen');
    expect(screen.getByText('frames.session.frameCap').nextSibling).toHaveTextContent('frames.session.uncapped');
  });

  it('labels a windowed, capped session accordingly', async () => {
    renderCapture(summary.id, vi.fn(), { ...fpsSession, fullscreen: false, capped: true, capValue: 60 });
    await screen.findByText('176°F');
    expect(screen.getByText('frames.session.displayMode').nextSibling).toHaveTextContent('frames.session.windowed');
    expect(screen.getByText('frames.session.frameCap').nextSibling).toHaveTextContent('steam.fps.capped');
  });

  it('lays out frame rate full width above a grid that starts with frametime', async () => {
    fetchGameReportMock.mockResolvedValue({
      ...report,
      series: {
        ...report.series,
        frametime: [8.3, 8.5, 9], 'frametime.max': [12, 14, 20],
        'cpu.load': [10, 20, 30], 'ram.used': [8192, 8192, 8192],
        'gpu.vram': [4096, 4096, 4096],
      },
    });
    renderCapture();
    await screen.findByText('176°F');
    const inGrid = (title: string) => screen.getByText(title).closest('[class*="reportGrid"]') !== null;

    expect(inGrid('frames.reports.chart.fps')).toBe(false);
    const gridTitles = ['settings.perfOverlay.item.frametime', 'frames.reports.chart.load', 'frames.reports.chart.temp', 'frames.reports.chart.memory'];
    for (const title of gridTitles) expect(inGrid(title)).toBe(true);
    const fps = screen.getByText('frames.reports.chart.fps');
    const nodes = gridTitles.map(title => screen.getByText(title));
    expect(fps.compareDocumentPosition(nodes[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    nodes.slice(1).forEach((n, i) => expect(nodes[i].compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy());
    // Series with no data stay hidden.
    expect(screen.queryByText('frames.reports.chart.clock')).not.toBeInTheDocument();
  });

  it('gives every chart the same plot left edge, sized to the widest axis label', async () => {
    fetchGameReportMock.mockResolvedValue({
      ...report,
      series: { fps: [140, 150, 160], 'cpu.load': [10, 20, 30], 'cpu.clock': [4000, 4250, 4500], 'ram.used': [100000, 200000, 400000] },
    });
    const { container } = renderCapture();
    await screen.findByText('frames.reports.chart.fps');
    const edges = Array.from(container.querySelectorAll('svg'))
      .map(svg => svg.querySelector('line[stroke="var(--border)"]')?.getAttribute('x1'))
      .filter((x): x is string => x !== undefined && x !== null);
    expect(edges.length).toBeGreaterThanOrEqual(4);
    expect(new Set(edges).size).toBe(1);
    expect(Number(edges[0])).toBeGreaterThan(56);
  });

  it('omits the frametime chart for an older report without that series', async () => {
    renderCapture();
    await screen.findByText('176°F');
    expect(screen.queryByText('settings.perfOverlay.item.frametime')).not.toBeInTheDocument();
    expect(screen.getByText('frames.reports.chart.fps')).toBeInTheDocument();
  });

  it('asks the parent to delete the recording from the action bar', async () => {
    const onDelete = vi.fn();
    render(<SessionCapture session={fpsSession} reportId={summary.id} fallback={<div>{FALLBACK}</div>} onDelete={onDelete} />);
    await screen.findByText('176°F');

    fireEvent.click(screen.getByRole('button', { name: 'frames.reports.delete' }));
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(deleteGameReportMock).not.toHaveBeenCalled();
  });
});
