import { takeMonitoringApp } from '../../../panel/widgets/monitoring/monitoringRangeNav';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CommandPaletteCtx, type PaletteController } from '../../../search/CommandPaletteContext';
import { WingmanHome } from './WingmanHome';
import { EMPTY_HOME_INPUTS, type HomeInputs } from './homeInsights';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    language: 'en-US',
    t: (key: string, params?: Record<string, string | number>) => (params && Object.keys(params).length > 0 ? `${key} ${JSON.stringify(params)}` : key),
  }),
}));

const state = vi.hoisted(() => ({ inputs: null as unknown as HomeInputs }));
vi.mock('./useHomeInputs', () => ({ useHomeInputs: () => state.inputs }));

const HOUR = 3_600_000;
const NOW = new Date(2026, 11, 11, 12).getTime();
const play = (name: string, hoursAgo: number, hours: number, avgFps = 100) => ({ id: name, gameKey: name, name, store: 'steam', startedUtcMs: NOW - hoursAgo * HOUR, endedUtcMs: NOW - (hoursAgo - hours) * HOUR, avgFps });
const goodInputs = (): HomeInputs => ({
  ...EMPTY_HOME_INPUTS,
  nowMs: NOW,
  fromMs: NOW - 7 * 24 * HOUR,
  apps: [{ name: 'Chrome', avg: 31.2, max: 80, points: [] }, { name: 'Game', avg: 12, max: 50, points: [] }],
  temps: { supported: true, bucketMinutes: 5, retentionDays: 30, episodes: [{ componentId: 'gpu', kind: 'gpu', name: 'GPU', startUtc: new Date(NOW - 3 * HOUR).toISOString(), endUtc: new Date(NOW - 2 * HOUR).toISOString(), peakC: 95, thresholdC: 90 }], series: [{ id: 'gpu', kind: 'gpu', name: 'GPU', points: [{ t: NOW - 3 * HOUR, avg: 70, max: 88 }] }] },
  sessions: [play('Doom', 30, 2), play('Halo', 20, 4)],
  days: [{ date: '2026-12-10', totalMs: HOUR, pickups: 1, apps: [], hourlyMs: Array.from({ length: 24 }, (_, h) => (h === 21 ? HOUR : 0)) }],
});

const goView = vi.fn();
const host = { goView, goSection: vi.fn(), pairPhone: vi.fn() };
const palette = { isOpen: false, open: vi.fn(), close: vi.fn(), toggle: vi.fn(), host } as PaletteController;

const renderHome = (props: Partial<React.ComponentProps<typeof WingmanHome>> = {}, withHost = true) =>
  render(
    <CommandPaletteCtx.Provider value={withHost ? palette : null}>
      <WingmanHome serviceOnline disabled={false} onRun={vi.fn()} {...props} />
    </CommandPaletteCtx.Provider>,
  );

beforeEach(() => {
  state.inputs = goodInputs();
  goView.mockReset();
});

