import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, act, renderHook, screen, waitFor } from '@testing-library/react';
import type { MediaSession } from '../../../hooks/useMedia';

const fetchService = vi.fn();
const postService = vi.fn();
vi.mock('../../../api/service', () => ({
  fetchService: (path: string) => fetchService(path),
  postService: (path: string, body: unknown) => postService(path, body),
  fetchServiceBlob: async () => null,
}));

let current: MediaSession;
vi.mock('../../../hooks/useMedia', () => ({
  useMedia: () => ({ sessions: { Spotify: current } }),
  controlMedia: vi.fn(),
}));
vi.mock('../../../hooks/useSystemVolume', () => ({
  useSystemVolume: () => ({
    state: { supported: false, volume: 0, muted: false },
    previewVolume: vi.fn(), commitVolume: vi.fn(), setMuted: vi.fn(),
  }),
}));

const { lyricLineIndex, useLyricLine, useMediaLyrics, useLyricsEnabled, setLyricsEnabled, resetLyricsEnabledForTests } = await import('./mediaLyrics');
const { MediaWidget } = await import('./MediaWidget');

const LINES = [
  { timeMs: 1_000, text: 'One' },
  { timeMs: 3_000, text: '' },
  { timeMs: 5_000, text: 'Three' },
];

function session(positionMs = 0, playing = true): MediaSession {
  return {
    sourceAppName: 'Spotify',
    song: { title: 'Song', artist: 'Artist', album: 'Album' },
    playback: { playing, stopped: false, positionMs, durationMs: 200_000 },
    controls: { isPlayEnabled: true, isPauseEnabled: true, isNextEnabled: true, isPrevEnabled: true },
  } as MediaSession;
}

function renderTile(size: string) {
  const widget = { id: 'm', type: 'media', size, col: 0, row: 0, config: {} };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return render(<MediaWidget widget={widget as any} surface="y70" />);
}

beforeEach(() => {
  current = session();
  fetchService.mockReset();
  postService.mockReset();
  resetLyricsEnabledForTests();
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('lyricLineIndex', () => {
  it('is the last line already reached', () => {
    expect(lyricLineIndex(LINES, 0)).toBe(-1);
    expect(lyricLineIndex(LINES, 1_000)).toBe(0);
    expect(lyricLineIndex(LINES, 4_999)).toBe(1);
    expect(lyricLineIndex(LINES, 60_000)).toBe(2);
    expect(lyricLineIndex([], 5)).toBe(-1);
  });
});

describe('useLyricLine', () => {
  it('advances on one timer per line and stops when paused', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { result, rerender } = renderHook(({ pos, playing }) => useLyricLine(LINES, pos, playing), {
      initialProps: { pos: 0, playing: true },
    });
    expect(result.current).toBe(-1);
    act(() => { vi.advanceTimersByTime(1_000); });
    expect(result.current).toBe(0);
    act(() => { vi.advanceTimersByTime(2_000); });
    expect(result.current).toBe(1);
    rerender({ pos: 3_500, playing: false });
    act(() => { vi.advanceTimersByTime(10_000); });
    expect(result.current).toBe(1);
  });

  it('updates at most ten times a second however dense the lines are', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const dense = Array.from({ length: 1_000 }, (_, i) => ({ timeMs: i * 5, text: `l${i}` }));
    let renders = 0;
    renderHook(() => { renders += 1; return useLyricLine(dense, 0, true); });
    const before = renders;
    act(() => { vi.advanceTimersByTime(1_000); });
    expect(renders - before).toBeLessThanOrEqual(11);
  });
});

describe('media tile lyrics', () => {
  it('keeps the album line and shows no lyric row while the service has none (opt-in off)', async () => {
    fetchService.mockResolvedValue(null);
    const { container } = renderTile('4x2');
    await waitFor(() => expect(fetchService).toHaveBeenCalledWith('/api/media/Spotify/lyrics'));
    expect(screen.getByText('Album')).toBeTruthy();
    expect(container.querySelector('[data-testid="media-lyrics"]')).toBeNull();
  });

  it('replaces the album line with the current synced line', async () => {
    current = session(1_500);
    fetchService.mockResolvedValue({ instrumental: false, lines: LINES, plain: '' });
    renderTile('4x2');
    await screen.findByText('One');
    expect(screen.queryByText('Album')).toBeNull();
  });

  it('shows current and next line on 2x4', async () => {
    current = session(1_500);
    fetchService.mockResolvedValue({ instrumental: false, lines: LINES, plain: '' });
    renderTile('2x4');
    await screen.findByText('One');
    expect(screen.getByText('♪')).toBeTruthy();
  });

  it('never asks for lyrics on 2x2', async () => {
    fetchService.mockResolvedValue({ instrumental: false, lines: LINES, plain: '' });
    renderTile('2x2');
    await act(async () => { await Promise.resolve(); });
    expect(fetchService).not.toHaveBeenCalled();
  });

  it('ignores a non-lyrics answer such as an older service SPA fallback', async () => {
    fetchService.mockRejectedValue(new SyntaxError('Unexpected token <'));
    const { container } = renderTile('4x4');
    await waitFor(() => expect(fetchService).toHaveBeenCalled());
    expect(screen.getByText('Album')).toBeTruthy();
    expect(container.querySelector('[data-testid="media-lyrics"]')).toBeNull();
  });
});

