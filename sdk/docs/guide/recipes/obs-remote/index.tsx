import { mount, useDispatch, useHostAction } from '@hello-nexus/sdk';
import { Stack, Text, Button, ChipGroup, Empty } from '@hello-nexus/sdk/ui';

interface Obs { connected: boolean; reason?: string; activeScene?: string; scenes: string[]; recording: boolean; streaming: boolean }

function App() {
  const obs = useHostAction<Obs>('obs.status', { refreshMs: 3000 }).data;
  const dispatch = useDispatch();
  if (!obs) return <Empty title="Reading OBS" icon="video" compact />;
  if (!obs.connected) {
    return <Empty title={obs.reason === 'auth' ? 'OBS needs its password in Nexus' : 'OBS is not running'} icon="video" compact />;
  }
  return (
    <Stack direction="column" gap={8} padding={12} grow>
      <Stack direction="row" gap={8}>
        <Button label={obs.recording ? 'Stop recording' : 'Record'} tone={obs.recording ? 'danger' : undefined} onPress={() => { void dispatch('obs.toggleRecording'); }} />
        <Button label={obs.streaming ? 'Stop stream' : 'Stream'} tone={obs.streaming ? 'danger' : undefined} onPress={() => { void dispatch('obs.toggleStreaming'); }} />
      </Stack>
      <Text value="Scene" size={12} />
      <ChipGroup
        value={obs.activeScene}
        options={obs.scenes.slice(0, 8).map((s) => ({ key: s, label: s }))}
        onChange={(name) => { void dispatch('obs.setScene', { name }); }}
        wrap
      />
    </Stack>
  );
}

mount(App);
