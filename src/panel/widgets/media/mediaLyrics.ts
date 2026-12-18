import { useEffect, useState, useSyncExternalStore } from 'react';
import { fetchService, postService } from '../../../api/service';

export interface MediaLyricLine { timeMs: number; text: string }

export interface MediaLyrics {
  instrumental: boolean;
  // Sorted by timeMs; empty when only plain lyrics exist.
  lines: MediaLyricLine[];
  plain: string;
}

// The opt-in is one service setting shared by every panel. This store mirrors
// it for the settings toggle; `version` bumps on a local toggle so mounted
// widgets refetch the current track at once instead of on the next track.
let enabledState: boolean | null = null;
let version = 0;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function emit(next: boolean, bump: boolean) {
  enabledState = next;
  if (bump) version += 1;
  listeners.forEach(l => l());
}

// Re-read on every settings mount: another panel may have changed it.
function loadEnabled() {
  if (loading) return;
  loading = fetchService<{ enabled?: boolean }>('/api/media/lyrics-settings')
    .then(res => { if (res) emit(res.enabled === true, false); })
    .catch(() => {})
    .finally(() => { loading = null; });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Whether the user opted in to lyrics, as the service reports it; false until it answers. */
export function useLyricsEnabled(): boolean {
  useEffect(() => { loadEnabled(); }, []);
  return useSyncExternalStore(subscribe, () => enabledState === true, () => false);
}

// Widgets refetch only after the service stored the choice, so their request never reads the old one.
export async function setLyricsEnabled(enabled: boolean): Promise<void> {
  emit(enabled, false);
  const res = await postService<{ enabled?: boolean }>('/api/media/lyrics-settings', { enabled }).catch(() => null);
  if (res) emit(enabled, true);
  else emit(!enabled, false);
}

/** Test seam: forget the mirrored setting. */
export function resetLyricsEnabledForTests() {
  enabledState = null;
  version = 0;
  loading = null;
}

const DURATION_GRACE_MS = 1_500;

function isLyrics(value: unknown): value is MediaLyrics {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<MediaLyrics>;
  return Array.isArray(v.lines) && typeof v.plain === 'string';
}

/**
 * Lyrics for the active track, fetched once per track; null while loading, on
 * a miss, offline, against an older service, or while the opt-in is off (the
 * service answers 404 without contacting the lyrics source).
 */
export function useMediaLyrics(active: boolean, sourceKey: string, title: string, artist: string, durationMs: number): MediaLyrics | null {
  const localVersion = useSyncExternalStore(subscribe, () => version, () => 0);
  const songKey = active && sourceKey && title ? `${sourceKey}\u001f${title}\u001f${artist}` : '';
  // Players often report the length a beat after the title; the service matches on it,
  // so the request waits for it (or the grace period), and a later length never refetches.
  const hasDuration = durationMs > 0;
  const [waitedFor, setWaitedFor] = useState('');
  useEffect(() => {
    if (!songKey || hasDuration) return undefined;
    const id = window.setTimeout(() => setWaitedFor(songKey), DURATION_GRACE_MS);
    return () => window.clearTimeout(id);
  }, [songKey, hasDuration]);
  const [readyFor, setReadyFor] = useState('');
  const ready = !!songKey && (readyFor === songKey || hasDuration || waitedFor === songKey);
  useEffect(() => { if (ready && songKey) setReadyFor(songKey); }, [ready, songKey]);
  const trackKey = ready ? `${songKey}\u001f${localVersion}` : '';
  const [result, setResult] = useState<{ key: string; lyrics: MediaLyrics | null }>({ key: '', lyrics: null });

  useEffect(() => {
    if (!trackKey) return undefined;
    let cancelled = false;
    // Deferred so a throw inside the request path lands in .catch, never in render.
    Promise.resolve()
      .then(() => fetchService<unknown>(`/api/media/${encodeURIComponent(sourceKey)}/lyrics`))
      .then(res => { if (!cancelled) setResult({ key: trackKey, lyrics: isLyrics(res) ? res : null }); })
      .catch(() => { if (!cancelled) setResult({ key: trackKey, lyrics: null }); });
    return () => { cancelled = true; };
    // sourceKey is part of trackKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackKey]);

  return trackKey && result.key === trackKey ? result.lyrics : null;
}

// Floor between two line changes, keeping a dense LRC far below the panel's frame-rate cap.
const MIN_LINE_STEP_MS = 100;

/** Index of the line at positionMs: the last line whose time has passed, -1 before the first. */
export function lyricLineIndex(lines: MediaLyricLine[], positionMs: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].timeMs <= positionMs) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

/**
 * The current synced line, advanced by one timer per line change rather than a
 * frame loop. positionMs/playing are the media frame's anchor; a new anchor
 * (seek, pause, track change) re-schedules.
 */
export function useLyricLine(lines: MediaLyricLine[] | null, positionMs: number, playing: boolean): number {
  // Seeded on mount so the first paint already shows the right line.
  const [index, setIndex] = useState(() => (lines ? lyricLineIndex(lines, positionMs) : -1));

  useEffect(() => {
    if (!lines || lines.length === 0) {
      setIndex(-1);
      return undefined;
    }
    const anchorAt = performance.now();
    const now = () => positionMs + (playing ? performance.now() - anchorAt : 0);
    let timer = 0;
    const step = () => {
      const pos = now();
      const i = lyricLineIndex(lines, pos);
      setIndex(i);
      if (!playing || i + 1 >= lines.length) return;
      const wait = Math.max(MIN_LINE_STEP_MS, lines[i + 1].timeMs - pos);
      timer = window.setTimeout(step, wait);
    };
    step();
    return () => window.clearTimeout(timer);
  }, [lines, positionMs, playing]);

  return index;
}
