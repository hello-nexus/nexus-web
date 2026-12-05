# Gotchas

Each entry is a verified trap with its exact symptom. Entries marked "probe" were reproduced in a sandbox against the host runtime.

## 1. No `import` statements in a hand-written module (probe)

Symptom: the module fails to load, the tile is blank, and the console shows a module-resolution error for the first bare import.

Cause: workers have no import map. The only way to reach React, the SDK and the components is `globalThis.__nexusRuntime`.

Rule: in a Path B `widget.mjs`, write no `import` at all. Read `React`, `UI` and `SDK` from `globalThis.__nexusRuntime`.

Wrong:

```js
import { mount } from '@hello-nexus/sdk';
```

Right:

```js
const { mount } = globalThis.__nexusRuntime.SDK;
```

A Path A app is unaffected: `nexus-app build` rewrites those imports into shims over the same global.

## 2. Forgetting `mount(App)` gives a blank tile and no error (probe)

Symptom: the app loads, nothing renders, nothing is logged.

Rule: call `mount(App)` (or `mount({ cell, page })`) exactly once at the top level. It is the only registration. Nothing else makes the module render.

## 3. A misspelled component throws `Minified React error #130` (probe)

Symptom: the console shows `Minified React error #130`, and the tile is blank or shows the error fallback.

Cause: error 130 means React was asked to render an element whose type is `undefined`. `<Stak>` imports as `undefined` in Path B (`UI.Stak`), and Path A fails at build time for an unknown export.

Rule: copy component names from [Components](components.md). In Path B, destructure them from `UI` and check that none is `undefined`.

## 4. `useSettings()` is read-only (probe)

Symptom: there is no setter, and assigning to the returned object changes nothing.

Rule: settings change only from the Nexus settings pane. Keep state the app changes itself in `useLocalState` (per instance) or `useAppData` (shared).

## 5. `useSensor` returns an object, not a number (probe)

Symptom: `NaN` in a ring, or `[object Object]` in a text.

Rule: use `reading?.value` and `reading?.formatted`. See [Sensors](sensors.md).

## 6. Sensors need `sensors.read` globs (probe)

Symptom: `useSensor` stays `undefined` forever, with no error.

Rule: list a glob that matches the sensor id in `capabilities["sensors.read"]`, for example `["cpu.*"]`. Ids look like `cpu.intelcpu.0.temperature.0`, not `cpu.package.temperature`; use a glob such as `cpu.*.temperature.*`. The families are `cpu`, `gpu`, `memory`, `motherboard`, `storage`, `network` and `process`; fans live under `motherboard` and `gpu`.

## 7. Apps must not call Nexus cloud services

Rule: an app must not call `hellonexus.com`, any subdomain of it, or any Nexus API or relay host, through `useFetch`, `request`, `system.openUrl` or a Canvas renderer fetch. Those hosts are for first-party apps only. Today nothing technically blocks a host listed in `net.fetch`; enforcement for side-loaded apps is coming in Nexus, and an app that depends on it will break. An app that needs an online service uses a third-party API and the user's own token, entered in a `settings` entry of type `string`.

## 8. The folder name must equal the manifest id

Symptom: the app never appears, with no message. The same happens for a wrong `schema` or `runtime`, or a missing `widget.mjs`. See [Debugging](debugging.md).

## 9. `surfaces` does not turn the page on

Symptom: the tile does not open a page although `mount({ cell, page })` is used.

Rule: set `"page": true`. `surfaces` lists panels (`desktop`, `phone`, `y70`, `q60`, `monitor`, `lcd-round`, `lcd-square`, `lcd-wide`). Values like `["cell", "page"]` and `["dashboard"]` restrict nothing.

## 10. A failed dispatch call returns `null`

Symptom: `res.ok` throws on a `null` result.

Rule: any non-2xx answer reaches the app as `null`, so write `res?.ok`. See [Dispatch actions](dispatch-actions.md).

## 11. `displays.setBrightness` takes `value`, not `brightness`

Symptom: the call returns `{ ok: true, result }` with `result.status` `"failed"` and the reason in `result.error`, and nothing changes.

Rule: pass `{ id, value }` with `value` an integer from 0 to 100 (`Math.round` it), and check `result.status` and `result.error`. `lighting.setBrightness` takes `{ value }` as a JSON number only (a string is refused) and answers `{ ok: false, message }` on a bad value. See [Dispatch actions](dispatch-actions.md).

## 12. No raw DOM, `fetch`, storage or timers beyond the hooks

Symptom: the call fails, because the sandbox strips these globals from the worker.

Rule: use `useFetch` or `request` for HTTPS, `useLocalState` or `useAppData` for persistence, `useTick` for repeating work. A worker `setInterval` runs, but the worker is terminated shortly after the tile unmounts, with no teardown callback, so do not rely on it for background work.

## 13. Hooks outside `mount()` fail

Rule: call hooks only inside components that `mount()` renders. React reports an invalid hook call otherwise.

## 14. `lighting.setColor` takes a `#RRGGBB` string

Rule: pass `hex` as `#RRGGBB`. The lights show exactly that color. Anything else returns `ok: false` with `message: "hex must be #RRGGBB"` rather than throwing.

## 15. Only the host's React exports exist

Rule: import only the names listed on [Authoring paths](authoring-paths.md). `react-dom` is not available.
