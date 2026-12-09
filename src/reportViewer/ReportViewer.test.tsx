import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportViewer } from './ReportViewer';
import { initViewerRuntime } from './viewerRuntime';
import { samplePayload, sampleReport } from './sampleReport';

vi.mock('../lib/i18n', async () => await import('./shims/i18n'));
vi.mock('../hooks/useUiSettings', async () => await import('./shims/uiSettings'));

const strings = (extra: Record<string, string> = {}) => ({
  'reportViewer.madeWith': 'Made with Nexus', 'reportViewer.summary': 'Summary', 'reportViewer.specs.title': 'PC specs',
  'reportViewer.specs.asOf': 'As of {date}', 'reportViewer.tab.overview': 'Overview', 'reportViewer.tabsLabel': 'Report sections',
  'monitoring.tab.cpu': 'CPU', 'monitoring.tab.gpu': 'GPU', 'monitoring.tab.memory': 'Memory',
  'devices.specs.row.processor': 'Processor', 'devices.specs.row.monitor': 'Monitor', 'devices.specs.row.storage': 'Storage',
  'frames.reports.stat.started': 'Started', 'frames.reports.stat.duration': 'Duration',
  'frames.reports.chart.fps': 'Frame rate', 'frames.timeline.noData': 'No FPS data',
  ...extra,
});

function show(over: Parameters<typeof samplePayload>[0] = {}, extra: Record<string, string> = {}) {
  const payload = samplePayload({ strings: strings(extra), ...over });
  initViewerRuntime(payload);
  return render(<ReportViewer payload={payload} />);
}

beforeEach(() => {
  // jsdom has no layout; the chart sizes itself from its container.
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});

describe('ReportViewer', () => {
  it('shows the game, the made-with line, the specs and the summary', () => {
    show();
    expect(screen.getByRole('heading', { name: 'Sample Game' })).toBeInTheDocument();
    expect(screen.getByText('Made with Nexus')).toBeInTheDocument();
    expect(screen.getByText('AMD Ryzen 7 7800X3D')).toBeInTheDocument();
    expect(screen.getByText('2 TB Samsung SSD 990 PRO')).toBeInTheDocument();
    expect(screen.getByText('1 TB WD Blue SN580')).toBeInTheDocument();
    expect(screen.getByText(/2560.1440 @ 165 Hz/)).toBeInTheDocument();
    expect(screen.getByText('Summary')).toBeInTheDocument();
    expect(screen.getByText('Started')).toBeInTheDocument();
  });

  it('offers the tabs and switches between them', () => {
    show();
    const tabs = screen.getAllByRole('tab').map(t => t.textContent);
    expect(tabs).toEqual(['Overview', 'CPU', 'GPU', 'Memory']);
    const cpu = screen.getByRole('tab', { name: 'CPU' });
    fireEvent.click(cpu);
    expect(screen.getByRole('tab', { name: 'CPU' })).toHaveAttribute('aria-selected', 'true');
  });

  it('hides the tab bar when only the frame charts have data', () => {
    const base = sampleReport();
    show({ report: sampleReport(120, { fps: base.series.fps, frametime: base.series.frametime }) });
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
  });

  it('shows the FPS timeline alone for a recording with no report', () => {
    show({ report: null, specs: null, fpsPoints: [{ t: 1, avg: 60, max: 70 }, { t: 2, avg: 62, max: 70 }] });
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(screen.getByText('Frame rate')).toBeInTheDocument();
    expect(screen.queryByText('PC specs')).toBeInTheDocument();
  });

  it('says so when a recording has no FPS data', () => {
    show({ report: null, fpsPoints: [] });
    expect(screen.getByText('No FPS data')).toBeInTheDocument();
  });

  it('shows the specs from a payload with no PC specs as the display line alone', () => {
    show({ specs: null });
    expect(screen.queryByText('Processor')).not.toBeInTheDocument();
    expect(screen.getByText('Monitor')).toBeInTheDocument();
  });
});
