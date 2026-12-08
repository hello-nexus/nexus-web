import { useRef, type CSSProperties } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FpsGameSummary } from '../../../api/fps';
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

beforeEach(() => {
  vi.clearAllMocks();
  hint = { dismissed: false, dismiss: vi.fn() };
  games = [game('steam:1', 'Half-Life 3', 1, 1000)];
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

  it('stays hidden with nothing recorded, once dismissed, before the service answers, or for an existing history', () => {
    games = [];
    const { rerender } = render(<Harness />);
    expect(screen.queryByText('dashboard.banner.frames.title')).not.toBeInTheDocument();

    games = [game('steam:1', 'Half-Life 3', 1, 1000)];
    hint = { dismissed: true, dismiss: vi.fn() };
    rerender(<Harness />);
    expect(screen.queryByText('dashboard.banner.frames.title')).not.toBeInTheDocument();

    hint = { dismissed: null, dismiss: vi.fn() };
    rerender(<Harness />);
    expect(screen.queryByText('dashboard.banner.frames.title')).not.toBeInTheDocument();

    hint = { dismissed: false, dismiss: vi.fn() };
    games = [game('steam:1', 'Half-Life 3', 3, 1000), game('steam:2', 'Portal 3', 1, 2000)];
    rerender(<Harness />);
    expect(screen.queryByText('dashboard.banner.frames.title')).not.toBeInTheDocument();
  });
});
