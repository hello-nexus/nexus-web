# Hooks and functions

Import from `@hello-nexus/sdk` (Path A) or read from `globalThis.__nexusRuntime.SDK` (Path B).

Rules:

1. Hooks run only inside a component that `mount()` renders.
2. `mount(App)` renders `App` for every surface. `mount({ cell: Cell, page: Page })` renders `Page` on the page surface and `Cell` on the tile. Without `page`, a page open falls back to the cell component. The tile opens a page only when the manifest sets `"page": true`.
3. `useSettings()` is read-only. It returns the stored setting values, live. There is no setter.
4. `useLocalState(defaults)` is per instance of the tile. Its setter merges shallowly. Use `useAppData` for state shared by every instance and every surface.
5. `useTick(ms)` has a minimum interval of 16 ms. Pass `null` to stop it.
6. `useFetch` refreshes at most every 30 seconds. `useHostAction` polls at most every 2 seconds and defaults to 5 seconds. For `media.nowPlaying`, `displays.list`, `lighting.state`, `cooling.state`, `audio.volume`, `audio.mixer`, `profiles.list`, `focus.state`, `fps.current` and `homeAssistant.entities`, `useTopic` pushes instead of polling.
7. `useSensor` returns the reading object, not a number. See [Sensors](sensors.md).
8. `useHostAction(action)` returns `{ data, loading }` where `data` is the action's `result`, not the `{ ok, result }` envelope. `useDispatch()` returns the envelope, or `null` when the call failed (any non-2xx status). Use `res?.ok`.
9. `useTopic(name)` returns `{ data, error, loading }`. `name` is the dispatch read action it mirrors, one of `media.nowPlaying`, `displays.list`, `lighting.state`, `cooling.state`, `audio.volume`, `audio.mixer`, `profiles.list`, `focus.state`, `fps.current` or `homeAssistant.entities`, and it needs that action in `capabilities.dispatch`. `data` is that action's `result`. Updates arrive when Nexus announces a change, at most twice a second, and an identical result is not delivered again. `media.nowPlaying` pushes on player events. `displays.list` pushes on display topology and power changes, not on brightness writes, and is otherwise refreshed at most every 30 seconds. `lighting.state`, `cooling.state` and `audio.volume` push when Nexus announces a lighting, cooling or volume change. `audio.mixer` pushes when an app starts or stops playing or its level or mute changes; it carries no meter, so a mounted tile costs nothing while nothing changes. `profiles.list` pushes when preferences change, which includes a profile switch. `focus.state` pushes when a focus mode turns on or off or the list changes. `homeAssistant.entities` pushes when Home Assistant reports a change. `fps.current` pushes about once a second while a game is measured, and it is the one topic that makes Nexus measure: the Windows frame trace runs while at least one tile, page or overlay is subscribed and stops with the last, so unmount tiles that no longer need it. An unknown or ungranted name sets `error`, it never leaves `data` silently empty. `/api/*` has no topic.
10. Guard `useTopic` for older hosts: `if (typeof useTopic === 'function')`, and fall back to `useHostAction`. Guard `track` for older hosts: `if (typeof track === 'function') track('level_done')`.

