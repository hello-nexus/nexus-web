import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WingmanHome } from './WingmanHome';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    language: 'en-US',
    t: (key: string, params?: Record<string, string | number>) => (params ? `${key} ${JSON.stringify(params)}` : key),
  }),
}));

const data = vi.hoisted(() => ({
  apps: { apps: [] as unknown[], supported: true, mocked: false },
  temps: { data: null as unknown, mocked: false },
  guard: null as unknown,
  sessions: [] as unknown[],
}));
vi.mock('../../../hooks/useMetricHistoryApps', () => ({ useMetricHistoryApps: () => data.apps }));
vi.mock('../../../hooks/useDiagnosticsTemperatures', () => ({ useDiagnosticsTemperatures: () => data.temps }));
vi.mock('../../../api/cooling', () => ({ fetchGuard: async () => data.guard }));
const fpsApi = vi.hoisted(() => ({ fetchFpsSessionsInRange: vi.fn() }));
vi.mock('../../../api/fps', () => fpsApi);

const goodApps = [{ name: 'Chrome', avg: 31.24, max: 80, points: [] }, { name: 'Game', avg: 12, max: 50, points: [] }];
const goodTemps = { supported: true, bucketMinutes: 5, retentionDays: 30, episodes: [], series: [{ id: 'cpu', kind: 'cpu', name: 'CPU', points: [{ t: 0, avg: 70, max: 88.4 }] }] };
const goodGuard = () => ({ lastTrip: { atUtcMs: Date.now() - 1000, peakC: 96, reason: 'limit', escalated: false, endedAtUtcMs: Date.now() } });
const goodSessions = () => [{ id: 's1', gameKey: 'doom', name: 'Doom', store: 'steam', startedUtcMs: Date.now() - 3 * 3_600_000, endedUtcMs: Date.now() - 3_600_000, avgFps: 120 }];

beforeEach(() => {
  data.apps = { apps: [], supported: true, mocked: false };
  data.temps = { data: null, mocked: false };
  data.guard = null;
  data.sessions = [];
  fpsApi.fetchFpsSessionsInRange.mockReset();
  fpsApi.fetchFpsSessionsInRange.mockImplementation(async () => ({ sessions: data.sessions }));
});

const renderHome = (props: Partial<React.ComponentProps<typeof WingmanHome>> = {}) =>
  render(<WingmanHome serviceOnline disabled={false} onRun={vi.fn()} {...props} />);

describe('WingmanHome summary', () => {
  it('shows nothing of the summary when no source has data', () => {
    renderHome();
    expect(screen.queryByText('wingman.home.summary.title')).toBeNull();
    expect(screen.getByText('wingman.home.examples.title')).toBeInTheDocument();
  });

  it('shows the busiest apps with one decimal', () => {
    data.apps = { apps: goodApps, supported: true, mocked: false };
    renderHome();
    expect(screen.getByText('Chrome')).toBeInTheDocument();
    expect(screen.getByText('wingman.home.apps.value {"percent":"31.2"}')).toBeInTheDocument();
  });

  it('hides the busiest apps when unsupported or sample data', () => {
    data.apps = { apps: goodApps, supported: false, mocked: false };
    const { unmount } = renderHome();
    expect(screen.queryByText('Chrome')).toBeNull();
    unmount();
    data.apps = { apps: goodApps, supported: true, mocked: true };
    renderHome();
    expect(screen.queryByText('Chrome')).toBeNull();
  });

  it('shows the hottest reading, and hides it when unsupported or sample data', () => {
    data.temps = { data: goodTemps, mocked: false };
    const { unmount } = renderHome();
    expect(screen.getByText('88°C')).toBeInTheDocument();
    expect(screen.getByText('wingman.home.hottest.label {"part":"CPU"}')).toBeInTheDocument();
    unmount();
    data.temps = { data: { ...goodTemps, supported: false }, mocked: false };
    const second = renderHome();
    expect(screen.queryByText('88°C')).toBeNull();
    second.unmount();
    data.temps = { data: goodTemps, mocked: true };
    renderHome();
    expect(screen.queryByText('88°C')).toBeNull();
  });

  it('shows a handled thermal trip once fetched, and nothing while the trip is still active', async () => {
    data.guard = goodGuard();
    const { unmount } = renderHome();
    expect(await screen.findByText('96°C')).toBeInTheDocument();
    unmount();
    data.guard = { lastTrip: { ...goodGuard().lastTrip, endedAtUtcMs: null } };
    renderHome();
    await waitFor(() => expect(screen.queryByText('96°C')).toBeNull());
  });

  it('shows this week of play from the sessions, and hides it with none', async () => {
    data.sessions = goodSessions();
    const { unmount } = renderHome();
    expect(await screen.findByText('2h 0m')).toBeInTheDocument();
    expect(screen.getByText('wingman.home.gaming.label {"game":"Doom","fps":"120"}')).toBeInTheDocument();
    unmount();
    data.sessions = [];
    renderHome();
    await waitFor(() => expect(fpsApi.fetchFpsSessionsInRange).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(/wingman\.home\.gaming\.label/)).toBeNull();
  });

  it('leaves out the FPS when the sessions report none', async () => {
    data.sessions = goodSessions().map(s => ({ ...s, avgFps: 0 }));
    renderHome();
    expect(await screen.findByText('wingman.home.gaming.labelNoFps {"game":"Doom"}')).toBeInTheDocument();
  });

  it('asks for the sessions once, and does not ask again after a failure', async () => {
    fpsApi.fetchFpsSessionsInRange.mockRejectedValue(new Error('offline'));
    vi.useFakeTimers();
    try {
      renderHome();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(fpsApi.fetchFpsSessionsInRange).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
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
    data.apps = { apps: goodApps, supported: true, mocked: false };
    renderHome();
    expect(screen.getByRole('button', { name: 'wingman.home.example.appCpu {"app":"Chrome"}' })).toBeInTheDocument();
  });

  it('disables the examples and shows the blocked state while Wingman Pro cannot run', () => {
    renderHome({ disabled: true, blocked: <p>blocked-gate</p> });
    expect(screen.getByText('blocked-gate')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'wingman.home.example.hot' })).toBeDisabled();
  });
});
