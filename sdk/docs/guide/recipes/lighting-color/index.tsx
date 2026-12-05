import { mount, useDispatch, useLocalState } from '@hello-nexus/sdk';
import { Stack, Text, Color } from '@hello-nexus/sdk/ui';

interface Applied { ok: boolean; result: { ok: boolean; message?: string; applied?: string } | null }

function App() {
  const dispatch = useDispatch();
  const [s, set] = useLocalState({ hex: '#3366ff', error: '' });
  const commit = async (hex: string) => {
    set({ hex, error: '' });
    // The lights show exactly this color. A bad value comes back as ok: false with a message.
    const res = (await dispatch('lighting.setColor', { hex })) as Applied | null;
    if (!res?.ok || !res.result?.ok) set({ error: res?.result?.message ?? 'Could not set the color' });
  };
  return (
    <Stack direction="column" justify="center" gap={8} padding={12} grow>
      <Color value={s.hex} onChange={commit} />
      {s.error ? <Text value={s.error} tone="bad" size={12} /> : null}
    </Stack>
  );
}

mount(App);
