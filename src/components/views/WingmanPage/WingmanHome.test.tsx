import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WingmanHome } from './WingmanHome';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    language: 'en-US',
    t: (key: string, params?: Record<string, string | number>) => (params ? `${key} ${JSON.stringify(params)}` : key),
  }),
}));

const data = vi.hoisted(() => ({
  apps: { apps: [] as unknown[], supported: true },
  temps: { data: null as unknown },
  guard: { guard: null as unknown },
  fps: { supported: true, gamesByKey: new Map<string, unknown>() },
}));
vi.mock('../../../hooks/useMetricHistoryApps', () => ({ useMetricHistoryApps: () => data.apps }));
vi.mock('../../../hooks/useDiagnosticsTemperatures', () => ({ useDiagnosticsTemperatures: () => data.temps }));
vi.mock('../../../hooks/useThermalGuard', () => ({ useThermalGuard: () => data.guard }));
vi.mock('../../../hooks/useFpsGames', () => ({ useFpsGames: () => data.fps }));

const goodApps = [{ name: 'Chrome', avg: 31.2, max: 80, points: [] }, { name: 'Game', avg: 12, max: 50, points: [] }];
const goodTemps = { supported: true, bucketMinutes: 5, retentionDays: 30, episodes: [], series: [{ id: 'cpu', kind: 'cpu', name: 'CPU', points: [{ t: 0, avg: 70, max: 88 }] }] };
const goodGuard = { lastTrip: { atUtcMs: Date.now() - 1000, peakC: 96, reason: 'limit', escalated: false, endedAtUtcMs: Date.now() } };
const goodGames = new Map([['g', { gameKey: 'g', name: 'Doom', sessions: 2, focusedSec: 7200, avgFps: 120 }]]);

beforeEach(() => {
  data.apps = { apps: [], supported: true };
  data.temps = { data: null };
  data.guard = { guard: null };
  data.fps = { supported: true, gamesByKey: new Map() };
});

const renderHome = (props: Partial<React.ComponentProps<typeof WingmanHome>> = {}) =>
  render(<WingmanHome serviceOnline disabled={false} onRun={vi.fn()} {...props} />);

describe('WingmanHome summary', () => {
  it('shows nothing of the summary when no source has data', () => {
    renderHome();
    expect(screen.queryByText('wingman.home.summary.title')).toBeNull();
    expect(screen.getByText('wingman.home.examples.title')).toBeInTheDocument();
  });

  it('shows the busiest apps', () => {
    data.apps = { apps: goodApps, supported: true };
    renderHome();
    expect(screen.getByText('Chrome')).toBeInTheDocument();
    expect(screen.getByText('wingman.home.apps.value {"percent":"31"}')).toBeInTheDocument();
  });

  it('hides the busiest apps when monitoring history is unsupported', () => {
    data.apps = { apps: goodApps, supported: false };
    renderHome();
    expect(screen.queryByText('Chrome')).toBeNull();
  });

  it('shows the hottest reading, and hides it when unsupported', () => {
    data.temps = { data: goodTemps };
    const { unmount } = renderHome();
    expect(screen.getByText('88°C')).toBeInTheDocument();
    expect(screen.getByText('wingman.home.hottest.label {"part":"CPU"}')).toBeInTheDocument();
    unmount();
    data.temps = { data: { ...goodTemps, supported: false } };
    renderHome();
    expect(screen.queryByText('88°C')).toBeNull();
  });

  it('shows a handled thermal trip, and nothing while the trip is still active', () => {
    data.guard = { guard: goodGuard };
    const { unmount } = renderHome();
    expect(screen.getByText('96°C')).toBeInTheDocument();
    unmount();
    data.guard = { guard: { lastTrip: { ...goodGuard.lastTrip, endedAtUtcMs: null } } };
    renderHome();
    expect(screen.queryByText('96°C')).toBeNull();
  });

  it('shows gaming, and hides it when capture is unsupported or empty', () => {
    data.fps = { supported: true, gamesByKey: goodGames };
    const { unmount } = renderHome();
    expect(screen.getByText('wingman.home.gaming.value {"hours":"2"}')).toBeInTheDocument();
    unmount();
    data.fps = { supported: false, gamesByKey: goodGames };
    renderHome();
    expect(screen.queryByText(/wingman\.home\.gaming\.value/)).toBeNull();
  });
});

describe('WingmanHome examples', () => {
  it('runs an example prompt with its group', () => {
    const onRun = vi.fn();
    renderHome({ onRun });
    fireEvent.click(screen.getByRole('button', { name: 'wingman.home.example.hot' }));
    expect(onRun).toHaveBeenCalledWith('wingman.home.example.hot', 'analyze');
    fireEvent.click(screen.getByRole('button', { name: 'wingman.home.example.tempsWidget' }));
    expect(onRun).toHaveBeenLastCalledWith('wingman.home.example.tempsWidget', 'build');
  });

  it('grounds the first analysis in the busiest app', () => {
    data.apps = { apps: goodApps, supported: true };
    renderHome();
    expect(screen.getByRole('button', { name: 'wingman.home.example.appCpu {"app":"Chrome"}' })).toBeInTheDocument();
  });

  it('disables the examples and shows the blocked state while Wingman Pro cannot run', () => {
    renderHome({ disabled: true, blocked: <p>blocked-gate</p> });
    expect(screen.getByText('blocked-gate')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'wingman.home.example.hot' })).toBeDisabled();
  });
});
