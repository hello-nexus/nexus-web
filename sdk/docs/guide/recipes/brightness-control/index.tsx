import { mount, useDispatch, useHostAction, useLocalState } from '@hello-nexus/sdk';
import { Stack, Text, Slider, Select, Empty } from '@hello-nexus/sdk/ui';

interface Display { id: string; name: string; brightnessControl?: { supported?: boolean; current?: number | null } }
interface MasterLevel { value: number }
interface Reply { ok: boolean; result: { ok?: boolean; status?: string; message?: string; error?: string } | null }
// A level the user set, and the level the host reported when they started: the override shows only while the host still reports that.
interface Override { level: number; base: number | null }

const shown = (override: Override | undefined, host: number | null | undefined, fallback: number) =>
  override && override.base === (host ?? null) ? override.level : host ?? fallback;

function App() {
  const master = useHostAction<MasterLevel>('lighting.brightness', { refreshMs: 5000 });
  const list = useHostAction<{ displays: Display[] }>('displays.list', { refreshMs: 10000 });
  const dispatch = useDispatch();
  const [s, set] = useLocalState({ master: undefined as Override | undefined, levels: {} as Record<string, Override>, pick: '', error: '' });

  const controllable = (list.data?.displays ?? []).filter((d) => d.brightnessControl?.supported);
  const display = controllable.find((d) => d.id === s.pick) ?? controllable[0];
  const displayHost = display?.brightnessControl?.current;

  const commitMaster = async (value: number) => {
    const next = Math.round(value); // the action takes 0 to 100
    set({ master: { level: next, base: master.data?.value ?? null }, error: '' });
    const res = (await dispatch('lighting.setBrightness', { value: next })) as Reply | null;
    if (!res?.ok || res.result?.ok === false) {
      set({ master: undefined, error: res?.result?.message ?? 'Could not change the lighting brightness' });
    }
  };

  // Each drag step goes out with live: true. Nexus sends one at a time per display, keeps only the newest,
  // and sends the committing call after them, so a step can never land after the commit.
  const stepDisplay = (value: number) => {
    if (!display) return;
    const next = Math.round(value);
    set({ levels: { ...s.levels, [display.id]: { level: next, base: s.levels[display.id]?.base ?? displayHost ?? null } } });
    void dispatch('displays.setBrightness', { id: display.id, value: next, live: true });
  };

  const commitDisplay = async (value: number) => {
    if (!display) return;
    const next = Math.round(value);
    set({ levels: { ...s.levels, [display.id]: { level: next, base: s.levels[display.id]?.base ?? displayHost ?? null } }, error: '' });
    // No `live`: this call commits, and a panel saves the level.
    const res = (await dispatch('displays.setBrightness', { id: display.id, value: next })) as Reply | null;
    if (!res?.ok || res.result?.status === 'failed') {
      const rest = { ...s.levels };
      delete rest[display.id]; // show what the host reports again
      set({ levels: rest, error: res?.result?.error || 'Could not change the display brightness' });
    }
  };

  return (
    <Stack direction="column" justify="center" gap={10} padding={12} grow>
      <Slider
        value={shown(s.master, master.data?.value, 100)}
        min={0} max={100} step={1}
        label="Lighting brightness"
        onInput={(v) => set({ master: { level: Math.round(v), base: s.master?.base ?? master.data?.value ?? null } })}
        onChange={commitMaster}
      />
      {display ? (
        <Stack direction="column" gap={8}>
          <Select
            value={display.id}
            ariaLabel="Display"
            options={controllable.map((d) => ({ value: d.id, label: d.name }))}
            onChange={(id) => set({ pick: id })}
          />
          <Slider value={shown(s.levels[display.id], displayHost, 50)} min={0} max={100} step={1} label="Display brightness" onInput={stepDisplay} onChange={commitDisplay} />
        </Stack>
      ) : (
        <Empty title="No display with brightness control" icon="monitor" compact />
      )}
      {s.error ? <Text value={s.error} tone="bad" size={12} /> : null}
    </Stack>
  );
}

mount(App);
