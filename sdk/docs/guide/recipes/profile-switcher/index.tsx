import { mount, useDispatch, useHostAction } from '@hello-nexus/sdk';
import { Stack, ChipGroup, Empty } from '@hello-nexus/sdk/ui';

interface Profiles { profiles: { id: string; name: string }[]; activeId: string | null }

function App() {
  const data = useHostAction<Profiles>('profiles.list', { refreshMs: 10000 }).data;
  const dispatch = useDispatch();
  if (!data) return <Empty title="Reading profiles" icon="user" compact />;
  return (
    <Stack direction="column" justify="center" gap={8} padding={12} grow>
      <ChipGroup
        value={data.activeId ?? undefined}
        options={data.profiles.map((p) => ({ key: p.id, label: p.name }))}
        // The service replies first and switches after, and an app that keeps profile data restarts.
        // Nothing after this call is guaranteed to run; the list below is the truth once the switch lands.
        onChange={(id) => { void dispatch('profiles.switch', { id }); }}
        wrap
      />
    </Stack>
  );
}

mount(App);
