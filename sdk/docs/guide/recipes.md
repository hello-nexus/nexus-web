# Recipes

Complete, small, idiomatic apps to start from. Each recipe is a folder under `sdk/docs/guide/recipes/<name>/` with `manifest.json`, the source (`index.tsx` for Path A, `widget.mjs` for Path B) and a `README.md` that says when to use it. The test suite validates every recipe with `nexus-app validate`, builds every Path A recipe with `nexus-app build`, runs each bundle against a stub of the host runtime and type-checks it against the SDK source, so a recipe cannot rot.

Rules:

1. Copy a recipe instead of writing from nothing. Rename the folder and set `id` to your own reverse-DNS id; the folder name must equal `id` when you install it.
2. Change the data and the layout. Keep the grants: remove an entry from `capabilities` only when the code stops using it.
3. Run `nexus-app validate <dir> --json` after every change and apply each `fix` before anything else (see [Authoring for AI agents](ai-authoring.md)).
4. A recipe that sets `min_nexus_version` uses a component, prop or hook that older Nexus versions lack. Keep the field when you keep that code.

<!-- gen:recipes -->
## app-launcher

App Launcher. Path A. Use it to launch the user's programs from a tile: system.shortcuts lists the programs Nexus can launch (the list the Stream Deck launch key picks from) and system.launchShortcut starts one by its id. Launching needs the user's yes in a dialog in the Nexus window each time, naming your app and the program, so the call waits for the answer and a no comes back as `{ ok: false, error: "declined by the user" }`. Check `res.ok` before assuming it ran. system.launch opens a file, folder or link by path instead, on the PC itself only.

File `index.tsx`:

```tsx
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
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.app-launcher",
  "name": "App Launcher",
  "version": "0.1.0",
  "description": "Launch your programs from a tile.",
  "author": {
    "name": "Example Author"
  },
  "min_nexus_version": "3.1.13",
  "runtime": "sdk",
  "page": false,
  "sizes": [
    "2x2",
    "4x2"
  ],
  "default_size": "4x2",
  "capabilities": {
    "dispatch": [
      "system.shortcuts",
      "system.launchShortcut"
    ],
    "config": false,
    "code": "worker"
  }
}
```

## app-mixer

App Mixer. Path A. Use it for a per-app volume mixer and output picker: audio.mixer lists the apps playing sound (the topic of the same name pushes changes), audio.setAppVolume and audio.setAppMute change one app, and audio.devices with audio.setDefaultOutput switch where sound plays.

File `index.tsx`:

```tsx
import { mount, useDispatch, useHostAction, useTopic } from '@hello-nexus/sdk';
import { Stack, Text, Slider, Toggle, Select, Empty } from '@hello-nexus/sdk/ui';

interface Strip { id: string; name: string; volume: number; muted: boolean; active: boolean }
interface Device { id: string; name: string; isDefault: boolean }

function App() {
  // audio.mixer is a topic: strips are pushed as apps start, stop or change level.
  const mixer = useTopic<{ supported: boolean; sessions: Strip[] }>('audio.mixer').data;
  const devices = useHostAction<{ outputs: Device[] }>('audio.devices', { refreshMs: 10000 }).data;
  const dispatch = useDispatch();
  if (!mixer) return <Empty title="Reading the mixer" icon="volume" compact />;
  if (!mixer.supported) return <Empty title="Per-app volume is not available here" icon="volume" compact />;
  const current = devices?.outputs.find((d) => d.isDefault)?.id;
  return (
    <Stack direction="column" gap={8} padding={12} grow>
      {devices && devices.outputs.length > 1 ? (
        <Select
          value={current}
          ariaLabel="Output"
          options={devices.outputs.map((d) => ({ value: d.id, label: d.name }))}
          onChange={(id) => { void dispatch('audio.setDefaultOutput', { id }); }}
        />
      ) : null}
      {mixer.sessions.length === 0 ? <Text value="No app is playing sound" size={12} /> : null}
      {mixer.sessions.slice(0, 4).map((a) => (
        <Stack key={a.id} direction="row" align="center" gap={8}>
          <Slider
            label={a.name}
            value={Math.round(a.volume * 100)}
            min={0}
            max={100}
            step={1}
            onChange={(v) => { void dispatch('audio.setAppVolume', { id: a.id, volume: v / 100 }); }}
          />
          <Toggle label={`Mute ${a.name}`} value={a.muted} size="sm" onChange={(muted) => { void dispatch('audio.setAppMute', { id: a.id, muted }); }} />
        </Stack>
      ))}
    </Stack>
  );
}

mount(App);
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.app-mixer",
  "name": "App Mixer",
  "version": "0.1.0",
  "description": "Per-app volume and mute, and the default sound output.",
  "author": { "name": "Example Author" },
  "min_nexus_version": "3.1.13",
  "runtime": "sdk",
  "page": false,
  "sizes": ["4x4"],
  "default_size": "4x4",
  "capabilities": {
    "dispatch": ["audio.mixer", "audio.setAppVolume", "audio.setAppMute", "audio.devices", "audio.setDefaultOutput"],
    "config": false,
    "code": "worker"
  }
}
```

## brightness-control

Brightness Control. Path A. Two sliders and a picker: the master lighting brightness, and the brightness of one display or panel chosen from `displays.list`, which lists monitors and the panels with a settable backlight (cooler LCDs, Tryx Panorama, the Q-series panel). Each slider shows the move at once (`onInput`) and commits once on release (`onChange`). The display slider also sends each drag step with `live: true`: Nexus sends the steps of one display one at a time, at most ten per second, keeps only the newest, and sends the committing call after them, so a late step never overrides the commit; only a streamed panel acts on a step (a preview), every other target waits for the commit. A level the user set shows only while the host still reports the value it had when that drag began, and is dropped once the host reports another value, so a change made elsewhere shows through and an old value cannot come back. A failed call returns a result with `ok: false` or `status: "failed"` and the reason, and the slider shows the host value again. Every action it calls is listed in `capabilities.dispatch`.

File `index.tsx`:

```tsx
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
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.brightness-control",
  "name": "Brightness Control",
  "version": "0.1.0",
  "description": "Sliders for the master lighting brightness and for the brightness of a display or panel you pick.",
  "author": { "name": "Example Author" },
  "min_nexus_version": "3.1.13-0",
  "runtime": "sdk",
  "page": false,
  "sizes": ["4x4"],
  "default_size": "4x4",
  "capabilities": {
    "dispatch": ["lighting.brightness", "lighting.setBrightness", "displays.list", "displays.setBrightness"],
    "config": false,
    "code": "worker"
  }
}
```

## calendar-widget

Calendar Widget. Path A. Use it when the user picks days. `Calendar` is the always-visible month grid and `DatePicker` is the compact field that opens the same grid in a popup kept inside the tile. Both speak `YYYY-MM-DD` strings in local time, follow the user's date format and show a pick at once. Use `min` and `max` to disable days.

File `index.tsx`:

```tsx
import { mount, useLocalState } from '@hello-nexus/sdk';
import { Stack, Text, Calendar, DatePicker, Button } from '@hello-nexus/sdk/ui';

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function App() {
  // Days are YYYY-MM-DD strings in the user's local time, so the app never handles time zones.
  const [s, set] = useLocalState({ day: today(), deadline: '' });
  const deadline = s.deadline || s.day;
  return (
    <Stack direction="column" gap={8} padding={12} grow>
      <Calendar selected={s.day} min="2020-01-01" onPick={(day) => set({ day })} />
      <Stack direction="row" gap={8} align="center" justify="between">
        <Text value="Deadline" tone="text-dim" size={12} />
        {/* The popup stays inside the tile, so a small tile shows a short, scrollable month. */}
        <DatePicker value={deadline} min={s.day} ariaLabel="Deadline" onChange={(day) => set({ deadline: day })} />
      </Stack>
      <Stack direction="row" gap={8} align="center" justify="between">
        <Text value={`Picked ${s.day}`} size={12} tabular />
        <Button label="Today" size="sm" onPress={() => set({ day: today() })} />
      </Stack>
    </Stack>
  );
}

mount(App);
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.calendar-widget",
  "name": "Calendar Widget",
  "version": "0.1.0",
  "description": "A month grid and a date field.",
  "author": { "name": "Example Author" },
  "min_nexus_version": "3.1.13-0",
  "runtime": "sdk",
  "page": false,
  "sizes": ["2x4", "4x4"],
  "default_size": "4x4",
  "capabilities": {
    "config": false,
    "code": "worker"
  }
}
```

