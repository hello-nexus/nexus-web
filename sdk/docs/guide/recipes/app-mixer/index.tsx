import { mount, useDispatch, useHostAction, useTopic } from '@hello-nexus/sdk';
import { Stack, Text, Slider, Toggle, Select, Empty } from '@hello-nexus/sdk/ui';

interface Strip { id: string; name: string; volume: number; muted: boolean; active: boolean }
interface Device { id: string; name: string; isDefault: boolean }

function App() {
  // audio.mixer is a topic: strips are pushed as apps start, stop or change level.
  const mixer = useTopic<{ supported: boolean; sessions: Strip[] }>('audio.mixer').data;
  const devices = useHostAction<{ outputs: Device[] }>('audio.devices', { refreshMs: 10000 }).data;
  const dispatch = useDispatch();
  if (!mixer) return <Empty title="Reading the mixer" icon="volume" compact />;
  if (!mixer.supported) return <Empty title="Per-app volume is not available here" icon="volume" compact />;
  const current = devices?.outputs.find((d) => d.isDefault)?.id;
  return (
    <Stack direction="column" gap={8} padding={12} grow>
      {devices && devices.outputs.length > 1 ? (
        <Select
          value={current}
          ariaLabel="Output"
          options={devices.outputs.map((d) => ({ value: d.id, label: d.name }))}
          onChange={(id) => { void dispatch('audio.setDefaultOutput', { id }); }}
        />
      ) : null}
      {mixer.sessions.length === 0 ? <Text value="No app is playing sound" size={12} /> : null}
      {mixer.sessions.slice(0, 4).map((a) => (
        <Stack key={a.id} direction="row" align="center" gap={8}>
          <Slider
            label={a.name}
            value={Math.round(a.volume * 100)}
            min={0}
            max={100}
            step={1}
            onChange={(v) => { void dispatch('audio.setAppVolume', { id: a.id, volume: v / 100 }); }}
          />
          <Toggle label={`Mute ${a.name}`} value={a.muted} size="sm" onChange={(muted) => { void dispatch('audio.setAppMute', { id: a.id, muted }); }} />
        </Stack>
      ))}
    </Stack>
  );
}

mount(App);
