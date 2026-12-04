import { mount, useDispatch, useHostAction, useTopic } from '@hello-nexus/sdk';
import { Stack, Text, Bar, Button, Empty } from '@hello-nexus/sdk/ui';

interface NowPlaying {
  song: { title: string; artist: string; album: string };
  playback: { playing: boolean; positionMs: number; durationMs: number };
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
  const press = (action: Transport) => () => { void dispatch('media.transport', { action }); };
  // null means nothing is playing; undefined means no answer yet.
  if (!now) return <Empty title="Nothing playing" hint="Start a song in any player." icon="music" compact />;
  const { song, playback } = now;
  return (
    <Stack direction="column" justify="center" gap={8} padding={12} grow>
      <Text value={song.title} weight="bold" size={16} truncate />
      <Text value={song.artist} tone="text-dim" size={12} truncate />
      <Bar value={playback.positionMs} min={0} max={playback.durationMs || 1} />
      <Stack direction="row" justify="center" gap={8}>
        <Button icon="skip-back" variant="ghost" onPress={press('prev')} />
        <Button icon={playback.playing ? 'pause' : 'play'} onPress={press('playpause')} />
        <Button icon="skip-forward" variant="ghost" onPress={press('next')} />
      </Stack>
    </Stack>
  );
}

mount(App);