## cpu-heat-alert

CPU Heat Alert. Path A. Use it to tell the user something happened while they are in another window: notify.show shows a native notification with a title and an optional body, the same toast or banner Nexus uses for its own alerts, with your app's name in front of the title. A focus mode that holds notifications holds it too and shows it afterwards. An app gets 3 notifications a minute, so notify on a change, not on every reading; this one fires once when the CPU temperature crosses a limit and again only after it drops back below. It needs no confirmation and is desktop only.

File `index.tsx`:

```tsx
import { useEffect, useRef } from 'react';
import { mount, useDispatch, useSensors } from '@hello-nexus/sdk';
import { Stack, Stat } from '@hello-nexus/sdk/ui';

interface Reading { type: string; name: string; value: number; formatted: string }

const LIMIT_C = 90;

function App() {
  const cpu = useSensors('cpu.*') as Reading[];
  const temp = cpu.find((r) => r.type === 'Temperature' && /package|average|total/i.test(r.name)) ?? cpu.find((r) => r.type === 'Temperature');
  const dispatch = useDispatch();
  const hot = useRef(false);
  const value = temp?.value;
  useEffect(() => {
    if (value === undefined) return;
    const over = value >= LIMIT_C;
    // Only the step across the limit notifies, and the alert re-arms once the CPU has cooled back below it.
    if (over && !hot.current) void dispatch('notify.show', { title: 'CPU is hot', body: `The CPU reached ${value.toFixed(0)} degrees.` });
    hot.current = over;
  }, [value, dispatch]);
  return (
    <Stack direction="column" align="center" justify="center" padding={12} grow>
      <Stat label="CPU temp" value={temp?.formatted ?? '...'} />
    </Stack>
  );
}

mount(App);
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.cpu-heat-alert",
  "name": "CPU Heat Alert",
  "version": "0.1.0",
  "description": "Notifies you when the CPU gets too hot.",
  "author": {
    "name": "Example Author"
  },
  "min_nexus_version": "3.1.13",
  "runtime": "sdk",
  "page": false,
  "sizes": [
    "2x2"
  ],
  "default_size": "2x2",
  "capabilities": {
    "sensors.read": [
      "cpu.*"
    ],
    "dispatch": [
      "notify.show"
    ],
    "config": false,
    "code": "worker"
  }
}
```

## device-lights

Device Lights. Path A. Use it for per-device lighting controls: lighting.devices lists the cards of the Lighting page with opaque per-install ids, and lighting.setDevicePower and lighting.setDeviceBrightness change one card. The same ids target lighting.setColor and lighting.setEffect through their devices argument, for example a keyboard-only effect gallery, and lighting.setEffect with followGlobal returns those devices to the global mode. The ids are not hardware ids, so keep them out of anything you export.

File `index.tsx`:

```tsx
import { mount, useDispatch, useHostAction } from '@hello-nexus/sdk';
import { Stack, Text, Slider, Toggle, Empty } from '@hello-nexus/sdk/ui';

interface Light { id: string; name: string; type: string; on: boolean; brightness: number; controlled: boolean }

function App() {
  // The ids are opaque and stable for this install; they are not hardware ids.
  const lights = useHostAction<{ devices: Light[] }>('lighting.devices', { refreshMs: 3000 }).data;
  const dispatch = useDispatch();
  if (!lights) return <Empty title="Reading devices" icon="lightbulb" compact />;
  // A device the user handed back to its vendor software refuses writes, so it is not offered.
  const devices = lights.devices.filter((d) => d.controlled);
  return (
    <Stack direction="column" gap={8} padding={12} grow>
      {devices.length === 0 ? <Text value="No lighting devices" size={12} /> : null}
      {devices.slice(0, 4).map((d) => (
        <Stack key={d.id} direction="row" align="center" gap={8}>
          <Slider
            label={d.name}
            value={d.brightness}
            min={0}
            max={100}
            step={1}
            onChange={(v) => { void dispatch('lighting.setDeviceBrightness', { id: d.id, brightness: v }); }}
          />
          <Toggle label={`${d.name} power`} value={d.on} size="sm" onChange={(on) => { void dispatch('lighting.setDevicePower', { id: d.id, on }); }} />
        </Stack>
      ))}
    </Stack>
  );
}

mount(App);
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.device-lights",
  "name": "Device Lights",
  "version": "0.1.0",
  "description": "Power and brightness for each lighting device.",
  "author": {
    "name": "Example Author"
  },
  "min_nexus_version": "3.1.13",
  "runtime": "sdk",
  "page": false,
  "sizes": [
    "4x4"
  ],
  "default_size": "4x4",
  "capabilities": {
    "dispatch": [
      "lighting.devices",
      "lighting.setDevicePower",
      "lighting.setDeviceBrightness"
    ],
    "config": false,
    "code": "worker"
  }
}
```

## device-list

Device List. Path A. Use it for a list of records that can run long: `Tabs` filter, `InfoRows` show label and value rows, and `Pager` pages through them (it renders nothing for a single page). The page number is clamped on every render because the data can shrink while you are on a later page. `InfoRows`, `Tabs` and `Pager` are newer components, so the manifest sets `min_nexus_version`.

File `index.tsx`:

```tsx
import { mount, useHostAction, useLocalState } from '@hello-nexus/sdk';
import { Stack, Tabs, InfoRows, Pager, Empty } from '@hello-nexus/sdk/ui';

interface Device { id: string; name: string; category: string; connected: boolean; firmwareVersion?: string }

const PAGE_SIZE = 6;

function App() {
  const { data } = useHostAction<{ devices: Device[] }>('devices.list', { refreshMs: 5000 });
  const [s, set] = useLocalState({ tab: 'all', page: 0 });
  const all = data?.devices ?? [];
  const shown = s.tab === 'connected' ? all.filter((d) => d.connected) : all;
  const pageCount = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const page = Math.min(s.page, pageCount - 1); // the list can shrink under the current page
  const rows = shown.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
    .map((d) => ({ label: d.name, value: d.firmwareVersion ?? d.category, tone: d.connected ? 'good' as const : 'text-dim' as const }));
  return (
    <Stack direction="column" gap={8} padding={12} grow>
      <Tabs
        value={s.tab}
        tabs={[{ key: 'all', label: `All (${all.length})` }, { key: 'connected', label: 'Connected' }]}
        onChange={(tab) => set({ tab, page: 0 })}
      />
      {rows.length ? <InfoRows rows={rows} variant="list" /> : <Empty title="No devices" icon="plug" compact />}
      <Pager page={page} pageCount={pageCount} onChange={(p) => set({ page: p })} />
    </Stack>
  );
}

mount(App);
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.device-list",
  "name": "Device List",
  "version": "0.1.0",
  "description": "The devices Nexus knows, filtered and paged.",
  "author": { "name": "Example Author" },
  "min_nexus_version": "3.1.13-0",
  "runtime": "sdk",
  "page": false,
  "sizes": ["4x4"],
  "default_size": "4x4",
  "capabilities": {
    "dispatch": ["devices.list"],
    "config": false,
    "code": "worker"
  }
}
```

## fan-control

Fan Control. Path A. Use it for fan control: cooling.profiles and cooling.presets list what the user saved, cooling.applyProfile and cooling.applyPreset switch them, cooling.setFanSpeed holds one fan at a speed and cooling.releaseFan gives it back to automatic control. The speed that landed comes back in the result, because the CPU thermal guard, when it is on, still overrides a manual speed.

File `index.tsx`:

