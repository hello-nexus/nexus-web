import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportViewer } from './ReportViewer';
import { initViewerRuntime } from './viewerRuntime';
import { sampleMonitoring, samplePackedMonitoring, samplePayload } from './sampleReport';
import { packMonitoring } from './historyPack';

vi.mock('../lib/i18n', async () => await import('./shims/i18n'));
vi.mock('../hooks/useUiSettings', async () => await import('./shims/uiSettings'));

const strings = (extra: Record<string, string> = {}) => ({
  'reportViewer.title': 'Nexus Frames session report', 'reportViewer.nexusVersion': 'Nexus {version}', 'reportViewer.exportedAt': 'Exported {date}', 'reportViewer.summary': 'Summary', 'reportViewer.specs.title': 'PC specs',
  'reportViewer.tabsLabel': 'Report sections',
  'monitoring.tab.cpu': 'CPU', 'monitoring.tab.gpu': 'GPU', 'monitoring.tab.memory': 'Memory',
  'monitoring.tab.storage': 'Storage', 'monitoring.tab.network': 'Network', 'monitoring.history.rangeAriaLabel': 'Range',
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
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => true);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0, y: 0, left: 0, top: 0, right: 400, bottom: 40, width: 400, height: 40, toJSON: () => ({}),
  } as DOMRect);
});

const tabLabels = () => screen.getAllByRole('tab').map(t => t.textContent ?? '');

describe('ReportViewer summary', () => {
  it('names the document in the header and links the Nexus version to the website', () => {
    show();
    expect(screen.getByRole('heading', { level: 1, name: 'Nexus Frames session report' })).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /Nexus 3\.1\.12/ });
    expect(link).toHaveAttribute('href', 'https://hellonexus.com');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener');
    expect(screen.queryByText('Made with Nexus')).not.toBeInTheDocument();
  });

  it('puts the game name at the head of the Summary, not in the page header, with no date line under it', () => {
    show();
    const header = screen.getAllByRole('banner')[0];
    expect(within(header).queryByText('Sample Game')).not.toBeInTheDocument();
    const game = screen.getByRole('heading', { level: 4, name: 'Sample Game' });
    expect(game.parentElement).toHaveTextContent(/^Sample Game$/);
  });

  it('titles the specs card just PC specs', () => {
    show();
    expect(screen.getByRole('heading', { name: 'PC specs' })).toBeInTheDocument();
    expect(screen.queryByText('(at export time)')).not.toBeInTheDocument();
    expect(screen.queryByText(/As of/)).not.toBeInTheDocument();
  });

  it('shows when the report was exported, with the year, under the version', () => {
    show({ exportedUtcMs: Date.UTC(2026, 11, 9, 12, 30) });
    const line = screen.getByText(/^Exported /);
    expect(line).toHaveTextContent(/2026/);
    expect(line.previousElementSibling).toHaveAttribute('href', 'https://hellonexus.com');
  });

  it('shows the specs and the stats card', () => {
    show();
    expect(screen.getByText('AMD Ryzen 7 7800X3D')).toBeInTheDocument();
    expect(screen.getByText('2 TB Samsung SSD 990 PRO + 1 TB WD Blue SN580')).toBeInTheDocument();
    expect(screen.getByText(/2560.1440 @ 165 Hz/)).toBeInTheDocument();
    expect(screen.getByText('Started')).toBeInTheDocument();
    expect(screen.getByText('Duration')).toBeInTheDocument();
  });

  it('is the first and selected tab, followed by the Monitoring tabs in the page order', () => {
    show();
    expect(tabLabels()).toEqual(['Summary', 'CPU', 'GPU', 'Memory', 'Storage', 'Network']);
    expect(screen.getByRole('tab', { name: 'Summary' })).toHaveAttribute('aria-selected', 'true');
  });

  it('has no Overview, CPU, GPU or Memory split of the capture graphs', () => {
    show();
    expect(screen.queryByRole('tab', { name: 'Overview' })).not.toBeInTheDocument();
  });

  it('lays out the stats card, then the frame rate, then the specs card last', () => {
    const { container } = show();
    const text = container.textContent ?? '';
    expect(text.indexOf('Started')).toBeLessThan(text.indexOf('Frame rate'));
    expect(text.indexOf('Frame rate')).toBeLessThan(text.indexOf('PC specs'));
  });

  it('shows the FPS timeline alone for a recording with no report', () => {
    show({ report: null, monitoring: null, fpsPoints: [{ t: 1, avg: 60, max: 70 }, { t: 2, avg: 62, max: 70 }] });
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(screen.getByText('Frame rate')).toBeInTheDocument();
    expect(screen.queryByText('PC specs')).toBeInTheDocument();
  });

  it('says so when a recording has no FPS data', () => {
    show({ report: null, monitoring: null, fpsPoints: [] });
    expect(screen.getByText('No FPS data')).toBeInTheDocument();
  });

  it('shows the specs from a payload with no PC specs as the display line alone', () => {
    show({ specs: null });
    expect(screen.queryByText('Processor')).not.toBeInTheDocument();
    expect(screen.getByText('Monitor')).toBeInTheDocument();
  });
});

