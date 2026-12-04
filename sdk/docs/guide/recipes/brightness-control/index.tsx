import { mount, useDispatch, useHostAction, useLocalState } from '@hello-nexus/sdk';
import { Stack, Text, Slider, Select, Empty } from '@hello-nexus/sdk/ui';

interface Display { id: string; name: string; brightnessControl?: { supported?: boolean; current?: number | null } }
interface MasterLevel { value: number }
interface Reply { ok: boolean; result: { ok?: boolean; status?: string; message?: string; error?: string; appliedBrightness?: number } | null }

// One drag step at most this often, so a drag cannot flood a panel.
const LIVE_STEP_MS = 150;
let lastLiveStep = 0;

function App() {
  const master = useHostAction<MasterLevel>('lighting.brightness', { refreshMs: 5000 });
  const list = useHostAction<{ displays: Display[] }>('displays.list', { refreshMs: 10000 });
  const dispatch = useDispatch();
  // Local levels hold what each slider shows while the host value catches up; a null means "show the host value".
  const [s, set] = useLocalState({ masterLevel: null as number | null, levels: {} as Record<string, number>, pick: '', error: '' });

  const controllable = (list.data?.displays ?? []).filter((d) => d.brightnessControl?.supported);
  const display = controllable.find((d) => d.id === s.pick) ?? controllable[0];
  const masterShown = s.masterLevel ?? master.data?.value ?? 100;
  const displayShown = display ? s.levels[display.id] ?? display.brightnessControl?.current ?? 50 : 0;

  const commitMaster = async (value: number) => {
    const next = Math.round(value); // the action takes 0 to 100
    set({ masterLevel: next, error: '' });
    const res = (await dispatch('lighting.setBrightness', { value: next })) as Reply | null;
    if (!res?.ok || res.result?.ok === false) {
      set({ masterLevel: null, error: res?.result?.message ?? 'Could not change the lighting brightness' });
    }
  };

  const stepDisplay = (value: number) => {
    if (!display) return;
    const next = Math.round(value);
    set({ levels: { ...s.levels, [display.id]: next } });
    const now = Date.now();
    if (now - lastLiveStep >= LIVE_STEP_MS) {
      lastLiveStep = now;
      void dispatch('displays.setBrightness', { id: display.id, value: next, live: true });
    }
  };

  const commitDisplay = async (value: number) => {
    if (!display) return;
    const next = Math.round(value);
    set({ levels: { ...s.levels, [display.id]: next }, error: '' });
    // No `live`: this call commits, and a panel saves the level.
    const res = (await dispatch('displays.setBrightness', { id: display.id, value: next })) as Reply | null;
    if (!res?.ok || res.result?.status === 'failed') {
      const rest = { ...s.levels };
      delete rest[display.id]; // roll back to what the host reports
      set({ levels: rest, error: res?.result?.error || 'Could not change the display brightness' });
    }
  };

  return (
    <Stack direction="column" justify="center" gap={10} padding={12} grow>
      <Slider value={masterShown} min={0} max={100} step={1} label="Lighting brightness" onInput={(v) => set({ masterLevel: Math.round(v) })} onChange={commitMaster} />
      {display ? (
        <Stack direction="column" gap={8}>
          <Select
            value={display.id}
            ariaLabel="Display"
            options={controllable.map((d) => ({ value: d.id, label: d.name }))}
            onChange={(id) => set({ pick: id })}
          />
          <Slider value={displayShown} min={0} max={100} step={1} label="Display brightness" onInput={stepDisplay} onChange={commitDisplay} />
        </Stack>
      ) : (
        <Empty title="No display with brightness control" icon="monitor" compact />
      )}
      {s.error ? <Text value={s.error} tone="bad" size={12} /> : null}
    </Stack>
  );
}

mount(App);
