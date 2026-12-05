import { mount, useDispatch, useTopic } from '@hello-nexus/sdk';
import { Stack, ChipGroup, Empty } from '@hello-nexus/sdk/ui';

interface Focus { activeId?: string; reason: string; modes: { id: string; name: string; icon: string; builtIn: boolean; trigger: string }[] }

function App() {
  // focus.state is a topic: it is pushed when a mode turns on or off, by hand or by its trigger.
  const focus = useTopic<Focus>('focus.state').data;
  const dispatch = useDispatch();
  if (!focus) return <Empty title="Reading focus modes" icon="eye" compact />;
  return (
    <Stack direction="column" justify="center" gap={8} padding={12} grow>
      <ChipGroup
        value={focus.activeId}
        options={focus.modes.map((m) => ({ key: m.id, label: m.name }))}
        // A null id turns focus off; picking the active chip again does that.
        onChange={(id) => { void dispatch('focus.setActive', { id: id === focus.activeId ? null : id }); }}
        wrap
      />
    </Stack>
  );
}

mount(App);
