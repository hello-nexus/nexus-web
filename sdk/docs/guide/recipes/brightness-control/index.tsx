import { mount, useDispatch, useHostAction, useLocalState } from '@hello-nexus/sdk';
import { Stack, Text, Slider, Empty } from '@hello-nexus/sdk/ui';

interface Display { id: string; name: string; brightnessControl?: unknown }
interface Applied { ok: boolean; result: { appliedBrightness?: number; error?: string } | null }

function App() {
  const list = useHostAction<{ displays: Display[] }>('displays.list', { refreshMs: 10000 });
  const dispatch = useDispatch();
  // level is what the slider shows, committed is the last value the host confirmed.
  const [s, set] = useLocalState({ level: 50, committed: 50, failed: false, reason: '' });
  const display = list.data?.displays.find((d) => d.brightnessControl) ?? list.data?.displays[0];
  if (!display) return <Empty title="No display found" icon="monitor" compact />;

  const commit = async (value: number) => {
    const next = Math.round(value); // the action takes a whole number from 0 to 100
    set({ level: next, failed: false, reason: '' }); // optimistic: show it at once
    const res = (await dispatch('displays.setBrightness', { id: display.id, value: next })) as Applied | null;
    // A failed call returns null, and a 2xx answer can still carry the display's own error text.
    if (res?.ok && res.result && !res.result.error) {
      const applied = res.result.appliedBrightness ?? next;
      set({ level: applied, committed: applied });
    } else {
      set({ level: s.committed, failed: true, reason: res?.result?.error ?? '' }); // roll back to the last confirmed value
    }
  };

  return (
    <Stack direction="column" justify="center" gap={8} padding={12} grow>
      <Text value={display.name} weight="bold" truncate />
      <Slider value={s.level} min={0} max={100} step={1} label="Brightness" onInput={(v) => set({ level: Math.round(v) })} onChange={commit} />
      {s.failed ? <Text value={s.reason || 'Could not change the brightness'} tone="bad" size={12} /> : null}
    </Stack>
  );
}

mount(App);