```tsx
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
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.fan-control",
  "name": "Fan Control",
  "version": "0.1.0",
  "description": "Switch fan profiles and presets, and set one fan by hand.",
  "author": { "name": "Example Author" },
  "min_nexus_version": "3.1.13",
  "runtime": "sdk",
  "page": false,
  "sizes": ["4x4"],
  "default_size": "4x4",
  "capabilities": {
    "dispatch": ["cooling.state", "cooling.profiles", "cooling.applyProfile", "cooling.presets", "cooling.applyPreset", "cooling.setFanSpeed", "cooling.releaseFan"],
    "config": false,
    "code": "worker"
  }
}
```

## focus-modes

Focus Modes. Path A. Use it for a focus switch: focus.state lists the user's focus modes and the active one (the topic of the same name pushes changes) and focus.setActive turns one on, or focus off with a null id. Turning a mode on applies its effects, such as holding notifications and background network traffic.

File `index.tsx`:

```tsx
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
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.focus-modes",
  "name": "Focus Modes",
  "version": "0.1.0",
  "description": "Turn focus modes on and off.",
  "author": {
    "name": "Example Author"
  },
  "min_nexus_version": "3.1.13",
  "runtime": "sdk",
  "page": false,
  "sizes": [
    "2x2"
  ],
  "default_size": "2x2",
  "capabilities": {
    "dispatch": [
      "focus.state",
      "focus.setActive"
    ],
    "config": false,
    "code": "worker"
  }
}
```

## fps-meter

FPS Meter. Path A. Use it for a frame rate readout: fps.current is a topic that makes Nexus measure only while it is subscribed (the Windows frame trace starts with the first subscriber and stops with the last), and fps.sessions lists recorded game sessions in a time range. Unmount the tile when you do not need it, because it is the one topic that costs the system something.

File `index.tsx`:

```tsx
import { useState } from 'react';
import { mount, useHostAction, useTopic } from '@hello-nexus/sdk';
import { Stack, Stat, Text, Empty } from '@hello-nexus/sdk/ui';

interface Fps { supported: boolean; active: boolean; fps?: number }
interface Sessions { sessions: { id: string; name: string; startedUtcMs: number; endedUtcMs: number; avgFps: number }[] }

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function App() {
  // Subscribing to fps.current is what makes Nexus measure: the trace runs while a tile uses it and stops after.
  const live = useTopic<Fps>('fps.current').data;
  // Read once, so the arguments stay the same between renders; the range reaches far enough ahead to include the session in progress.
  const [from] = useState(() => Math.floor(Date.now() / HOUR_MS) * HOUR_MS - DAY_MS);
  const recent = useHostAction<Sessions>('fps.sessions', { args: { from, to: from + 3 * DAY_MS, limit: 5 }, refreshMs: 60000 }).data;
  if (!live) return <Empty title="Reading frame rate" icon="gauge" compact />;
  if (!live.supported) return <Empty title="Frame rate is not available here" icon="gauge" compact />;
  const last = recent?.sessions[recent.sessions.length - 1];
  return (
    <Stack direction="column" justify="center" gap={4} padding={12} grow>
      <Stat label="FPS" value={live.active && live.fps !== undefined ? Math.round(live.fps) : '--'} />
      {last ? <Text value={`${last.name}: ${Math.round(last.avgFps)} avg`} size={12} /> : null}
    </Stack>
  );
}

mount(App);
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.fps-meter",
  "name": "FPS Meter",
  "version": "0.1.0",
  "description": "Frame rate of the game in front.",
  "author": {
    "name": "Example Author"
  },
  "min_nexus_version": "3.1.13",
  "runtime": "sdk",
  "page": false,
  "sizes": [
    "2x2"
  ],
  "default_size": "2x2",
  "capabilities": {
    "dispatch": [
      "fps.current",
      "fps.sessions"
    ],
    "config": false,
    "code": "worker"
  }
}
```

## hand-written-sensor

Hand-written Sensor. Path B. Use it when you write the module by hand with no toolchain, which is the path an AI agent takes to produce a widget in one file. There are no `import` or `export` statements and no JSX: read `React`, `UI` and `SDK` from `globalThis.__nexusRuntime`, build elements with `createElement`, and call `mount(App)` once. The manifest is the same as for a built app.

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.hand-written-sensor",
  "name": "Hand-written Sensor",
  "version": "0.1.0",
  "description": "A sensor ring in one hand-written module, no build step.",
  "author": { "name": "Example Author" },
  "min_nexus_version": "3.1.11",
  "runtime": "sdk",
  "page": false,
  "sizes": ["2x2"],
  "default_size": "2x2",
  "capabilities": {
    "sensors.read": ["cpu.*"],
    "config": true,
    "code": "worker"
  },
  "settings": [
    { "key": "sensor", "type": "sensor", "label": "Sensor", "filter": "cpu.*", "default": "cpu.*.temperature.*" }
  ]
}
```

File `widget.mjs`:

```js
// No build step and no import statements: a worker has no import map, so everything
// comes from the host runtime. Elements are React.createElement calls, not JSX.
const { React, UI, SDK } = globalThis.__nexusRuntime;
const { createElement: h, useEffect } = React;
const { Stack, Text, Ring } = UI;
const { mount, useLocalState, useSensor, useSettings, usePreview } = SDK;

function App() {
  const { sensor } = useSettings();
  // A glob returns whichever matching reading arrived last, so pin the first id that matched.
  const [pin, setPin] = useLocalState({ pattern: '', id: '' });
  const id = pin.pattern === sensor && pin.id ? pin.id : sensor;
  // The reading is an object, not a number, and undefined until the first one arrives.
  const live = useSensor(id);
  // The catalog preview has its data stubbed: draw sample values there.
  const reading = usePreview() ? { id: 'sample', name: 'CPU', value: 62, formatted: '62 C' } : live;
  useEffect(() => {
    if (reading && reading.id !== pin.id) setPin({ pattern: sensor, id: reading.id });
  }, [reading, pin.id, sensor]);
  return h(
    Stack,
    { direction: 'column', align: 'center', justify: 'center', gap: 6, padding: 12, grow: true },
    h(Ring, { value: reading ? reading.value : 0, min: 0, max: 100, label: reading ? reading.formatted : '...' }),
    h(Text, { value: reading ? reading.name : sensor, tone: 'text-dim', size: 12, truncate: true }),
  );
}

// The only registration. Forgetting it gives a blank tile and no error.
mount(App);
```

## history-chart

History Chart. Path A. Use it for a metric the user wants to look back over. Samples carry their own time, so `Chart` runs in axis mode with real time on x and the host formats it by the user's clock setting. A `Brush` under the chart picks the visible window: it follows the user at once and `onChange` fires once on release, which is when the app stores the window. For a plain sparkline of recent values, use the sensor-chart recipe.

File `index.tsx`:

```tsx
import { useEffect } from 'react';
import { mount, useLatest, useLocalState, useSensors, useTick } from '@hello-nexus/sdk';
import { Stack, Text, Chart, Brush } from '@hello-nexus/sdk/ui';

interface Reading { type: string; name: string; value: number; formatted: string }

const SAMPLE_MS = 2000;
const KEEP = 300;

function App() {
  const cpu = useSensors('cpu.*') as Reading[];
  const load = cpu.find((r) => r.type === 'Load' && /total/i.test(r.name)) ?? cpu.find((r) => r.type === 'Load');
  // Samples carry their own time so the chart x axis is real time, and survive a tile reload.
  const [s, set] = useLocalState({ times: [] as number[], values: [] as number[], from: 0, to: 0 });
  const tick = useTick(SAMPLE_MS);
  const latest = useLatest({ value: load?.value, s, set });
  useEffect(() => {
    const { value, s: cur, set: save } = latest.current;
    if (value === undefined) return;
    save({ times: [...cur.times, Date.now()].slice(-KEEP), values: [...cur.values, value].slice(-KEEP) });
  }, [tick, latest]);

  if (s.times.length < 2) return <Text value="Collecting samples..." tone="text-dim" size={12} />;
  const start = s.times[0];
  const end = s.times[s.times.length - 1];
  // A window of zero means nothing was picked yet: show everything.
  const from = s.to > s.from ? Math.max(s.from, start) : start;
  const to = s.to > s.from ? Math.min(s.to, end) : end;
  const shown = s.times.map((t, i) => i).filter((i) => s.times[i] >= from && s.times[i] <= to);
  return (
    <Stack direction="column" gap={6} padding={12} grow>
      <Text value="CPU load" tone="text-dim" size={12} />
      <Chart
        axes
        height={140}
        unit="%"
        decimals={0}
        yDomain={[0, 100]}
        series={[{ name: 'CPU', tone: 'accent', x: shown.map((i) => s.times[i]), values: shown.map((i) => s.values[i]) }]}
      />
      {/* onChange fires once on release; the strip follows the drag by itself in between. */}
      <Brush
        domain={[start, end]}
        range={[from, to]}
        silhouette={s.times.map((t, i) => ({ t, v: s.values[i] }))}
        edgeLabels
        onChange={([a, b]) => set({ from: a, to: b })}
      />
    </Stack>
  );
}

