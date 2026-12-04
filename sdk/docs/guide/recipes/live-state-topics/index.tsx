import { mount, useTopic } from '@hello-nexus/sdk';
import { Stack, Stat } from '@hello-nexus/sdk/ui';

interface Lighting { sync: string }
interface Cooling { channels: unknown[] }
interface Volume { supported: boolean; volume: number; muted: boolean }

function App() {
  // Each topic is the read action of the same name, pushed when Nexus announces a change. Every one must be in capabilities.dispatch.
  const lighting = useTopic<Lighting>('lighting.state').data;
  const cooling = useTopic<Cooling>('cooling.state').data;
  const volume = useTopic<Volume>('audio.volume').data;
  return (
    <Stack direction="row" justify="center" align="center" gap={16} padding={12} grow>
      <Stat label="Lighting" value={lighting ? lighting.sync : '...'} />
      <Stat label="Fans" value={cooling ? cooling.channels.length : '...'} />
      <Stat label="Volume" value={volume ? (volume.muted ? 'Muted' : `${Math.round(volume.volume * 100)}%`) : '...'} />
    </Stack>
  );
}

mount(App);
