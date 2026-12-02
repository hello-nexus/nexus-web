# Examples

Every example here is a complete app. The test suite builds each one with `nexus-app build` and validates its manifest, and for the hand-written example it parses the module and checks that it calls `mount`. The code below is copied from `sdk/docs/guide/examples/<name>/` by the generator, so it cannot drift.

## hello-sensor

Path A. A ring showing one sensor, chosen in settings. Teaches `useSensor`, `useSettings` and the `sensors.read` grant.

<!-- gen:example-hello-sensor -->
File `index.tsx`:

```tsx
import { useEffect } from 'react';
import { mount, useLocalState, useSensor, useSettings } from '@hello-nexus/sdk';
import { Stack, Text, Ring } from '@hello-nexus/sdk/ui';

interface Settings { sensor: string; max: number }

// useSensor returns the reading object, not a number. It is undefined until the
// first reading arrives, and stays undefined if no sensor matches the id.
interface Reading { id: string; value: number; formatted: string; units: string; name: string }

function App() {
  // The setting is an id or a glob such as "cpu.*.temperature.*". A glob matches several
  // sensors and useSensor returns whichever reading arrived last, so the tile pins the
  // first id that matches and keeps showing that one sensor.
  const { sensor, max } = useSettings<Settings>();
  const [pin, setPin] = useLocalState({ pattern: '', id: '' });
  const id = pin.pattern === sensor && pin.id ? pin.id : sensor;
  const reading = useSensor(id) as Reading | undefined;
  useEffect(() => {
    if (reading && reading.id !== pin.id) setPin({ pattern: sensor, id: reading.id });
  }, [reading, pin.id, sensor, setPin]);
  return (
    <Stack direction="column" align="center" justify="center" gap={6} padding={12} grow>
      <Ring value={reading?.value ?? 0} min={0} max={max} label={reading ? reading.formatted : '...'} sublabel={reading?.units} />
      <Text value={reading?.name ?? sensor} tone="text-dim" size={12} truncate />
    </Stack>
  );
}

mount(App);
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.hello-sensor",
  "name": "Hello Sensor",
  "version": "0.1.0",
  "description": "Shows one hardware sensor as a ring.",
  "author": { "name": "Example Author" },
  "icon": "assets/icon.svg",
  "min_nexus_version": "3.0.0-beta.8",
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
    { "key": "sensor", "type": "sensor", "label": "Sensor id or pattern", "default": "cpu.*.temperature.*" },
    { "key": "max", "type": "number", "label": "Ring maximum", "min": 20, "max": 200, "step": 5, "default": 100 }
  ]
}
```
<!-- /gen:example-hello-sensor -->

## hello-page

Path A. A tile plus a full page with tabs. Teaches `mount({ cell, page })`, `"page": true`, `surfaces`, `useHostAction`, `useLocalState`, `ViewHeader` and the `dispatch` grant.

<!-- gen:example-hello-page -->
File `index.tsx`:

```tsx
import { mount, useHostAction, useLocalState } from '@hello-nexus/sdk';
import { Stack, Text, Badge, ViewHeader, Scroll, Spinner, Empty } from '@hello-nexus/sdk/ui';

interface DeviceList { devices: { id: string; name: string; connected: boolean }[] }
interface DisplayList { displays: { id: string; name: string }[] }

// The tile: shown in the panel grid. Pressing it opens the page (the host does that
// because the manifest sets "page": true).
function Cell() {
  const { data } = useHostAction<DeviceList>('devices.list', { refreshMs: 10000 });
  const count = data?.devices.filter((d) => d.connected).length ?? 0;
  return (
    <Stack direction="column" align="center" justify="center" gap={4} grow>
      <Text value={String(count)} size="2.4em" weight="black" tabular />
      <Text value="devices connected" tone="text-dim" size={12} />
    </Stack>
  );
}

// The page: the same bundle, rendered a second time as an expanded view.
function Page() {
  const [state, set] = useLocalState({ tab: 'devices' });
  const devices = useHostAction<DeviceList>('devices.list', { refreshMs: 5000 });
  const displays = useHostAction<DisplayList>('displays.list', { refreshMs: 5000 });
  const active = state.tab === 'devices' ? devices : displays;
  const rows: { id: string; name: string; connected?: boolean }[] =
    (state.tab === 'devices' ? devices.data?.devices : displays.data?.displays) ?? [];
  return (
    <Stack direction="column" grow>
      <ViewHeader
        title="Hello Page"
        tabs={[{ key: 'devices', label: 'Devices' }, { key: 'displays', label: 'Displays' }]}
        activeTab={state.tab}
        onChange={(tab) => set({ tab })}
      />
      <Scroll grow padding={16} gap={8}>
        {active.loading ? <Spinner /> : null}
        {!active.loading && rows.length === 0 ? <Empty title="Nothing found" hint="Nothing was reported by Nexus." icon="search" /> : null}
        {rows.map((row) => (
          <Stack key={row.id} direction="row" align="center" justify="between">
            <Text value={row.name} />
            {row.connected !== undefined ? <Badge label={row.connected ? 'Connected' : 'Offline'} tone={row.connected ? 'good' : 'text-dim'} /> : null}
          </Stack>
        ))}
      </Scroll>
    </Stack>
  );
}

mount({ cell: Cell, page: Page });
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.hello-page",
  "name": "Hello Page",
  "version": "0.1.0",
  "description": "A tile that opens a full page with tabs and a host action.",
  "author": { "name": "Example Author" },
  "icon": "assets/icon.svg",
  "min_nexus_version": "3.0.0-beta.8",
  "runtime": "sdk",
  "page": true,
  "surfaces": ["desktop", "phone"],
  "sizes": ["2x2", "4x2"],
  "default_size": "2x2",
  "capabilities": {
    "dispatch": ["displays.list", "devices.list"],
    "config": false,
    "code": "worker"
  }
}
```
<!-- /gen:example-hello-page -->

## hello-fetch

Path A. A third-party API through the host proxy. Teaches `useFetch` and the `net.fetch` grant. The host must be listed, and the call must be `https`.

<!-- gen:example-hello-fetch -->
File `index.tsx`:

```tsx
import { mount, useFetch, useSettings } from '@hello-nexus/sdk';
import { Stack, Text, Spinner } from '@hello-nexus/sdk/ui';

interface Settings { latitude: number; longitude: number }
interface Forecast { current?: { temperature_2m: number } }

// A third-party API. The host name must be listed in capabilities.net.fetch, and the
// URL must be https. An app must not call Nexus cloud services.
function App() {
  const { latitude, longitude } = useSettings<Settings>();
  // Settings are numbers once the user has set them. A null URL makes useFetch do nothing.
  const ready = typeof latitude === 'number' && typeof longitude === 'number';
  const url = ready
    ? `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m`
    : null;
  const { data, error, loading } = useFetch<Forecast>(url, { refreshMs: 600_000 });
  return (
    <Stack direction="column" align="center" justify="center" gap={4} grow>
      {loading ? <Spinner /> : null}
      {error ? <Text value="Weather unavailable" tone="bad" size={12} /> : null}
      {data?.current ? <Text value={`${Math.round(data.current.temperature_2m)} C`} size="2.4em" weight="black" tabular /> : null}
    </Stack>
  );
}

mount(App);
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.hello-fetch",
  "name": "Hello Fetch",
  "version": "0.1.0",
  "description": "Reads a public weather API through the host proxy.",
  "author": { "name": "Example Author" },
  "icon": "assets/icon.svg",
  "min_nexus_version": "3.0.0-beta.8",
  "runtime": "sdk",
  "page": false,
  "sizes": ["2x2", "4x2"],
  "default_size": "2x2",
  "capabilities": {
    "net.fetch": ["api.open-meteo.com"],
    "config": true,
    "code": "worker"
  },
  "settings": [
    { "key": "latitude", "type": "number", "label": "Latitude", "min": -90, "max": 90, "step": 0.01, "default": 52.52 },
    { "key": "longitude", "type": "number", "label": "Longitude", "min": -180, "max": 180, "step": 0.01, "default": 13.41 }
  ]
}
```
<!-- /gen:example-hello-fetch -->

## hello-canvas

Path A with a renderer. Teaches `Canvas`, `defineRenderer`, `renderers` in the manifest and props flowing from widget to renderer.