mount(App);
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.history-chart",
  "name": "History Chart",
  "version": "0.1.0",
  "description": "CPU load history with a brush to pick the window.",
  "author": { "name": "Example Author" },
  "min_nexus_version": "3.1.13-0",
  "runtime": "sdk",
  "page": false,
  "sizes": ["4x2", "4x4"],
  "default_size": "4x4",
  "capabilities": {
    "sensors.read": ["cpu.*"],
    "config": false,
    "code": "worker"
  }
}
```

## home-assistant-controls

Home Assistant Controls. Path A. Use it for Home Assistant controls over the connection the user set up in Nexus: homeAssistant.entities lists the entities (the topic of the same name pushes changes) and homeAssistant.setEntity controls one with the commands its domain takes. Show a setup message when configured is false, and a retry message when connected is false.

File `index.tsx`:

```tsx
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
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.home-assistant-controls",
  "name": "Home Assistant Controls",
  "version": "0.1.0",
  "description": "Toggle Home Assistant lights and switches.",
  "author": {
    "name": "Example Author"
  },
  "min_nexus_version": "3.1.13",
  "runtime": "sdk",
  "page": false,
  "sizes": [
    "4x4"
  ],
  "default_size": "4x4",
  "capabilities": {
    "dispatch": [
      "homeAssistant.entities",
      "homeAssistant.setEntity"
    ],
    "config": false,
    "code": "worker"
  }
}
```

## lighting-color

Lighting Color. Path A. Use it for a control that sets the lights to one exact color: lighting.setColor takes a hex string and the lights show those exact red, green and blue values, not just the hue. Pass devices (ids from lighting.devices) to color only those devices and leave the rest on the global mode.

File `index.tsx`:

```tsx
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
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.lighting-color",
  "name": "Lighting Color",
  "version": "0.1.0",
  "description": "A color picker that sets every light to the exact color.",
  "author": { "name": "Example Author" },
  "min_nexus_version": "3.1.13",
  "runtime": "sdk",
  "page": false,
  "sizes": ["2x2", "4x2"],
  "default_size": "4x2",
  "capabilities": {
    "dispatch": ["lighting.setColor"],
    "config": false,
    "code": "worker"
  }
}
```

## lighting-effects

Lighting Effects. Path A. Use it to start a lighting effect and tune its values, or switch saved lighting presets: lighting.effects lists every effect key with its display name and parameter ranges, lighting.setEffect starts one by key (pass devices to start it on only those devices, for example a keyboard-only effect gallery, or followGlobal to return them to the global mode), and lighting.presets with lighting.applyPreset handle presets.

File `index.tsx`:

```tsx
import { mount, useDispatch, useHostAction, useLocalState } from '@hello-nexus/sdk';
import { Stack, Select, Slider, ChipGroup, Empty } from '@hello-nexus/sdk/ui';

interface Param { name: string; min: number; max: number; step: number; default: number }
interface Effect { key: string; name: string; kind: string; params: Param[] }

function App() {
  const effects = useHostAction<{ effects: Effect[] }>('lighting.effects').data?.effects;
  const presets = useHostAction<{ presets: { id: string; name: string }[]; activeId: string | null }>('lighting.presets', { refreshMs: 10000 }).data;
  const dispatch = useDispatch();
  const [s, set] = useLocalState({ key: 'rainbow', level: {} as Record<string, number> });
  if (!effects) return <Empty title="Loading effects" icon="sparkles" compact />;
  const effect = effects.find((e) => e.key === s.key) ?? effects[0];
  // An unknown key or a name the effect does not declare comes back as ok: false with a message.
  const start = (params: Record<string, number> = {}) => { void dispatch('lighting.setEffect', { key: effect.key, params }); };
  return (
    <Stack direction="column" gap={8} padding={12} grow>
      <Select
        value={effect.key}
        options={effects.map((e) => ({ value: e.key, label: e.name }))}
        onChange={(key) => { set({ key, level: {} }); void dispatch('lighting.setEffect', { key }); }}
      />
      {effect.params.slice(0, 3).map((p) => (
        <Slider
          key={p.name}
          label={p.name}
          value={s.level[p.name] ?? p.default}
          min={p.min}
          max={p.max}
          step={p.step}
          onInput={(v) => set({ level: { ...s.level, [p.name]: v } })}
          onChange={(v) => start({ [p.name]: v })}
        />
      ))}
      {presets && presets.presets.length ? (
        <ChipGroup
          value={presets.activeId ?? undefined}
          options={presets.presets.map((p) => ({ key: p.id, label: p.name }))}
          onChange={(id) => { void dispatch('lighting.applyPreset', { id }); }}
          wrap
        />
      ) : null}
    </Stack>
  );
}

mount(App);
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.lighting-effects",
  "name": "Lighting Effects",
  "version": "0.1.0",
  "description": "Pick an effect, tune its values, and apply saved lighting presets.",
  "author": { "name": "Example Author" },
  "min_nexus_version": "3.1.13",
  "runtime": "sdk",
  "page": false,
  "sizes": ["4x4"],
  "default_size": "4x4",
  "capabilities": {
    "dispatch": ["lighting.effects", "lighting.setEffect", "lighting.presets", "lighting.applyPreset"],
    "config": false,
    "code": "worker"
  }
}
```

## live-state-topics

Live State. Path A. Use it when a widget should follow lighting, cooling or volume as they change instead of polling. Each topic is the read action of the same name, so the grant is the action's own.

File `index.tsx`:

```tsx
import { mount, useTopic } from '@hello-nexus/sdk';
import { Stack, Stat } from '@hello-nexus/sdk/ui';

interface Lighting { sync: string }
interface Cooling { channels: unknown[] }
interface Volume { supported: boolean; volume: number; muted: boolean }

function App() {
  // Each topic is the read action of the same name, pushed when Nexus announces a change. Every one must be in capabilities.dispatch.
  const lighting = useTopic<Lighting>('lighting.state').data;
  const cooling = useTopic<Cooling>('cooling.state').data;
  const volume = useTopic<Volume>('audio.volume').data;
  return (
    <Stack direction="row" justify="center" align="center" gap={16} padding={12} grow>
      <Stat label="Lighting" value={lighting ? lighting.sync : '...'} />
      <Stat label="Fans" value={cooling ? cooling.channels.length : '...'} />
      <Stat label="Volume" value={volume ? (volume.muted ? 'Muted' : `${Math.round(volume.volume * 100)}%`) : '...'} />
    </Stack>
  );
}

mount(App);
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.live-state-topics",
  "name": "Live State",
  "version": "0.1.0",
  "description": "Lighting mode, fan count and speaker volume, pushed as they change.",
  "author": { "name": "Example Author" },
  "min_nexus_version": "3.1.13",
  "runtime": "sdk",
  "page": false,
  "sizes": ["4x2"],
  "default_size": "4x2",
  "capabilities": {
    "dispatch": ["lighting.state", "cooling.state", "audio.volume"],
    "config": false,
    "code": "worker"
  }
}
```

## media-art-seek

Art and Seek. Path A. Use it to show the current song's album art and let the user seek: media.nowPlaying carries the art as a data URL that ui-image draws directly, and media.seek takes an absolute position in milliseconds.

File `index.tsx`:

```tsx
import { mount, useDispatch, useLocalState, useTopic } from '@hello-nexus/sdk';
import { Stack, Text, Image, Slider, Empty } from '@hello-nexus/sdk/ui';

