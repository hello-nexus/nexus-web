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
let toggleSeq = 0;
let version = 0;
const listeners = new Set<() => void>();

function emit(next: boolean, bump: boolean) {
  enabledState = next;
  if (bump) version += 1;
  listeners.forEach(l => l());
}

// Re-read on every settings mount (another panel may have changed it) and after a
// toggle settles; a read that a newer toggle overtook is dropped.
function loadEnabled() {
  const seq = toggleSeq;
  fetchService<{ enabled?: boolean }>('/api/media/lyrics-settings')
    .then(res => { if (res && seq === toggleSeq) emit(res.enabled === true, false); })
    .catch(() => {});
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

// Widgets refetch after every stored toggle, never before, so a request never reads the old choice.
// Once the newest toggle settles, the switch re-reads the service: quick toggles can land in any order.
export async function setLyricsEnabled(enabled: boolean): Promise<void> {
  const seq = ++toggleSeq;
  emit(enabled, false);
  const res = await postService<{ enabled?: boolean }>('/api/media/lyrics-settings', { enabled }).catch(() => null);
  if (res) emit(seq === toggleSeq ? enabled : enabledState === true, true);
  if (seq !== toggleSeq) return;
  if (!res) emit(!enabled, false);
  loadEnabled();
}

/** Test seam: forget the mirrored setting. */
export function resetLyricsEnabledForTests() {
  enabledState = null;
  version = 0;
  toggleSeq = 0;
}

const DURATION_GRACE_MS = 1_500;
const LENGTH_JITTER_MS = 1_000;

function isLyrics(value: unknown): value is MediaLyrics {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<MediaLyrics>;
  return Array.isArray(v.lines) && typeof v.plain === 'string';
}

/**
 * Lyrics for the active track, fetched once per song and length; null while loading, on
 * a miss, offline, against an older service, or while the opt-in is off (the
 * service answers 404 without contacting the lyrics source).
 */
export function useMediaLyrics(active: boolean, sourceKey: string, title: string, artist: string, durationMs: number): MediaLyrics | null {
  const localVersion = useSyncExternalStore(subscribe, () => version, () => 0);
  const songKey = active && sourceKey && title ? `${sourceKey}\u001f${title}\u001f${artist}` : '';
  // The service matches on the length, and players often report it a beat after
  // the title: an unknown length waits out a grace period before asking without one.
  // Jitter below LENGTH_JITTER_MS around the length already asked for, and a drop
  // back to 0, keep it; a larger change is a corrected length and refetches.
  const [anchor, setAnchor] = useState({ song: '', ms: 0 });
  const anchored = anchor.song === songKey && anchor.ms > 0
    && (durationMs <= 0 || Math.abs(durationMs - anchor.ms) < LENGTH_JITTER_MS);
  const effectiveMs = anchored ? anchor.ms : Math.max(0, durationMs);
  const seconds = Math.round(effectiveMs / 1000);
  useEffect(() => {
    if (songKey && effectiveMs > 0 && !(anchor.song === songKey && anchor.ms === effectiveMs)) setAnchor({ song: songKey, ms: effectiveMs });
  }, [songKey, effectiveMs, anchor]);
  const [waitedFor, setWaitedFor] = useState('');
  useEffect(() => {
    if (!songKey || seconds > 0) return undefined;
    const id = window.setTimeout(() => setWaitedFor(songKey), DURATION_GRACE_MS);
    return () => window.clearTimeout(id);
  }, [songKey, seconds]);
  const ready = !!songKey && (seconds > 0 || waitedFor === songKey);
  const trackKey = ready ? `${songKey}\u001f${seconds}\u001f${localVersion}` : '';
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

/** Timed lines worth showing, or null when the song has none (miss, instrumental, plain text only). */
export function syncedLyricLines(lyrics: MediaLyrics | null): MediaLyricLine[] | null {
  return lyrics && !lyrics.instrumental && lyrics.lines.length > 0 ? lyrics.lines : null;
}

/**
 * The art/lyrics choice, saved in the widget's config on the panel layout so the
 * tile and its full-screen player share it. A local pick shows at once and
 * yields to the config once the layout echoes a change.
 */
export function useLyricsView(
  config: Record<string, unknown> | undefined,
  onUpdate: ((patch: { lyricsView: boolean }) => void) | undefined,
): [boolean, () => void] {
  const saved = config?.lyricsView === true;
  const [local, setLocal] = useState<boolean | null>(null);
  useEffect(() => { setLocal(null); }, [saved]);
  const value = local ?? saved;
  const toggle = () => {
    setLocal(!value);
    onUpdate?.({ lyricsView: !value });
  };
  return [value, toggle];
}
