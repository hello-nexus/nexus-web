import { useEffect, useState } from 'react';
import { mount, useDispatch, useHostAction } from '@hello-nexus/sdk';
import { Stack, Text, Slider, Select, Empty } from '@hello-nexus/sdk/ui';

interface Display { id: string; name: string; brightnessControl?: { supported?: boolean; current?: number | null } }
interface MasterLevel { value: number }
interface Reply { ok: boolean; result: { ok?: boolean; status?: string; message?: string; error?: string } | null }
// A level the user set. `base` is what the host reported when this drag began; `done` is set once the commit went out.
interface Override { level: number; base: number | null; done: boolean }

// The user's level shows while the host still reports the value it had at the start of the drag.
const shown = (override: Override | undefined, host: number | null | undefined, fallback: number) =>
  override && override.base === (host ?? null) ? override.level : host ?? fallback;
// A drag in progress keeps its base; the first step of a new drag takes the host value as it is now.
const dragging = (override: Override | undefined, level: number, host: number | null | undefined): Override =>
  ({ level, base: override && !override.done ? override.base : host ?? null, done: false });

function App() {
  const master = useHostAction<MasterLevel>('lighting.brightness', { refreshMs: 5000 });
  const list = useHostAction<{ displays: Display[] }>('displays.list', { refreshMs: 10000 });
  const dispatch = useDispatch();
  // Plain component state, not useLocalState: an unapplied drag level must not survive a reload.
  const [s, setState] = useState({ master: undefined as Override | undefined, disp: undefined as (Override & { id: string }) | undefined, pick: '', error: '' });
  const set = (patch: Partial<typeof s>) => setState((prev) => ({ ...prev, ...patch }));

  const controllable = (list.data?.displays ?? []).filter((d) => d.brightnessControl?.supported);
  const display = controllable.find((d) => d.id === s.pick) ?? controllable[0];
  const displayHost = display?.brightnessControl?.current;
  const masterHost = master.data?.value;
  const dispOverride = s.disp && s.disp.id === display?.id ? s.disp : undefined;

  // Once the host reports a different value than the one the drag began from, the override has done its job:
  // drop it, so a later return to the old value cannot bring a stale level back.
  useEffect(() => {
    if (s.master?.done && s.master.base !== (masterHost ?? null)) setState((prev) => ({ ...prev, master: undefined }));
  }, [s.master, masterHost]);
  useEffect(() => {
    if (s.disp?.done && s.disp.id === display?.id && s.disp.base !== (displayHost ?? null)) setState((prev) => ({ ...prev, disp: undefined }));
  }, [s.disp, display?.id, displayHost]);

  const commitMaster = async (value: number) => {
    const next = Math.round(value); // the action takes 0 to 100
    set({ master: { ...dragging(s.master, next, masterHost), done: true }, error: '' });
    const res = (await dispatch('lighting.setBrightness', { value: next })) as Reply | null;
    if (!res?.ok || res.result?.ok === false) {
      set({ master: undefined, error: res?.result?.message ?? 'Could not change the lighting brightness' });
    }
  };

  // Each drag step goes out with live: true. Nexus sends one at a time per display, paces them, keeps only the
  // newest, and sends the committing call after them, so a step can never land after the commit.
  const stepDisplay = (value: number) => {
    if (!display) return;
    const next = Math.round(value);
    set({ disp: { ...dragging(dispOverride, next, displayHost), id: display.id } });
    void dispatch('displays.setBrightness', { id: display.id, value: next, live: true });
  };

  const commitDisplay = async (value: number) => {
    if (!display) return;
    const next = Math.round(value);
    set({ disp: { ...dragging(dispOverride, next, displayHost), done: true, id: display.id }, error: '' });
    // No `live`: this call commits, and a panel saves the level.
    const res = (await dispatch('displays.setBrightness', { id: display.id, value: next })) as Reply | null;
    if (!res?.ok || res.result?.status === 'failed') {
      set({ disp: undefined, error: res?.result?.error || 'Could not change the display brightness' }); // show the host value again
    }
  };

  return (
    <Stack direction="column" justify="center" gap={10} padding={12} grow>
      <Slider
        value={shown(s.master, masterHost, 100)}
        min={0} max={100} step={1}
        label="Lighting brightness"
        onInput={(v) => set({ master: dragging(s.master, Math.round(v), masterHost) })}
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
          <Slider value={shown(dispOverride, displayHost, 50)} min={0} max={100} step={1} label="Display brightness" onInput={stepDisplay} onChange={commitDisplay} />
        </Stack>
      ) : (
        <Empty title="No display with brightness control" icon="monitor" compact />
      )}
      {s.error ? <Text value={s.error} tone="bad" size={12} /> : null}
    </Stack>
  );
}

mount(App);