interface NowPlaying {
  albumArt: string | null;
  song: { title: string; artist: string };
  playback: { positionMs: number; durationMs: number };
  controls: { isSeekEnabled: boolean };
}

function App() {
  const now = useTopic<NowPlaying | null>('media.nowPlaying').data;
  const dispatch = useDispatch();
  // dragging holds the slider's own value while a finger or pointer is down.
  const [s, set] = useLocalState({ dragging: false, at: 0 });
  if (!now) return <Empty title="Nothing playing" icon="music" compact />;
  const { song, playback, controls } = now;
  return (
    <Stack direction="row" align="center" gap={12} padding={12} grow>
      {/* albumArt is a data: URL, or null when the player has no art. */}
      {now.albumArt ? <Image src={now.albumArt} alt={song.title} width={96} height={96} radius={8} /> : null}
      <Stack direction="column" gap={6} grow>
        <Text value={song.title} weight="bold" truncate />
        <Text value={song.artist} tone="text-dim" size={12} truncate />
        <Slider
          value={s.dragging ? s.at : playback.positionMs}
          min={0}
          max={playback.durationMs || 1}
          step={1000}
          disabled={!controls.isSeekEnabled}
          onInput={(v) => set({ dragging: true, at: v })}
          onChange={(v) => { set({ dragging: false }); void dispatch('media.seek', { positionMs: Math.round(v) }); }}
        />
      </Stack>
    </Stack>
  );
}

mount(App);
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.media-art-seek",
  "name": "Art and Seek",
  "version": "0.1.0",
  "description": "Album art with a seek slider for the current song.",
  "author": { "name": "Example Author" },
  "min_nexus_version": "3.1.13",
  "runtime": "sdk",
  "page": false,
  "sizes": ["4x2", "4x4"],
  "default_size": "4x4",
  "capabilities": {
    "dispatch": ["media.nowPlaying", "media.seek"],
    "config": false,
    "code": "worker"
  }
}
```

## notes-markdown

Notes. Path A. Use it for text the user writes or a feed supplies. `Markdown` renders paragraphs, lists, emphasis, code and https links in the host, with no HTML path. The title is edited through `PromptDialog`, which the user can always dismiss, and an emoji button shows `Popover` with the trigger as a prop and `EmojiPicker` as its content. Keeping the title apart from the body means a confirmed prompt can never overwrite the text.

File `index.tsx`:

```tsx
import { mount, useLocalState } from '@hello-nexus/sdk';
import { Stack, Scroll, Text, Markdown, Button, PromptDialog, Popover, EmojiPicker } from '@hello-nexus/sdk/ui';

function App() {
  // The title is its own field, so confirming the prompt never touches the body.
  const [s, set] = useLocalState({
    title: 'Notes',
    body: 'Tap **Edit** to rename this note.\n\n- Markdown renders in the host\n- Links open only when they are https',
    editing: false,
    picking: false,
  });
  return (
    <Stack direction="column" gap={8} padding={12} grow>
      <Scroll direction="vertical" grow>
        <Markdown value={`# ${s.title}\n\n${s.body}`} size={13} />
      </Scroll>
      <Stack direction="row" gap={8} justify="end">
        {/* The trigger is a prop and the card content its children; set open false in onClose. */}
        <Popover
          open={s.picking}
          placement="top-end"
          ariaLabel="Add an emoji"
          onClose={() => set({ picking: false })}
          trigger={<Button label="Emoji" size="sm" variant="ghost" onPress={() => set({ picking: !s.picking })} />}
        >
          <EmojiPicker searchable onSelect={(emoji) => set({ body: `${s.body} ${emoji}`, picking: false })} />
        </Popover>
        <Button label="Rename" size="sm" onPress={() => set({ editing: true })} />
      </Stack>
      {/* The user can always cancel; the dialog opens again when editing goes false then true. */}
      <PromptDialog
        open={s.editing}
        title="Rename note"
        initialValue={s.title}
        onConfirm={(v) => set({ title: v, editing: false })}
        onCancel={() => set({ editing: false })}
      />
      <Text value={`${s.body.length} characters`} tone="text-dim" size={11} />
    </Stack>
  );
}

mount(App);
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.notes-markdown",
  "name": "Notes",
  "version": "0.1.0",
  "description": "A note rendered as markdown, edited through a prompt.",
  "author": { "name": "Example Author" },
  "min_nexus_version": "3.1.13-0",
  "runtime": "sdk",
  "page": false,
  "sizes": ["2x2", "4x2", "4x4"],
  "default_size": "4x2",
  "capabilities": {
    "config": false,
    "code": "worker"
  }
}
```

## now-playing

Now Playing. Path A. Use it for anything driven by the current media session. `useTopic('media.nowPlaying')` is the push source, and a `typeof useTopic === 'function'` guard falls back to `useHostAction` polling so the app also runs on a Nexus older than the topic. Both reads and the `media.transport` write need their names in `capabilities.dispatch`. The result is `null` when nothing plays, so render an empty state for it. Frames arrive on player events, not every second, so the app advances the position locally from the frame's arrival time while playing.

File `index.tsx`:

```tsx
import { useRef } from 'react';
import { mount, useDispatch, useHostAction, useTick, useTopic } from '@hello-nexus/sdk';
import { Stack, Text, Bar, Button, Empty } from '@hello-nexus/sdk/ui';

interface NowPlaying {
  song: { title: string; artist: string; album: string };
  playback: { playing: boolean; positionMs: number; durationMs: number; playbackRate: number };
}

// useTopic pushes on player events. A host older than it has no such export, so the guard
// falls back to polling. The choice is made once per worker, so the hook order never changes.
const useNowPlaying = typeof useTopic === 'function'
  ? () => useTopic<NowPlaying | null>('media.nowPlaying').data
  : () => useHostAction<NowPlaying | null>('media.nowPlaying', { refreshMs: 3000 }).data;

type Transport = 'prev' | 'playpause' | 'next';

function App() {
  const now = useNowPlaying();
  const dispatch = useDispatch();
  // Frames arrive on player events, not every second: note when one arrived and advance the position locally while playing.
  const clock = useTick(now?.playback.playing ? 1000 : null);
  const seen = useRef({ frame: now, at: clock });
  if (seen.current.frame !== now) seen.current = { frame: now, at: clock };
  const press = (action: Transport) => () => { void dispatch('media.transport', { action }); };
  // null means nothing is playing; undefined means no answer yet.
  if (!now) return <Empty title="Nothing playing" hint="Start a song in any player." icon="music" compact />;
  const { song, playback } = now;
  const elapsed = playback.playing ? (clock - seen.current.at) * (playback.playbackRate || 1) : 0;
  const position = Math.min(playback.durationMs || Infinity, playback.positionMs + Math.max(0, elapsed));
  return (
    <Stack direction="column" justify="center" gap={8} padding={12} grow>
      <Text value={song.title} weight="bold" size={16} truncate />
      <Text value={song.artist} tone="text-dim" size={12} truncate />
      <Bar value={position} min={0} max={playback.durationMs || 1} />
      <Stack direction="row" justify="center" gap={8}>
        <Button icon="skip-back" variant="ghost" onPress={press('prev')} />
        <Button icon={playback.playing ? 'pause' : 'play'} onPress={press('playpause')} />
        <Button icon="skip-forward" variant="ghost" onPress={press('next')} />
      </Stack>
    </Stack>
  );
}