describe('ReportViewer monitoring tabs', () => {
  it('hides tabs that have no data in the range', () => {
    const base = sampleMonitoring();
    show({ monitoring: packMonitoring({ ...base, tabs: { cpu: base.tabs.cpu, network: base.tabs.network } }) });
    expect(tabLabels()).toEqual(['Summary', 'CPU', 'Network']);
  });

  it('offers no tab bar when the service held no history for the range', () => {
    show({ monitoring: null });
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(screen.getByText('Started')).toBeInTheDocument();
  });

  it('draws the CPU tab with the FPS overlay and names the processor', () => {
    const { container } = show();
    fireEvent.click(screen.getByRole('tab', { name: 'CPU' }));
    expect(screen.getByRole('tab', { name: 'CPU' })).toHaveAttribute('aria-selected', 'true');
    expect(container.querySelector('path[stroke="var(--good)"]')).toBeInTheDocument();
    expect(screen.getByText('AMD Ryzen 7 7800X3D')).toBeInTheDocument();
  });

  it('adds the fan-speed ribbon from the held fans to the CPU tab', () => {
    show();
    fireEvent.click(screen.getByRole('tab', { name: 'CPU' }));
    expect(screen.getByText(/RPM/)).toBeInTheDocument();
  });

  it('draws the overlay on every tab', () => {
    const { container } = show();
    for (const name of ['GPU', 'Memory', 'Storage', 'Network']) {
      fireEvent.click(screen.getByRole('tab', { name }));
      expect(container.querySelector('path[stroke="var(--good)"]'), name).toBeInTheDocument();
    }
  });

  it('draws no overlay when no session covers the FPS points', () => {
    const { container } = show({ monitoring: samplePackedMonitoring({ fpsSessions: [] }) });
    fireEvent.click(screen.getByRole('tab', { name: 'CPU' }));
    expect(container.querySelector('path[stroke="var(--good)"]')).toBeNull();
  });

  it('keeps the seek bar but offers no range presets, since the window is the session', () => {
    show();
    fireEvent.click(screen.getByRole('tab', { name: 'CPU' }));
    expect(screen.queryByRole('button', { name: 'Range' })).not.toBeInTheDocument();
    expect(screen.getByRole('slider')).toBeInTheDocument();
  });

  it('shows only the icon and label on each tab, with no numeric chip', () => {
    show();
    const labels = tabLabels();
    expect(labels).toContain('CPU');
    expect(labels).toContain('Network');
    for (const label of labels) expect(label).not.toMatch(/\d/);
  });

  it('offers no service or OS actions, only the tabs, the seek bar, the zoom reset and the app list', () => {
    const { container } = show();
    const check = () => {
      expect(screen.queryByText(/end task/i)).not.toBeInTheDocument();
            const buttons = screen.queryAllByRole('button').map(b => `${b.textContent} ${b.getAttribute('aria-label') ?? ''}`);
      expect(buttons.filter(text => /end task|kill|file location/i.test(text))).toEqual([]);
      expect(container.querySelector('[role="menu"], [role="switch"], textarea')).toBeNull();
    };
    check();
    for (const name of ['CPU', 'GPU', 'Memory', 'Storage', 'Network']) {
      fireEvent.click(screen.getByRole('tab', { name }));
      check();
    }
  });

  it('lists the apps under the chart, filters them by search and selects a row', () => {
    show({}, { 'monitoring.history.process.openDetails': 'Open {name}' });
    fireEvent.click(screen.getByRole('tab', { name: 'CPU' }));
    const row = screen.getByRole('button', { name: 'Open game.exe' });
    expect(row).not.toHaveAttribute('aria-current');
    fireEvent.click(row);
    expect(screen.getByRole('button', { name: 'Open game.exe' })).toHaveAttribute('aria-current', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Open game.exe' }));
    expect(screen.getByRole('button', { name: 'Open game.exe' })).not.toHaveAttribute('aria-current');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'zzz' } });
    expect(screen.queryByText('game.exe')).not.toBeInTheDocument();
  });

  it('opens a detail card for the selected app with no actions, and omits what the payload lacks', () => {
    show({}, { 'monitoring.history.process.openDetails': 'Open {name}', 'monitoring.processDetail.ariaLabel': 'Details for {name}', 'monitoring.processDetail.live.cpu': 'CPU' });
    fireEvent.click(screen.getByRole('tab', { name: 'CPU' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open game.exe' }));
    const card = screen.getByRole('region', { name: 'Details for game.exe' });
    expect(within(card).getByText('CPU')).toBeInTheDocument();
    expect(within(card).queryAllByRole('button').map(b => b.getAttribute('aria-label'))).toEqual(['app.window.close']);
    expect(card.textContent).not.toMatch(/unavailable|no data|loading|monitoring\.processDetail\.info/i);
    fireEvent.click(within(card).getByRole('button'));
    expect(screen.queryByRole('region', { name: 'Details for game.exe' })).not.toBeInTheDocument();
  });

  it('names the tab itself on Storage and Network, as the page does', () => {
    show();
    fireEvent.click(screen.getByRole('tab', { name: 'Storage' }));
    expect(screen.getAllByText('Storage').length).toBeGreaterThan(1);
  });
});
