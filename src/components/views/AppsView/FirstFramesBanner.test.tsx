import { useRef, type CSSProperties } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FpsGameSummary, GameReportSummary } from '../../../api/fps';
import type { OnboardingHint } from '../../../hooks/useOnboardingHint';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, string | number>) => (
      vars ? `${key}(${Object.entries(vars).map(([k, v]) => `${k}=${v}`).join(',')})` : key
    ),
  }),
}));

let hint: OnboardingHint;
vi.mock('../../../hooks/useOnboardingHint', () => ({
  useOnboardingHint: () => hint,
}));

let games: FpsGameSummary[] = [];
vi.mock('../../../hooks/useFpsGames', () => ({
  useFpsGames: () => ({ supported: true, gamesByKey: new Map(games.map(g => [g.gameKey, g])), refetch: () => {} }),
}));

let reports: GameReportSummary[] = [];
vi.mock('../../../api/fps', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../api/fps')>()),
  fetchGameReports: () => Promise.resolve({ reports }),
}));

const requestOpenFramesGameMock = vi.fn();
vi.mock('../../../panel/widgets/frames/framesNav', () => ({
  requestOpenFramesGame: (gameKey: string) => requestOpenFramesGameMock(gameKey),
}));

import { FirstFramesBanner } from './FirstFramesBanner';

const GRID_ROOT_STYLE = { '--panel-cell-size': '90px', '--panel-gap': '8px' } as CSSProperties;

function Harness() {
  const hostRef = useRef<HTMLDivElement>(null);
  return (
    <>
      <FirstFramesBanner gridHostRef={hostRef} />
      <div ref={hostRef}><div style={GRID_ROOT_STYLE} /></div>
    </>
  );
}

function game(gameKey: string, name: string, sessions: number, lastPlayedUtcMs: number): FpsGameSummary {
  return { gameKey, name, store: 'steam', sessions, focusedSec: 600, avgFps: 120, p1Fps: 90, p99Fps: 140, minFps: 60, maxFps: 150, lastPlayedUtcMs };
}

function report(gameKey: string, gameName: string, startedUtcMs: number): GameReportSummary {
  return { id: `r${startedUtcMs}`, gameKey, gameName, store: 'steam', startedUtcMs, endedUtcMs: startedUtcMs + 1000, focusedSec: 600, avgFps: 120, low1Fps: 90, maxCpuTemp: 60, maxGpuTemp: 70 };
}

beforeEach(() => {
  vi.clearAllMocks();
  hint = { dismissed: false, dismiss: vi.fn() };
  games = [game('steam:1', 'Half-Life 3', 1, 1000)];
  reports = [report('steam:1', 'Half-Life 3', 1000)];
});

describe('FirstFramesBanner', () => {
  it('names the first recorded game and opens it in Frames, closing for good', async () => {
    render(<Harness />);
    expect(await screen.findByText('dashboard.banner.frames.body(game=Half-Life 3)')).toBeInTheDocument();

    fireEvent.click(screen.getByText('dashboard.banner.frames.open'));

    expect(hint.dismiss).toHaveBeenCalledTimes(1);
    expect(requestOpenFramesGameMock).toHaveBeenCalledWith('steam:1');
  });

  it('closes for good on X without opening Frames', async () => {
    render(<Harness />);
    fireEvent.click(await screen.findByRole('button', { name: 'dashboard.banner.dismiss' }));
    expect(hint.dismiss).toHaveBeenCalledTimes(1);
    expect(requestOpenFramesGameMock).not.toHaveBeenCalled();
  });

  it('uses the first-game copy with exactly one session in total', async () => {
    render(<Harness />);
    expect(await screen.findByText('dashboard.banner.frames.title')).toBeInTheDocument();
    expect(screen.getByText('dashboard.banner.frames.body(game=Half-Life 3)')).toBeInTheDocument();
  });

  it('stays hidden until the game list holds the report game', async () => {
    games = [];
    render(<Harness />);
    await act(async () => {});
    expect(screen.queryByText('dashboard.banner.frames.title')).not.toBeInTheDocument();
    expect(screen.queryByText('dashboard.banner.frames.titleMany')).not.toBeInTheDocument();
  });

  it('uses the sessions-are-in-Frames copy and opens the newest report game for existing players, with no session cap', async () => {
    games = [game('steam:1', 'Half-Life 3', 40, 1000), game('steam:2', 'Portal 3', 25, 2000)];
    reports = [report('steam:1', 'Half-Life 3', 1000), report('steam:2', 'Portal 3', 3000)];
    render(<Harness />);
    expect(await screen.findByText('dashboard.banner.frames.titleMany')).toBeInTheDocument();
    expect(screen.getByText('dashboard.banner.frames.bodyMany(game=Portal 3)')).toBeInTheDocument();

    fireEvent.click(screen.getByText('dashboard.banner.frames.open'));
    expect(hint.dismiss).toHaveBeenCalledTimes(1);
    expect(requestOpenFramesGameMock).toHaveBeenCalledWith('steam:2');
  });

  it('stays hidden with no detailed report, once dismissed, or before the service answers', async () => {
    reports = [];
    const { rerender } = render(<Harness />);
    await act(async () => {});
    expect(screen.queryByText('dashboard.banner.frames.title')).not.toBeInTheDocument();
    expect(screen.queryByText('dashboard.banner.frames.titleMany')).not.toBeInTheDocument();

    reports = [report('steam:1', 'Half-Life 3', 1000)];
    hint = { dismissed: true, dismiss: vi.fn() };
    rerender(<Harness />);
    await act(async () => {});
    expect(screen.queryByText('dashboard.banner.frames.title')).not.toBeInTheDocument();

    hint = { dismissed: null, dismiss: vi.fn() };
    rerender(<Harness />);
    await act(async () => {});
    expect(screen.queryByText('dashboard.banner.frames.title')).not.toBeInTheDocument();
  });
});
