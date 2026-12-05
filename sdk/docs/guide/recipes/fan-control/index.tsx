import { mount, useDispatch, useHostAction, useLocalState, useTopic } from '@hello-nexus/sdk';
import { Stack, Text, Select, Slider, Button, ChipGroup, Empty } from '@hello-nexus/sdk/ui';

interface Fan { id: string; name: string; dutyPercent: number; mode: string; readOnly?: boolean }
interface Reply { ok: boolean; result: { ok?: boolean; message?: string; percent?: number } | null }

function App() {
  // The fans are a topic; profiles and presets change rarely, so a slow poll is enough.
  const fans = useTopic<{ channels: Fan[] }>('cooling.state').data?.channels.filter((f) => !f.readOnly);
  const profiles = useHostAction<{ profiles: { name: string }[]; active: string }>('cooling.profiles', { refreshMs: 5000 }).data;
  const presets = useHostAction<{ presets: { id: string; name: string }[]; activeId: string | null }>('cooling.presets', { refreshMs: 10000 }).data;
  const dispatch = useDispatch();
  const [s, set] = useLocalState({ pick: '', level: null as number | null, note: '' });
  if (!fans || !profiles) return <Empty title="Reading fans" icon="fan" compact />;
  const fan = fans.find((f) => f.id === s.pick) ?? fans[0];

  const hold = async (percent: number) => {
    set({ level: percent, note: '' });
    const res = (await dispatch('cooling.setFanSpeed', { channel: fan.id, percent })) as Reply | null;
    // The result carries the speed that landed: while the CPU thermal guard overrides, that is its speed, and a cooler's own pump minimum can differ too.
    if (!res?.ok || res.result?.ok === false) set({ level: null, note: res?.result?.message ?? 'Could not set the fan' });
    else if (res.result?.message) set({ level: res.result.percent ?? null, note: res.result.message });
  };

  return (
    <Stack direction="column" gap={8} padding={12} grow>
      <ChipGroup
        value={profiles.active}
        options={profiles.profiles.filter((p) => p.name !== 'custom').map((p) => ({ key: p.name, label: p.name }))}
        onChange={(name) => { void dispatch('cooling.applyProfile', { name }); }}
        wrap
      />
      {presets && presets.presets.length ? (
        <ChipGroup
          value={presets.activeId ?? undefined}
          options={presets.presets.map((p) => ({ key: p.id, label: p.name }))}
          onChange={(id) => { void dispatch('cooling.applyPreset', { id }); }}
          wrap
        />
      ) : null}
      {fan ? (
        <Stack direction="column" gap={6}>
          <Select value={fan.id} ariaLabel="Fan" options={fans.map((f) => ({ value: f.id, label: f.name }))} onChange={(id) => set({ pick: id, level: null, note: '' })} />
          <Slider
            label={fan.name}
            value={s.level ?? fan.dutyPercent}
            min={0}
            max={100}
            step={1}
            onInput={(v) => set({ level: Math.round(v) })}
            onChange={(v) => { void hold(Math.round(v)); }}
          />
          <Button label="Back to automatic" variant="soft" onPress={() => { set({ level: null, note: '' }); void dispatch('cooling.releaseFan', { channel: fan.id }); }} />
        </Stack>
      ) : null}
      {s.note ? <Text value={s.note} size={12} tone="warn" /> : null}
    </Stack>
  );
}

mount(App);
