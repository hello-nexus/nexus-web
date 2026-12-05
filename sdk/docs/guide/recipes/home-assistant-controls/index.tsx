import { mount, useDispatch, useTopic } from '@hello-nexus/sdk';
import { Stack, Text, Toggle, Empty } from '@hello-nexus/sdk/ui';

interface Entity { id: string; name: string; domain: string; on: boolean; reachable: boolean; hidden: boolean }
interface Entities { configured: boolean; connected: boolean; entities: Entity[] }

function App() {
  // homeAssistant.entities is a topic: it is pushed when Home Assistant reports a change.
  const ha = useTopic<Entities>('homeAssistant.entities').data;
  const dispatch = useDispatch();
  if (!ha) return <Empty title="Reading Home Assistant" icon="home" compact />;
  if (!ha.configured) return <Empty title="Connect Home Assistant in Nexus first" icon="home" compact />;
  if (!ha.connected) return <Empty title="Home Assistant is not reachable" icon="home" compact />;
  const toggles = ha.entities.filter((e) => (e.domain === 'light' || e.domain === 'switch') && e.reachable && !e.hidden);
  return (
    <Stack direction="column" gap={8} padding={12} grow>
      {toggles.slice(0, 6).map((e) => (
        <Stack key={e.id} direction="row" align="center" gap={8}>
          <Text value={e.name} size={13} truncate />
          <Toggle label={e.name} value={e.on} size="sm" onChange={(on) => { void dispatch('homeAssistant.setEntity', { id: e.id, on }); }} />
        </Stack>
      ))}
    </Stack>
  );
}

mount(App);