describe('useMediaLyrics', () => {
  it('waits for the track length and asks again only when the length changes', async () => {
    fetchService.mockResolvedValue(null);
    const { rerender } = renderHook(({ d }) => useMediaLyrics(true, 'Spotify', 'Song', 'Artist', d), { initialProps: { d: 0 } });
    await act(async () => { await Promise.resolve(); });
    expect(fetchService).not.toHaveBeenCalled();
    rerender({ d: 200_000 });
    await waitFor(() => expect(fetchService).toHaveBeenCalledTimes(1));
    rerender({ d: 200_200 });
    await act(async () => { await Promise.resolve(); });
    expect(fetchService).toHaveBeenCalledTimes(1);
    // A stale length from the previous song, corrected a moment later.
    rerender({ d: 231_000 });
    await waitFor(() => expect(fetchService).toHaveBeenCalledTimes(2));
  });

  it('keeps the asked length through jitter and a drop to 0', async () => {
    fetchService.mockResolvedValue(null);
    const { rerender } = renderHook(({ d }) => useMediaLyrics(true, 'Spotify', 'Song', 'Artist', d), { initialProps: { d: 200_499 } });
    await waitFor(() => expect(fetchService).toHaveBeenCalledTimes(1));
    for (const d of [200_501, 199_600, 0, 200_900]) {
      rerender({ d });
      await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    }
    expect(fetchService).toHaveBeenCalledTimes(1);
  });

  it('a failed newest toggle still refetches for an older toggle the service stored', async () => {
    fetchService.mockImplementation(async (path: string) => (path === '/api/media/lyrics-settings' ? { enabled: true } : null));
    let resolveA: (v: unknown) => void = () => {};
    let rejectB: (e: unknown) => void = () => {};
    postService
      .mockReturnValueOnce(new Promise(r => { resolveA = r; }))
      .mockReturnValueOnce(new Promise((_, j) => { rejectB = j; }));
    renderHook(() => useMediaLyrics(true, 'Spotify', 'Song', 'Artist', 200_000));
    await waitFor(() => expect(fetchService).toHaveBeenCalledTimes(1));

    let a: Promise<void> = Promise.resolve();
    let b: Promise<void> = Promise.resolve();
    act(() => { a = setLyricsEnabled(true); b = setLyricsEnabled(false); });
    await act(async () => { resolveA({ enabled: true }); await a; rejectB(new Error('offline')); await b; });

    await waitFor(() => expect(fetchService.mock.calls.filter(([p]) => p === '/api/media/Spotify/lyrics')).toHaveLength(2));
    await waitFor(() => expect(fetchService).toHaveBeenCalledWith('/api/media/lyrics-settings'));
  });

  it('refetches when a new song corrects a stale length two seconds off', async () => {
    fetchService.mockResolvedValue(null);
    const { rerender } = renderHook(({ d }) => useMediaLyrics(true, 'Spotify', 'Song', 'Artist', d), { initialProps: { d: 200_000 } });
    await waitFor(() => expect(fetchService).toHaveBeenCalledTimes(1));
    rerender({ d: 202_000 });
    await waitFor(() => expect(fetchService).toHaveBeenCalledTimes(2));
  });

  it('refetches when a stale length is corrected by one second', async () => {
    fetchService.mockResolvedValue(null);
    const { rerender } = renderHook(({ d }) => useMediaLyrics(true, 'Spotify', 'Song', 'Artist', d), { initialProps: { d: 200_000 } });
    await waitFor(() => expect(fetchService).toHaveBeenCalledTimes(1));
    rerender({ d: 201_000 });
    await waitFor(() => expect(fetchService).toHaveBeenCalledTimes(2));
  });

  it('asks without a length after the grace period', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fetchService.mockResolvedValue(null);
    renderHook(() => useMediaLyrics(true, 'Spotify', 'Song', 'Artist', 0));
    await act(async () => { vi.advanceTimersByTime(2_000); await Promise.resolve(); await Promise.resolve(); });
    expect(fetchService).toHaveBeenCalledTimes(1);
  });

  it('refetches the current track only after the service stored the toggle', async () => {
    fetchService.mockResolvedValue(null);
    let resolvePost: (v: unknown) => void = () => {};
    postService.mockReturnValue(new Promise(r => { resolvePost = r; }));
    renderHook(() => useMediaLyrics(true, 'Spotify', 'Song', 'Artist', 200_000));
    await waitFor(() => expect(fetchService).toHaveBeenCalledTimes(1));

    let toggled: Promise<void> = Promise.resolve();
    act(() => { toggled = setLyricsEnabled(true); });
    await act(async () => { await Promise.resolve(); });
    expect(fetchService).toHaveBeenCalledTimes(1);

    await act(async () => { resolvePost({ enabled: true }); await toggled; });
    await waitFor(() => expect(fetchService.mock.calls.filter(([p]) => p === '/api/media/Spotify/lyrics')).toHaveLength(2));
  });
});

describe('useLyricsEnabled', () => {
  it('drops a settings read that a newer toggle overtook', async () => {
    let resolveRead: (v: unknown) => void = () => {};
    fetchService.mockReturnValueOnce(new Promise(r => { resolveRead = r; })).mockResolvedValue({ enabled: false });
    postService.mockResolvedValue({ enabled: false });
    const { result } = renderHook(() => useLyricsEnabled());
    await act(async () => { await setLyricsEnabled(false); });
    await act(async () => { resolveRead({ enabled: true }); await Promise.resolve(); });
    expect(result.current).toBe(false);
  });
});