mount(App);
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.now-playing",
  "name": "Now Playing",
  "version": "0.1.0",
  "description": "The current song with transport buttons.",
  "author": { "name": "Example Author" },
  "min_nexus_version": "3.1.11",
  "runtime": "sdk",
  "page": false,
  "sizes": ["4x2", "4x4"],
  "default_size": "4x2",
  "capabilities": {
    "dispatch": ["media.nowPlaying", "media.transport"],
    "config": false,
    "code": "worker"
  }
}
```

## obs-remote

OBS Remote. Path A. Use it for an OBS remote over the WebSocket connection the user set up in Nexus: obs.status reports the connection, scenes and what is recording or streaming, obs.toggleRecording and obs.toggleStreaming flip those (a toggle, so read the state first when a stop would be costly), and obs.setScene switches scene. When OBS is closed or needs a password, connected is false with a reason.

File `index.tsx`:

```tsx
import { mount, useDispatch, useHostAction } from '@hello-nexus/sdk';
import { Stack, Text, Button, ChipGroup, Empty } from '@hello-nexus/sdk/ui';

interface Obs { connected: boolean; reason?: string; activeScene?: string; scenes: string[]; recording: boolean; streaming: boolean }

function App() {
  const obs = useHostAction<Obs>('obs.status', { refreshMs: 3000 }).data;
  const dispatch = useDispatch();
  if (!obs) return <Empty title="Reading OBS" icon="video" compact />;
  if (!obs.connected) {
    return <Empty title={obs.reason === 'auth' ? 'OBS needs its password in Nexus' : 'OBS is not running'} icon="video" compact />;
  }
  return (
    <Stack direction="column" gap={8} padding={12} grow>
      <Stack direction="row" gap={8}>
        <Button label={obs.recording ? 'Stop recording' : 'Record'} tone={obs.recording ? 'bad' : undefined} onPress={() => { void dispatch('obs.toggleRecording'); }} />
        <Button label={obs.streaming ? 'Stop stream' : 'Stream'} tone={obs.streaming ? 'bad' : undefined} onPress={() => { void dispatch('obs.toggleStreaming'); }} />
      </Stack>
      <Text value="Scene" size={12} />
      <ChipGroup
        value={obs.activeScene}
        options={obs.scenes.slice(0, 8).map((s) => ({ key: s, label: s }))}
        onChange={(name) => { void dispatch('obs.setScene', { name }); }}
        wrap
      />
    </Stack>
  );
}

mount(App);
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.obs-remote",
  "name": "OBS Remote",
  "version": "0.1.0",
  "description": "Record, stream and switch OBS scenes.",
  "author": {
    "name": "Example Author"
  },
  "min_nexus_version": "3.1.13",
  "runtime": "sdk",
  "page": false,
  "sizes": [
    "4x4"
  ],
  "default_size": "4x4",
  "capabilities": {
    "dispatch": [
      "obs.status",
      "obs.toggleRecording",
      "obs.toggleStreaming",
      "obs.setScene"
    ],
    "config": false,
    "code": "worker"
  }
}
```

## page-switcher

Page Switcher. Path A. Use it to switch what a display or a Stream Deck shows: panel.pages lists each display panel's saved presets (its pages) and panel.activatePage loads one, and streamdeck.pages and streamdeck.setPage read and move a deck's page. All four are desktop only: on a paired phone the service refuses them and the call returns null. A page past the end is refused rather than clamped.

File `index.tsx`:

```tsx
import { mount, useDispatch, useHostAction } from '@hello-nexus/sdk';
import { Stack, Text, ChipGroup, Button, Empty } from '@hello-nexus/sdk/ui';

interface Panels { panels: { id: string; name: string; activePageId?: string; pages: { id: string; name: string }[] }[] }
interface Decks { decks: { id: string; name: string; connected: boolean; page: number; pageCount: number }[] }

function App() {
  const panels = useHostAction<Panels>('panel.pages', { refreshMs: 5000 }).data;
  // All four actions are desktop only: on a paired phone the service refuses them, the call returns null and neither list loads.
  const decks = useHostAction<Decks>('streamdeck.pages', { refreshMs: 3000 }).data;
  const dispatch = useDispatch();
  if (!panels) return <Empty title="Reading pages" icon="monitor" compact />;
  return (
    <Stack direction="column" gap={8} padding={12} grow>
      {panels.panels.map((p) => (
        <Stack key={p.id} direction="column" gap={4}>
          <Text value={p.name} size={12} />
          <ChipGroup
            value={p.activePageId}
            options={p.pages.map((g) => ({ key: g.id, label: g.name }))}
            onChange={(page) => { void dispatch('panel.activatePage', { panel: p.id, page }); }}
            wrap
          />
        </Stack>
      ))}
      {(decks?.decks ?? []).filter((d) => d.connected).map((d) => (
        <Stack key={d.id} direction="row" align="center" gap={8}>
          <Text value={`${d.name}: ${d.page + 1} of ${d.pageCount}`} size={12} />
          <Button icon="chevron-left" variant="ghost" onPress={() => { void dispatch('streamdeck.setPage', { deck: d.id, page: Math.max(d.page - 1, 0) }); }} />
          <Button icon="chevron-right" variant="ghost" onPress={() => { void dispatch('streamdeck.setPage', { deck: d.id, page: Math.min(d.page + 1, d.pageCount - 1) }); }} />
        </Stack>
      ))}
    </Stack>
  );
}

mount(App);
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.page-switcher",
  "name": "Page Switcher",
  "version": "0.1.0",
  "description": "Switch display panel and Stream Deck pages.",
  "author": {
    "name": "Example Author"
  },
  "min_nexus_version": "3.1.13",
  "runtime": "sdk",
  "page": false,
  "sizes": [
    "4x4"
  ],
  "default_size": "4x4",
  "capabilities": {
    "dispatch": [
      "panel.pages",
      "panel.activatePage",
      "streamdeck.pages",
      "streamdeck.setPage"
    ],
    "config": false,
    "code": "worker"
  }
}
```

## pc-controls

PC Controls. Path A. Use it for PC buttons: system.power locks, sleeps, shuts down, restarts or signs the user out, and system.sendKeys presses a key combination in the window that has focus (`Ctrl+Shift+M`, `F13`). Each call needs the user's yes in a dialog in the Nexus window, naming your app and the exact action, so a button can pause for as long as the user takes and a no comes back as `{ ok: false, error: "declined by the user" }`. Nexus does not ask the same app again for 30 seconds after a no. system.sendKeys only sends keys; it cannot read what the user types. It is desktop only.

File `index.tsx`:

```tsx
import { mount, useDispatch } from '@hello-nexus/sdk';
import { Stack, Button } from '@hello-nexus/sdk/ui';

function App() {
  const dispatch = useDispatch();
  // Each press opens a confirmation dialog in the Nexus window; nothing runs until the user allows that exact call.
  return (
    <Stack direction="column" justify="center" gap={8} padding={12} grow>
      <Button label="Lock" icon="lock" onPress={() => { void dispatch('system.power', { action: 'lock' }); }} />
      <Button label="Sleep" onPress={() => { void dispatch('system.power', { action: 'sleep' }); }} />
      <Button label="Mute mic" variant="ghost" onPress={() => { void dispatch('system.sendKeys', { keys: 'Ctrl+Shift+M' }); }} />
    </Stack>
  );
}

mount(App);
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.pc-controls",
  "name": "PC Controls",
  "version": "0.1.0",
  "description": "Lock or sleep the PC and send a key combination.",
  "author": {
    "name": "Example Author"
  },
  "min_nexus_version": "3.1.13",
  "runtime": "sdk",
  "page": false,
  "sizes": [
    "2x2"
  ],
  "default_size": "2x2",
  "capabilities": {
    "dispatch": [
      "system.power",
      "system.sendKeys"
    ],
    "config": false,
    "code": "worker"
  }
}
```

## profile-switcher

Profile Switcher. Path A. Use it to switch settings profiles: profiles.list reads them and profiles.switch changes every per-profile setting at once. The service answers first and switches after the reply, and apps that keep profile data restart; keep nothing you need only in memory.

File `index.tsx`:

```tsx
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
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.profile-switcher",
  "name": "Profile Switcher",
  "version": "0.1.0",
  "description": "Switch between settings profiles.",
  "author": { "name": "Example Author" },
  "min_nexus_version": "3.1.13",
  "runtime": "sdk",
  "page": false,
  "sizes": ["2x2"],
  "default_size": "2x2",
  "capabilities": {
    "dispatch": ["profiles.list", "profiles.switch"],
    "config": false,
    "code": "worker"
  }
}
```

## sensor-chart

Sensor Chart. Path A. Use it for anything plotted over time. The app samples a sensor on a `useTick` interval, keeps a fixed-length history in `useLocalState`, and hands the numbers to `Chart` as one area series with a fixed `min` and `max` so the scale does not jump. For one bare line with no axes, use `Sparkline` instead.

File `index.tsx`:

```tsx
import { useEffect } from 'react';
import { mount, useLatest, useLocalState, useSensors, useTick } from '@hello-nexus/sdk';
import { Stack, Text, Chart } from '@hello-nexus/sdk/ui';

