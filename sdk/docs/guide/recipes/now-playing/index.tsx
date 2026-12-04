import { useRef } from 'react';
import { mount, useDispatch, useHostAction, useTick, useTopic } from '@hello-nexus/sdk';
import { Stack, Text, Bar, Button, Empty } from '@hello-nexus/sdk/ui';

interface NowPlaying {
  song: { title: string; artist: string; album: string };
  playback: { playing: boolean; positionMs: number; durationMs: number; playbackRate: number };
}

// useTopic pushes on player events. A host older than it has no such export, so the guard
// falls back to polling. The choice is made once per worker, so the hook order never changes.
const useNowPlaying = typeof useTopic === 'function'
  ? () => useTopic<NowPlaying | null>('media.nowPlaying').data
  : () => useHostAction<NowPlaying | null>('media.nowPlaying', { refreshMs: 3000 }).data;

type Transport = 'prev' | 'playpause' | 'next';

function App() {
  const now = useNowPlaying();
  const dispatch = useDispatch();
  // Frames arrive on player events, not every second: note when one arrived and advance the position locally while playing.
  const clock = useTick(now?.playback.playing ? 1000 : null);
  const seen = useRef({ frame: now, at: clock });
  if (seen.current.frame !== now) seen.current = { frame: now, at: clock };
  const press = (action: Transport) => () => { void dispatch('media.transport', { action }); };
  // null means nothing is playing; undefined means no answer yet.
  if (!now) return <Empty title="Nothing playing" hint="Start a song in any player." icon="music" compact />;
  const { song, playback } = now;
  const elapsed = playback.playing ? (clock - seen.current.at) * (playback.playbackRate || 1) : 0;
  const position = Math.min(playback.durationMs || Infinity, playback.positionMs + Math.max(0, elapsed));
  return (
    <Stack direction="column" justify="center" gap={8} padding={12} grow>
      <Text value={song.title} weight="bold" size={16} truncate />
      <Text value={song.artist} tone="text-dim" size={12} truncate />
      <Bar value={position} min={0} max={playback.durationMs || 1} />
      <Stack direction="row" justify="center" gap={8}>
        <Button icon="skip-back" variant="ghost" onPress={press('prev')} />
        <Button icon={playback.playing ? 'pause' : 'play'} onPress={press('playpause')} />
        <Button icon="skip-forward" variant="ghost" onPress={press('next')} />
      </Stack>
    </Stack>
  );
}

mount(App);
