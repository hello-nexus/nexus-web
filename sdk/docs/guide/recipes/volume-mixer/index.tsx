import { mount, useDispatch, useHostAction, useTopic } from '@hello-nexus/sdk';
import { Stack, Slider, Toggle } from '@hello-nexus/sdk/ui';

interface Level { supported: boolean; volume: number; muted: boolean }

function App() {
  const speaker = useTopic<Level>('audio.volume').data;
  // The microphone has no push topic, so it is read on a timer.
  const mic = useHostAction<Level>('audio.mic', { refreshMs: 3000 }).data;
  const dispatch = useDispatch();
  return (
    <Stack direction="column" justify="center" gap={8} padding={12} grow>
      <Slider
        value={Math.round((speaker?.volume ?? 0) * 100)}
        min={0}
        max={100}
        step={1}
        label="Volume"
        disabled={!speaker?.supported}
        onChange={(v) => { void dispatch('media.setVolume', { value: v / 100 }); }}
      />
      <Toggle label="Mute speakers" value={speaker?.muted ?? false} onChange={(muted) => { void dispatch('audio.setMute', { muted }); }} />
      <Toggle label="Mute microphone" value={mic?.muted ?? false} disabled={!mic?.supported} onChange={(muted) => { void dispatch('audio.setMicMute', { muted }); }} />
    </Stack>
  );
}

mount(App);