interface Reading { type: string; name: string; value: number; formatted: string }

const SAMPLES = 60;

function App() {
  const cpu = useSensors('cpu.*') as Reading[];
  const load = cpu.find((r) => r.type === 'Load' && /total/i.test(r.name)) ?? cpu.find((r) => r.type === 'Load');
  // History lives in useLocalState, which the host keeps across reloads of the tile.
  const [s, set] = useLocalState({ history: [] as number[] });
  const tick = useTick(2000);
  // The effect runs once per tick and reads the newest values through a stable ref.
  const latest = useLatest({ value: load?.value, history: s.history, save: set });
  useEffect(() => {
    const { value, history, save } = latest.current;
    if (value !== undefined) save({ history: [...history, value].slice(-SAMPLES) });
  }, [tick, latest]);
  return (
    <Stack direction="column" gap={6} padding={12} grow>
      <Stack direction="row" align="baseline" justify="between">
        <Text value="CPU load" tone="text-dim" size={12} />
        <Text value={load?.formatted ?? '...'} weight="bold" tabular />
      </Stack>
      <Chart series={[{ values: s.history, tone: 'accent', area: true }]} min={0} max={100} gridlines />
    </Stack>
  );
}

mount(App);
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.sensor-chart",
  "name": "Sensor Chart",
  "version": "0.1.0",
  "description": "CPU load over the last two minutes.",
  "author": { "name": "Example Author" },
  "min_nexus_version": "3.1.13-0",
  "runtime": "sdk",
  "page": false,
  "sizes": ["4x2", "4x4"],
  "default_size": "4x2",
  "capabilities": {
    "sensors.read": ["cpu.*"],
    "config": false,
    "code": "worker"
  }
}
```

## settings-driven

Settings Driven. Path A. Use it when the user should configure the tile. It declares one setting of every common type in the manifest (`sensor` picker with a `filter`, `select`, `number` with `min` and `max`, `color`, `boolean`), always with a `default`, and reads them live with `useSettings`. The `sensor` picker only lists readings the `sensors.read` globs allow, so grant a family wide enough for it. A `color` setting is a hex string, which the `tone` prop accepts directly.

File `index.tsx`:

```tsx
import { useEffect } from 'react';
import { mount, useLocalState, useSensor, useSettings } from '@hello-nexus/sdk';
import { Stack, Text, Ring, Gauge, Bar } from '@hello-nexus/sdk/ui';

interface Settings { sensor: string; style: 'ring' | 'gauge' | 'bar'; max: number; tone: `#${string}`; showName: boolean }
interface Reading { id: string; value: number; formatted: string; units: string; name: string }

function App() {
  // Settings are read only: the user changes them in the Nexus settings pane.
  const { sensor, style, max, tone, showName } = useSettings<Settings>();
  // The setting can be a glob (the default is), and a glob returns whichever matching reading
  // arrived last, so pin the first id that matched and read that exact id from then on.
  const [pin, setPin] = useLocalState({ pattern: '', id: '' });
  const id = pin.pattern === sensor && pin.id ? pin.id : sensor;
  const reading = useSensor(id) as Reading | undefined;
  useEffect(() => {
    if (reading && reading.id !== pin.id) setPin({ pattern: sensor, id: reading.id });
  }, [reading, pin.id, sensor, setPin]);
  const value = reading?.value ?? 0;
  const label = reading ? reading.formatted : '...';
  return (
    <Stack direction="column" align="center" justify="center" gap={6} padding={12} grow>
      {style === 'gauge' ? <Gauge value={value} min={0} max={max} label={label} tone={tone} /> : null}
      {style === 'bar' ? <Bar value={value} min={0} max={max} label={label} tone={tone} /> : null}
      {style === 'ring' ? <Ring value={value} min={0} max={max} label={label} tone={tone} /> : null}
      {showName ? <Text value={reading?.name ?? sensor} tone="text-dim" size={12} truncate /> : null}
    </Stack>
  );
}

mount(App);
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.settings-driven",
  "name": "Settings Driven",
  "version": "0.1.0",
  "description": "One sensor, shown the way the user picks.",
  "author": { "name": "Example Author" },
  "min_nexus_version": "3.1.11",
  "runtime": "sdk",
  "page": false,
  "sizes": ["2x2", "4x2"],
  "default_size": "2x2",
  "capabilities": {
    "sensors.read": ["cpu.*", "gpu.*"],
    "config": true,
    "code": "worker"
  },
  "settings": [
    { "key": "sensor", "type": "sensor", "label": "Sensor", "filter": "*.temperature.*", "default": "cpu.*.temperature.*" },
    { "key": "style", "type": "select", "label": "Style", "options": ["ring", "gauge", "bar"], "default": "ring" },
    { "key": "max", "type": "number", "label": "Scale maximum", "min": 20, "max": 200, "step": 5, "default": 100 },
    { "key": "tone", "type": "color", "label": "Color", "default": "#ff8800" },
    { "key": "showName", "type": "boolean", "label": "Show the sensor name", "default": true }
  ]
}
```

## status-panel

Status Panel. Path A. Use it for a panel of things the user can see and switch: services, devices, jobs. `StatusRow` is one monitored thing with a chip, a note and an optional `toggle` that flips at once; `SettingRow` puts a control (`Stepper`, `Select`, `Toggle`) beside its label the way native settings pages do. The app stores each change in `useLocalState`, and a switch the app refuses reverts by itself after the wait in the Limits table.

File `index.tsx`:

```tsx
import { mount, useLocalState, useSettings } from '@hello-nexus/sdk';
import { Stack, Scroll, SettingRow, StatusRow, Toggle, Select, Stepper, Section } from '@hello-nexus/sdk/ui';

interface Settings { title?: string }

const SERVICES = [
  { id: 'sync', name: 'Cloud sync', note: 'Last run 4 minutes ago' },
  { id: 'backup', name: 'Backups', note: 'Next run tonight' },
  { id: 'update', name: 'Updates', note: 'Checked this morning' },
];

function App() {
  const { title = 'Status' } = useSettings<Settings>();
  // The switches and the pickers answer at once; the app stores what the user chose.
  const [s, set] = useLocalState({ enabled: { sync: true, backup: true, update: false } as Record<string, boolean>, every: 15, mode: 'balanced', notify: true });
  const running = SERVICES.filter((x) => s.enabled[x.id]).length;
  return (
    <Scroll direction="vertical" gap={8} padding={12} grow>
      <Section title={`${title}: ${running} of ${SERVICES.length} on`} />
      <Stack direction="column" gap={4}>
        {SERVICES.map((x) => (
          <StatusRow
            key={x.id}
            name={x.name}
            note={x.note}
            chip={{ label: s.enabled[x.id] ? 'On' : 'Off', tone: s.enabled[x.id] ? 'good' : 'text-dim' }}
            dimmed={!s.enabled[x.id]}
            toggle={s.enabled[x.id]}
            onToggle={(on) => set({ enabled: { ...s.enabled, [x.id]: on } })}
          />
        ))}
      </Stack>
      <SettingRow label="Check every" description="Minutes between runs" state={{ label: `${s.every} min`, tone: 'neutral' }}>
        <Stepper value={s.every} min={5} max={60} step={5} onChange={(v) => set({ every: v })} />
      </SettingRow>
      <SettingRow label="Mode" description="How hard the services work">
        <Select
          value={s.mode}
          options={[{ value: 'quiet', label: 'Quiet' }, { value: 'balanced', label: 'Balanced' }, { value: 'fast', label: 'Fast' }]}
          onChange={(v) => set({ mode: v })}
        />
      </SettingRow>
      <SettingRow label="Notify on failure">
        <Toggle value={s.notify} label="Notify on failure" onChange={(on) => set({ notify: on })} />
      </SettingRow>
    </Scroll>
  );
}

