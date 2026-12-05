import { mount, useDispatch, useHostAction } from '@hello-nexus/sdk';
import { Stack, Text, Slider, Toggle, Empty } from '@hello-nexus/sdk/ui';

interface Light { id: string; name: string; type: string; on: boolean; brightness: number; controlled: boolean }

function App() {
  // The ids are opaque and stable for this install; they are not hardware ids.
  const lights = useHostAction<{ devices: Light[] }>('lighting.devices', { refreshMs: 3000 }).data;
  const dispatch = useDispatch();
  if (!lights) return <Empty title="Reading devices" icon="lightbulb" compact />;
  // A device the user handed back to its vendor software refuses writes, so it is not offered.
  const devices = lights.devices.filter((d) => d.controlled);
  return (
    <Stack direction="column" gap={8} padding={12} grow>
      {devices.length === 0 ? <Text value="No lighting devices" size={12} /> : null}
      {devices.slice(0, 4).map((d) => (
        <Stack key={d.id} direction="row" align="center" gap={8}>
          <Slider
            label={d.name}
            value={d.brightness}
            min={0}
            max={100}
            step={1}
            onChange={(v) => { void dispatch('lighting.setDeviceBrightness', { id: d.id, brightness: v }); }}
          />
          <Toggle label={`${d.name} power`} value={d.on} size="sm" onChange={(on) => { void dispatch('lighting.setDevicePower', { id: d.id, on }); }} />
        </Stack>
      ))}
    </Stack>
  );
}

mount(App);
