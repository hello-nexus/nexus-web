import { mount, useDispatch, useLocalState, useTopic } from '@hello-nexus/sdk';
import { Stack, Text, Image, Slider, Empty } from '@hello-nexus/sdk/ui';

interface NowPlaying {
  albumArt: string | null;
  song: { title: string; artist: string };
  playback: { positionMs: number; durationMs: number };
  controls: { isSeekEnabled: boolean };
}

function App() {
  const now = useTopic<NowPlaying | null>('media.nowPlaying').data;
  const dispatch = useDispatch();
  // dragging holds the slider's own value while a finger or pointer is down.
  const [s, set] = useLocalState({ dragging: false, at: 0 });
  if (!now) return <Empty title="Nothing playing" icon="music" compact />;
  const { song, playback, controls } = now;
  return (
    <Stack direction="row" align="center" gap={12} padding={12} grow>
      {/* albumArt is a data: URL, or null when the player has no art. */}
      {now.albumArt ? <Image src={now.albumArt} alt={song.title} width={96} height={96} radius={8} /> : null}
      <Stack direction="column" gap={6} grow>
        <Text value={song.title} weight="bold" truncate />
        <Text value={song.artist} tone="text-dim" size={12} truncate />
        <Slider
          value={s.dragging ? s.at : playback.positionMs}
          min={0}
          max={playback.durationMs || 1}
          step={1000}
          disabled={!controls.isSeekEnabled}
          onInput={(v) => set({ dragging: true, at: v })}
          onChange={(v) => { set({ dragging: false }); void dispatch('media.seek', { positionMs: Math.round(v) }); }}
        />
      </Stack>
    </Stack>
  );
}

mount(App);