mount(App);
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.status-panel",
  "name": "Status Panel",
  "version": "0.1.0",
  "description": "A list of services with switches and settings rows.",
  "author": { "name": "Example Author" },
  "min_nexus_version": "3.1.13-0",
  "runtime": "sdk",
  "page": false,
  "sizes": ["2x4", "4x4"],
  "default_size": "2x4",
  "capabilities": {
    "config": true,
    "code": "worker"
  },
  "settings": [
    { "key": "title", "type": "string", "label": "Title", "default": "Status" }
  ]
}
```

## system-monitor

System Monitor. Path A. Use it for a read-only dashboard tile that shows several hardware sensors at once. It reads whole families with `useSensors('cpu.*')` and picks readings by `type` and `name`, because exact sensor ids differ per machine, and it lays out from `useSize()` so one component fits every size in the manifest. Start here for any monitoring widget, and swap the `Ring`, `Gauge` and `Stat` for what you need.

File `index.tsx`:

```tsx
import { mount, useSensors, useSize } from '@hello-nexus/sdk';
import { Stack, Grid, Ring, Gauge, Stat } from '@hello-nexus/sdk/ui';

interface Reading { id: string; name: string; type: string; value: number; formatted: string; units: string }

// A sensor id differs per machine, so match by family glob and pick readings by type and name.
const pick = (rows: Reading[], type: string, name?: RegExp) =>
  rows.find((r) => r.type === type && (!name || name.test(r.name))) ?? rows.find((r) => r.type === type);

function App() {
  const { width, height } = useSize();
  const cpu = useSensors('cpu.*') as Reading[];
  const gpu = useSensors('gpu.*') as Reading[];
  const mem = useSensors('memory.*') as Reading[];
  const load = pick(cpu, 'Load', /total/i);
  const cpuTemp = pick(cpu, 'Temperature', /package|average|total/i);
  const gpuTemp = pick(gpu, 'Temperature', /core|gpu/i);
  const used = pick(mem, 'Load', /memory/i);
  // Lay out from the real tile size: the same component renders at every size in the manifest.
  return (
    <Stack direction={width >= height * 1.4 ? 'row' : 'column'} align="center" justify="center" gap={12} padding={12} grow>
      <Ring value={load?.value ?? 0} min={0} max={100} label={load?.formatted ?? '...'} sublabel="CPU" />
      <Gauge value={gpuTemp?.value ?? 0} min={20} max={100} label={gpuTemp?.formatted ?? '...'} sublabel="GPU" tone="warn" />
      <Grid columns={1} gap={6}>
        <Stat label="CPU temp" value={cpuTemp?.formatted ?? '...'} />
        <Stat label="Memory" value={used?.formatted ?? '...'} />
      </Grid>
    </Stack>
  );
}

mount(App);
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.system-monitor",
  "name": "System Monitor",
  "version": "0.1.0",
  "description": "CPU load, GPU temperature and memory use at a glance.",
  "author": { "name": "Example Author" },
  "min_nexus_version": "3.1.13-0",
  "runtime": "sdk",
  "page": false,
  "sizes": ["2x2", "4x2"],
  "default_size": "4x2",
  "capabilities": {
    "sensors.read": ["cpu.*", "gpu.*", "memory.*"],
    "config": false,
    "code": "worker"
  }
}
```

## volume-mixer

Volume Mixer. Path A. Use it for speaker and microphone controls: audio.volume and audio.mic read level and mute, audio.setMute and audio.setMicMute switch them, and media.setVolume sets the speaker level.

File `index.tsx`:

```tsx
import { mount, useDispatch, useHostAction, useTopic } from '@hello-nexus/sdk';
import { Stack, Slider, Toggle } from '@hello-nexus/sdk/ui';

interface Level { supported: boolean; volume: number; muted: boolean }

function App() {
  const speaker = useTopic<Level>('audio.volume').data;
  // The microphone has no push topic, so it is read on a timer.
  const mic = useHostAction<Level>('audio.mic', { refreshMs: 3000 }).data;
  const dispatch = useDispatch();
  return (
    <Stack direction="column" justify="center" gap={8} padding={12} grow>
      <Slider
        value={Math.round((speaker?.volume ?? 0) * 100)}
        min={0}
        max={100}
        step={1}
        label="Volume"
        disabled={!speaker?.supported}
        onChange={(v) => { void dispatch('media.setVolume', { value: v / 100 }); }}
      />
      <Toggle label="Mute speakers" value={speaker?.muted ?? false} onChange={(muted) => { void dispatch('audio.setMute', { muted }); }} />
      <Toggle label="Mute microphone" value={mic?.muted ?? false} disabled={!mic?.supported} onChange={(muted) => { void dispatch('audio.setMicMute', { muted }); }} />
    </Stack>
  );
}

mount(App);
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.volume-mixer",
  "name": "Volume Mixer",
  "version": "0.1.0",
  "description": "Speaker volume and mute, and microphone mute.",
  "author": { "name": "Example Author" },
  "min_nexus_version": "3.1.13",
  "runtime": "sdk",
  "page": false,
  "sizes": ["4x2"],
  "default_size": "4x2",
  "capabilities": {
    "dispatch": ["audio.volume", "audio.setMute", "audio.mic", "audio.setMicMute", "media.setVolume"],
    "config": false,
    "code": "worker"
  }
}
```

## world-clock

World Clock. Path A. Use it for anything time based. `useTick(ms)` re-renders on an interval (pick the slowest interval the display needs), `Intl.DateTimeFormat` does the zone math without a library, and the list of zones is a manifest `text` setting the user edits. It also shows the two-surface form: `mount({ cell, page })` with `"page": true`, where the page hosts the native `WorldClock` map.

File `index.tsx`:

```tsx
import { mount, useSettings, useTick } from '@hello-nexus/sdk';
import { Stack, Text, ViewHeader, WorldClock } from '@hello-nexus/sdk/ui';

// An unknown zone makes Intl throw, so a bad entry shows a dash instead of breaking the tile.
function timeIn(zone: string, now: number): string {
  try {
    return new Intl.DateTimeFormat(undefined, { timeZone: zone, hour: '2-digit', minute: '2-digit' }).format(now);
  } catch {
    return '--:--';
  }
}

function Cell() {
  const { zones } = useSettings<{ zones: string }>();
  const now = useTick(10000);
  const list = zones.split(',').map((z) => z.trim()).filter(Boolean).slice(0, 4);
  return (
    <Stack direction="column" justify="center" gap={6} padding={12} grow>
      {list.map((zone) => (
        <Stack key={zone} direction="row" align="baseline" justify="between">
          <Text value={zone.split('/').pop()?.replace(/_/g, ' ') ?? zone} tone="text-dim" size={12} truncate />
          <Text value={timeIn(zone, now)} weight="bold" tabular />
        </Stack>
      ))}
    </Stack>
  );
}

// The page is the same bundle rendered as a full view; "page": true in the manifest opens it.
function Page() {
  return (
    <Stack direction="column" grow>
      <ViewHeader title="World clock" />
      <WorldClock />
    </Stack>
  );
}

mount({ cell: Cell, page: Page });
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.world-clock",
  "name": "World Clock",
  "version": "0.1.0",
  "description": "The time in several cities, and a full world map page.",
  "author": { "name": "Example Author" },
  "min_nexus_version": "3.1.11",
  "runtime": "sdk",
  "page": true,
  "sizes": ["2x2", "4x2"],
  "default_size": "2x2",
  "capabilities": {
    "config": true,
    "code": "worker"
  },
  "settings": [
    { "key": "zones", "type": "text", "label": "Time zones, comma separated", "default": "America/New_York, Europe/Berlin, Asia/Tokyo" }
  ]
}
```
<!-- /gen:recipes -->