<!-- gen:example-hello-canvas -->
File `index.tsx`:

```tsx
import { mount, useLocalState } from '@hello-nexus/sdk';
import { Canvas, Stack, Button } from '@hello-nexus/sdk/ui';

// The widget owns state and layout; the renderer only draws. props are sent to the
// renderer on start and on every change, so keep them small and JSON-serializable.
function App() {
  const [s, set] = useLocalState({ hue: 0.6 });
  return (
    <Stack direction="column" gap={8} padding={8} grow>
      <Canvas renderer="renderer.mjs" props={{ hue: s.hue }} />
      <Button label="Next color" onPress={() => set({ hue: (s.hue + 0.15) % 1 })} />
    </Stack>
  );
}

mount(App);
```

File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.hello-canvas",
  "name": "Hello Canvas",
  "version": "0.1.0",
  "description": "A GPU canvas drawn by the app's own renderer module.",
  "author": { "name": "Example Author" },
  "icon": "assets/icon.svg",
  "min_nexus_version": "3.0.0-beta.8",
  "runtime": "sdk",
  "page": false,
  "sizes": ["2x2", "4x4"],
  "default_size": "2x2",
  "renderers": ["renderer.mjs"],
  "capabilities": {
    "config": false,
    "code": "worker"
  }
}
```

File `renderer.ts`:

```ts
import { defineRenderer } from '@hello-nexus/sdk/renderer';

// hue in 0..1 to an RGB triple, enough to tint the clear color without a shader.
function hueToRgb(h: number): [number, number, number] {
  const k = (n: number) => (n + h * 6) % 6;
  const f = (n: number) => 1 - Math.max(0, Math.min(k(n), 4 - k(n), 1));
  return [f(5), f(3), f(1)];
}

defineRenderer((ctx) => {
  const gl = ctx.canvas.getContext('webgl');
  if (!gl) {
    ctx.post({ error: 'webgl unavailable' });
    return;
  }
  let hue = Number(ctx.props.hue ?? 0.6);
  const draw = () => {
    const [r, g, b] = hueToRgb(hue);
    gl.viewport(0, 0, ctx.canvas.width, ctx.canvas.height);
    gl.clearColor(r, g, b, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  };
  ctx.onProps((p) => { hue = Number(p.hue ?? hue); draw(); });
  // A hidden renderer gets no frames, so redraw on resize too.
  ctx.onResize(draw);
  draw();
  ctx.ready();
});
```
<!-- /gen:example-hello-canvas -->

## hand-written-clock

Path B. No build, no imports, no JSX. The file is the shipped `widget.mjs`.

<!-- gen:example-hand-written-clock -->
File `manifest.json`:

```json
{
  "schema": "nexus.app/1",
  "id": "com.example.hand-written-clock",
  "name": "Hand-written Clock",
  "version": "0.1.0",
  "description": "A clock written as a single ES module, with no build step.",
  "author": { "name": "Example Author" },
  "icon": "assets/icon.svg",
  "min_nexus_version": "3.0.0-beta.8",
  "runtime": "sdk",
  "page": false,
  "sizes": ["2x2", "4x2"],
  "default_size": "2x2",
  "capabilities": {
    "config": false,
    "code": "worker"
  }
}
```

File `widget.mjs`:

```js
// No build step: this file is the shipped bundle. It has no import statements,
// because a worker has no import map. Everything comes from the host runtime.
const { React, UI, SDK } = globalThis.__nexusRuntime;
const { createElement: h } = React;
const { Stack, Text } = UI;
const { mount, useTick } = SDK;

function App() {
  const now = useTick(1000);
  const d = new Date(now);
  const two = (n) => String(n).padStart(2, '0');
  return h(
    Stack,
    { direction: 'column', align: 'center', justify: 'center', gap: 4, grow: true },
    h(Text, { value: `${two(d.getHours())}:${two(d.getMinutes())}`, size: '2.6em', weight: 'black', tabular: true }),
    h(Text, { value: d.toLocaleDateString(), tone: 'text-dim', size: 12 }),
  );
}

// The only registration. Forgetting this line gives a blank tile and no error.
mount(App);
```
<!-- /gen:example-hand-written-clock -->
