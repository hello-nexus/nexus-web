# Recipes

Complete, small, idiomatic apps to start from. Each recipe is a folder under `sdk/docs/guide/recipes/<name>/` with `manifest.json`, the source (`index.tsx` for Path A, `widget.mjs` for Path B) and a `README.md` that says when to use it. The test suite validates every recipe with `nexus-app validate`, builds every Path A recipe with `nexus-app build`, runs each bundle against a stub of the host runtime and type-checks it against the SDK source, so a recipe cannot rot.

Rules:

1. Copy a recipe instead of writing from nothing. Rename the folder and set `id` to your own reverse-DNS id; the folder name must equal `id` when you install it.
2. Change the data and the layout. Keep the grants: remove an entry from `capabilities` only when the code stops using it.
3. Run `nexus-app validate <dir> --json` after every change and apply each `fix` before anything else (see [Authoring for AI agents](ai-authoring.md)).
4. A recipe that sets `min_nexus_version` uses a component, prop or hook that older Nexus versions lack. Keep the field when you keep that code.

<!-- gen:recipes -->
## brightness-control

Brightness Control. Path A. Use it as the pattern for any control that writes to the host. The slider updates local state on every move (`onInput`), commits once on release (`onChange`) through `useDispatch`, and rolls back to the last confirmed value when the call fails, because a failed dispatch returns `null` and not an error. Every action it calls, the read and the write, is listed in `capabilities.dispatch`.

File `index.tsx`:

```tsx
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
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.brightness-control",
  "name": "Brightness Control",
  "version": "0.1.0",
  "description": "A slider that sets the brightness of the first controllable display.",
  "author": { "name": "Example Author" },
  "min_nexus_version": "3.1.11",
  "runtime": "sdk",
  "page": false,
  "sizes": ["4x2"],
  "default_size": "4x2",
  "capabilities": {
    "dispatch": ["displays.list", "displays.setBrightness"],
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
const { mount, useLocalState, useSensor, useSettings } = SDK;

function App() {
  const { sensor } = useSettings();
  // A glob returns whichever matching reading arrived last, so pin the first id that matched.
  const [pin, setPin] = useLocalState({ pattern: '', id: '' });
  const id = pin.pattern === sensor && pin.id ? pin.id : sensor;
  // The reading is an object, not a number, and undefined until the first one arrives.
  const reading = useSensor(id);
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
