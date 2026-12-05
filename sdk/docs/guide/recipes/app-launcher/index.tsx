import { mount, useDispatch, useHostAction, useLocalState } from '@hello-nexus/sdk';
import { Stack, Text, Button, Empty } from '@hello-nexus/sdk/ui';

interface Shortcuts { shortcuts: { id: string; name: string }[] }

function App() {
  const list = useHostAction<Shortcuts>('system.shortcuts', { refreshMs: 30000 }).data;
  const dispatch = useDispatch();
  const [state, setState] = useLocalState({ note: '' });
  if (!list) return <Empty title="Reading your programs" icon="rocket" compact />;

  const launch = async (id: string) => {
    // The user is asked first, so this call waits for the answer.
    const res = (await dispatch('system.launchShortcut', { id })) as { ok?: boolean; error?: string; result?: { ok?: boolean; message?: string } } | null;
    if (res === null) setState({ note: 'Nexus did not run it' });
    else if (res.ok === false) setState({ note: res.error ?? 'Not allowed' });
    else setState({ note: res.result?.ok === false ? res.result.message ?? 'Failed' : '' });
  };

  return (
    <Stack direction="column" gap={8} padding={12} grow>
      <Stack direction="row" gap={8} wrap>
        {list.shortcuts.slice(0, 6).map((s) => (
          <Button key={s.id} label={s.name} onPress={() => { void launch(s.id); }} />
        ))}
      </Stack>
      {state.note ? <Text value={state.note} size={12} /> : null}
    </Stack>
  );
}

mount(App);