<!-- gen:hooks -->
| Signature | Needs capability | Description |
| --- | --- | --- |
| `mount(app: ComponentType \| WidgetSurfaces): Promise<void>` |  | Entry point every SDK widget calls with its root component(s). Waits for the host to hand over the UI MessagePort, then exposes `render`/`update` over threads so the host can drive the worker's React tree and reconcile it into real `@hello-nexus/sdk/ui` components. |
| `useSettings<T = Record<string, unknown>>(): T` |  | Widget settings (host-pushed, live). |
| `useSize(): { width: number; height: number }` |  | Current rendered pixel size of the widget tile (host-pushed on resize). |
| `useSurface(): 'cell' \| 'page'` |  | Which surface this render drives: 'cell' (panel tile) or 'page' (expanded full view). Static for the render. Lets a single component branch its layout; mount({ cell, page }) is the alternative when the two trees diverge a lot. |
| `usePreview(): boolean` |  | Catalog preview render: host I/O is stubbed; render co-located sample data. |
| `useDevTools(): boolean` |  | True when the host is an internal DEV_TOOLS build. Static for the render. Use it to relax a ship-time availability gate on an internal machine; never to unlock something a shipped build must refuse. |
| `useImmersive(): { active: boolean; exit: () => void; enter: (() => void) \| undefined }` |  | Whether this render is the panel's fullscreen immersive view (its own worker, so `active` is static for the render), and the host's animated way out of it. `exit` is a no-op anywhere else. `enter` opens this widget's own immersive view from its tile; it is `undefined` when the host cannot open one for this render (not on a panel, already immersive, the app manifest lacks `immersive: true`, or a preview) - feature-detect with `enter !== undefined` before offering an "expand" affordance. |
| `useDisplay(): WidgetDisplay` |  | This tile's shape and the operator's input method at this panel surface. Live: a promoted monitor's touch digitizer can be detected after this worker spawns, so the host may push a later change. A widget uses this to skip drag/hover affordances on a touch-only or no-input (display-only) surface, or to lay out inside a round mask. Preview always reports rect/pointer. |
| `useOpaque(opaque: boolean): void` |  | Tells the host this tile paints every pixel of its box with no transparency, so a single-widget panel it fills stops drawing the background hidden under it. Pass true only once the whole tile is covered; false, or unmounting, hands the background back. |
| `useLocale(): string` |  | Nexus's UI language as a BCP 47 tag ('en', 'de', 'pt-BR', 'zh-CN', ...), updated when the user switches it. |
| `useLocalState<T extends object>(defaults: T): [T, (next: Partial<T>) => void]` |  | Per-instance local state bag. Persisted by the host across reloads; the setter merges, doing a shallow `localUpdate`-style merge. |
| `useTick(intervalMs: number \| null): number` |  | Re-render on an interval (the SDK's ticking primitive). Pass null to stop. Returns the current epoch ms at render time. |
| `useSensor(id: string): unknown` | `sensors.read` | Subscribes to sensor readings matching `id` (a glob; needs a matching `sensors.read` grant). Returns the latest reading object `{ id, name, type, units, value, formatted, parentId, parentName, timestamp }`, not a number, and `undefined` until the first reading arrives or when nothing matches. Typed `unknown`: narrow it before use. |
| `useSensors(pattern: string): SensorReading[]` | `sensors.read` | Subscribes to every sensor matching the glob `pattern` (needs a matching `sensors.read` grant) and returns all current matches as a list sorted by `id`: `{ id, name, type, units, value, formatted, parentId, parentName, timestamp }`. A sensor that stops reporting drops out of the list. Empty until the first frame arrives or when nothing matches. |
| `useFetch<T = unknown>(url: string \| null, opts?: { refreshMs?: number }): { data: T \| undefined; error: unknown; loading: boolean }` | `net.fetch` | Brokered HTTPS fetch through the host proxy (needs the net.fetch grant). |
| `useDispatch(): (action: string, args?: Record<string, unknown>) => Promise<unknown>` | `dispatch` | Emit a gated host action (see the dispatch action list). Resolves to `{ ok: true, result }`, where `result` has the action's documented shape, and to `{ ok: false, error }` or `null` on failure: check `res?.ok` before reading `res.result`. `useHostAction` and `useTopic` hand over `result` itself. Fire-and-forget is fine too. |
| `useHostAction<T = unknown>(action: string, opts?: { args?: Record<string, unknown>; refreshMs?: number }): { data: T \| undefined; loading: boolean }` | `dispatch` | Host-action data source: poll a dispatch action on a refresh schedule and surface its `result`. Mirrors a `host` action poll - the way first-party widgets read host-internal state (e.g. screentime.today, the displays list) that isn't a sensor or a public HTTPS endpoint. The action must be in the manifest's capabilities.dispatch allowlist. |
| `useTopic<T = unknown>(name: string): { data: T \| undefined; error: string \| undefined; loading: boolean }` | `dispatch` | Push data source for the non-sensor state a dispatch read action returns. `name` is the read action it mirrors (`media.nowPlaying`, `displays.list`, `lighting.state`, `cooling.state`, `audio.volume`, `audio.mixer`, `profiles.list`, `focus.state`, `fps.current`, `homeAssistant.entities`) and needs that same action in `capabilities.dispatch`; `data` has the action's `result` shape, delivered when Nexus announces a change. An unknown or ungranted topic leaves `error` set. |
| `useLatest<T>(value: T): { current: T }` |  | A stable ref to the latest value (helper for event handlers). |
| `useAppData<T>(key: string, initial: T): { value: T; ready: boolean; revision: number; update: (fn: (current: T) => T) => Promise<boolean>; put: (baseRevision: number, data: T) => Promise<AppDataCasResult<T>>; }` | `appData` | Generic per-app JSON document of the ACTIVE profile, shared by every running instance of this app (see the nexus.app/1 `appData` capability); switching profile remounts the app against that profile's document. `value` is `initial` until the first read arrives (`ready` false); a push from another instance replaces `value`/`revision` live. A failed initial read retries with backoff on its own, except a permanent error (400/403/404), which leaves the widget at `ready: false` rather than spin forever on a request that can't succeed. |
| `useAudio(): AppAudio` | `audio` | Generic PCM sampler for a Tier 2 app: synthesize instrument/sfx samples as Float32Array PCM in the worker, load them once, then schedule playback through the host's WebAudio document (workers have no AudioContext). See the nexus.app/1 `audio` capability for when `available` is false - the widget never has to special-case that itself, since every method is a no-op in that case. The returned object is stable for the life of the mount. |
| `request(url: string, init?: RequestInit): Promise<Response>` | `net.fetch` | Imperative brokered HTTPS request - for multi-step flows (e.g. geolocate then fetch forecast). Routes through the host's SSRF-guarded proxy; needs the grant. |
| `track(event: string, properties?: Record<string, string \| number \| boolean>): void` | `telemetry` | Records an anonymous app usage event. Fire-and-forget: it never throws and never blocks. Needs `capabilities.telemetry: true` in the manifest; a no-op on a preview render and on a host build that does not record app telemetry. A host predating track() has no such export, so the import is `undefined` there and calling it throws: guard with `typeof track === 'function'`. The event and property rules are in sdk/docs/CAPABILITIES.md. |
| `clamp(value: number, lo: number, hi: number): number` |  | Limits `value` to the range `lo` to `hi`. |
| `pct(value: number, lo: number, hi: number): number` |  | Where `value` sits between `lo` and `hi`, as a fraction from 0 to 1 (0 when `lo` equals `hi`). |
| `formatDuration(ms: number, mode: 'auto' \| 'hms' \| 'ms' \| 'hmsAuto' \| 'hundredths' \| 'msHundredths' = 'auto'): string` |  | ms -> "H:MM:SS" / "MM:SS" / ".HH" depending on mode. |
<!-- /gen:hooks -->

## Examples

Read a setting and a sensor:

```tsx
const { sensor } = useSettings<{ sensor: string }>();
const reading = useSensor(sensor) as { id: string; value: number; formatted: string; units: string } | undefined;
```

Per-instance state and a ticking clock:

```tsx
const [s, set] = useLocalState({ running: false, startedAt: 0 });
const now = useTick(s.running ? 100 : null);
```

A write action and its result envelope:

```tsx
const dispatch = useDispatch();
const res = (await dispatch('lighting.setMode', { mode: 'none' })) as { ok: boolean; result?: unknown } | null;
if (!res?.ok) console.error('lighting.setMode failed');
```

Shared save data with a compare-and-swap update:

```tsx
const save = useAppData('save', { coins: 0 });
const earn = () => save.update((cur) => ({ coins: cur.coins + 1 }));
```

Catalog preview rendering (host I/O is stubbed there):

```tsx
if (usePreview()) return <Text value="42 C" />;
```