describe('WingmanHome summary', () => {
  it('shows six insight cards with a heading, a value and a detail each', () => {
    renderHome();
    const section = screen.getByRole('region', { name: 'wingman.home.summary.title' });
    expect(within(section).getAllByRole('button')).toHaveLength(6);
    expect(screen.getByText('wingman.home.card.appPeak.title')).toBeInTheDocument();
    expect(screen.getByText('80%')).toBeInTheDocument();
    expect(screen.getByText('wingman.home.card.appPeak.detail {"app":"Chrome"}')).toBeInTheDocument();
    expect(screen.getByText('wingman.home.card.peakTemp.detail {"part":"GPU","day":"Friday"}')).toBeInTheDocument();
  });

  it('shows nothing of the summary when no source has data', () => {
    state.inputs = EMPTY_HOME_INPUTS;
    renderHome();
    expect(screen.queryByText('wingman.home.summary.title')).toBeNull();
    expect(screen.getByText('wingman.home.examples.title')).toBeInTheDocument();
  });

  it('shortens a long app name in the card detail and keeps the full text in the tooltip', async () => {
    const long = `${'A'.repeat(40)} (Build Pipeline)`;
    state.inputs = { ...goodInputs(), apps: [{ name: long, avg: 10, max: 90, points: [] }] };
    renderHome();
    const short = `${'A'.repeat(23)}\u2026`;
    const detail = screen.getByText(`wingman.home.card.appPeak.detail {"app":"${short}"}`);
    expect(detail.className).toMatch(/clamped/);
    fireEvent.pointerEnter(detail, { pointerType: 'mouse' });
    expect(await screen.findByRole('tooltip')).toHaveTextContent(`wingman.home.card.appPeak.detail {"app":"${long}"}`);
  });

  it('names a clickable card for assistive tech with its full text, and shows no tooltip when nothing was shortened', () => {
    renderHome();
    const card = screen.getByRole('button', { name: 'wingman.home.card.appPeak.title: 80%. wingman.home.card.appPeak.detail {"app":"Chrome"}' });
    fireEvent.pointerEnter(screen.getByText('wingman.home.card.appPeak.detail {"app":"Chrome"}'), { pointerType: 'mouse' });
    expect(card).toBeInTheDocument();
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('opens the place a card refers to', () => {
    renderHome();
    fireEvent.click(screen.getByText('wingman.home.card.appPeak.detail {"app":"Chrome"}'));
    expect(goView).toHaveBeenCalledWith('monitoring', 'cpu');
    expect(takeMonitoringApp()).toBe('Chrome');
    fireEvent.click(screen.getByText('wingman.home.card.peakTemp.detail {"part":"GPU","day":"Friday"}'));
    expect(goView).toHaveBeenLastCalledWith('diagnostics', 'cooling');
  });

  it('leaves the cards informational without a navigation host', () => {
    renderHome({}, false);
    expect(screen.queryByRole('button', { name: /wingman\.home\.card/ })).toBeNull();
    expect(screen.getByText('wingman.home.card.appPeak.title')).toBeInTheDocument();
  });
});

describe('WingmanHome examples', () => {
  it('groups the examples as analyze, report, build and tune', () => {
    renderHome();
    for (const group of ['analyze', 'report', 'build', 'tune']) {
      expect(screen.getByRole('group', { name: `wingman.home.group.${group}` })).toBeInTheDocument();
    }
    expect(within(screen.getByRole('group', { name: 'wingman.home.group.tune' })).getAllByRole('button')).toHaveLength(3);
    expect(within(screen.getByRole('group', { name: 'wingman.home.group.analyze' })).getAllByRole('button')).toHaveLength(5);
  });

  it('runs an example prompt with its group', () => {
    const onRun = vi.fn();
    renderHome({ onRun });
    fireEvent.click(screen.getByRole('button', { name: 'wingman.home.example.health' }));
    expect(onRun).toHaveBeenCalledWith('wingman.home.example.health', 'analyze');
    fireEvent.click(screen.getByRole('button', { name: 'wingman.home.example.tempsWidget' }));
    expect(onRun).toHaveBeenLastCalledWith('wingman.home.example.tempsWidget', 'build');
    fireEvent.click(screen.getByRole('button', { name: 'wingman.home.example.quieter' }));
    expect(onRun).toHaveBeenLastCalledWith('wingman.home.example.quieter', 'tune');
  });

  it('grounds examples in the busiest app, hottest part and most played game', () => {
    renderHome();
    expect(screen.getByRole('button', { name: 'wingman.home.example.appCpu {"app":"Chrome"}' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'wingman.home.example.hot {"part":"GPU"}' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'wingman.home.example.gamePerf {"game":"Halo"}' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'wingman.home.example.lightingGame {"game":"Halo"}' })).toBeInTheDocument();
  });

  it('shortens a long name in the example label but sends the full name', () => {
    const long = `${'G'.repeat(40)} (Edition)`;
    state.inputs = { ...goodInputs(), sessions: [play(long, 30, 4)] };
    const onRun = vi.fn();
    renderHome({ onRun });
    const short = `${'G'.repeat(23)}\u2026`;
    fireEvent.click(screen.getByRole('button', { name: `wingman.home.example.gamePerf {"game":"${short}"}` }));
    expect(onRun).toHaveBeenCalledWith(`wingman.home.example.gamePerf {"game":"${long}"}`, 'analyze');
  });

  it('uses the general prompts when the PC has no data', () => {
    state.inputs = EMPTY_HOME_INPUTS;
    renderHome();
    expect(screen.getByRole('button', { name: 'wingman.home.example.appCpuGeneral' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'wingman.home.example.hotGeneral' })).toBeInTheDocument();
  });

  it('disables the examples and shows the blocked state while Wingman Pro cannot run', () => {
    renderHome({ disabled: true, blocked: <p>blocked-gate</p> });
    expect(screen.getByText('blocked-gate')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'wingman.home.example.health' })).toBeDisabled();
  });
});
