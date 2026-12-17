# Nexus app developer guide (full text)

> **Work in progress.** This guide matches SDK `@hello-nexus/sdk` 0.8.0 (preview, SDK protocol 2). Sections marked "coming in Nexus" describe planned behavior that has not shipped yet.

This is the whole guide in one page, generated from sdk/docs/guide by sdk/scripts/gen-reference.mjs. Pages are separated by horizontal rules. The machine-readable catalog of every component, prop, icon, hook, dispatch action, topic and manifest field is sdk/docs/catalog.json (`@hello-nexus/sdk/catalog.json` in the npm package); read it instead of guessing names.

---

# Nexus app developer guide

<!-- gen:banner -->
> **Work in progress.** This guide matches SDK `@hello-nexus/sdk` 0.8.0 (preview, SDK protocol 2). Sections marked "coming in Nexus" describe planned behavior that has not shipped yet.
<!-- /gen:banner -->

This guide is written for AI coding agents first and for people second. Every rule is stated as a rule, every example is complete and was built and validated by the test suite, and every error message is quoted exactly. The same text is available as one page in `llms-full.md`. A machine-readable catalog of every component, prop, icon, hook, dispatch action and manifest field is [`catalog.json`](../catalog.json), generated from the SDK source.

## What an app is

A Nexus app is a small sandboxed program that draws a tile (and optionally a full page) inside a Nexus panel: the desktop dashboard, a phone, a Y70, a Q60, a monitor, or a cooler LCD. It is a folder:

```
com.example.myapp/
  manifest.json     required: identity, sizes, surfaces, capabilities, settings
  widget.mjs        required: the code, one ES module
  assets/icon.svg   optional: icon and images the app ships
  renderer.mjs      optional: GPU renderer module for the Canvas component
```

The app code is real React 18 running in a Web Worker. It never touches the DOM. It describes a tree of components from a fixed set (`@hello-nexus/sdk/ui`), and Nexus renders that tree as native, themed components. Anything outside the sandbox (sensors, network, hardware control, persistence) is a capability the manifest declares and the user approves.

## Rules that apply to every app

1. An app folder holds `manifest.json` and `widget.mjs`. The folder name must equal `manifest.id`, the manifest must set `"runtime": "sdk"`, and `"schema"` must be `"nexus.app/1"`. Otherwise Nexus skips the app silently.
2. Render only components exported by `@hello-nexus/sdk/ui`. There is no `style`, no `className` and no raw DOM. An element Nexus does not know renders nothing.
3. Call `mount(App)` exactly once at the top level of `widget.mjs`. It is the only registration.
4. The worker has no DOM, no `fetch`, no `WebSocket` and no storage. Use the hooks: `useFetch` or `request` for HTTPS, `useLocalState` or `useAppData` for state, `useSensor` for hardware readings, `useDispatch` for host actions.
5. Every outside reach needs a matching entry in `manifest.capabilities`. A call without the grant is refused.
6. Apps must not call Nexus cloud services (`hellonexus.com` and its subdomains). Enforcement for side-loaded apps is coming in Nexus. An app that needs an online service uses a third-party API with the user's own token.
7. `useSettings()` is read-only. Only the user changes settings, from the Nexus settings pane. Keep your own mutable state in `useLocalState`.
8. Write for every size you list in `sizes`. The same component renders at each of them.

## Pages

| Page | What it covers |
| --- | --- |
| [Authoring paths](authoring-paths.md) | The npm package with `nexus-app build`, and the no-build hand-written module |
| [Quick start](quick-start.md) | A working app in five minutes |
| [Manifest](manifest.md) | Every manifest field, surfaces and sizes |
| [Capabilities](capabilities.md) | Permissions an app can ask for, and what is refused |
| [Components](components.md) | Every UI component with its props |
| [Hooks](hooks.md) | Every hook and function with its signature |
| [Dispatch actions](dispatch-actions.md) | Every host action an app can call |
| [Sensors](sensors.md) | Reading hardware sensors |
| [Canvas renderers](canvas-renderers.md) | GPU drawing with your own renderer module |
| [Developer mode](developer-mode.md) | Side-loading your own apps (coming in Nexus) |
| [Debugging](debugging.md) | Iterating and finding errors |
| [Gotchas](gotchas.md) | Verified traps, each with its exact symptom |
| [Examples](examples.md) | Complete apps |
| [Recipes](recipes.md) | Small complete apps to copy and adapt |
| [Authoring for AI agents](ai-authoring.md) | The fastest correct path, the top mistakes, how to read the catalog and the validator output |
| [Publishing](publishing.md) | The Marketplace (not open yet) |

---

# Authoring paths

There are two ways to produce `widget.mjs`. They produce the same kind of app and use the same manifest. Pick one.

| | Path A: package and build | Path B: hand-written module |
| --- | --- | --- |
| You write | TypeScript and JSX in `index.tsx` | One ES module, `widget.mjs`, by hand |
| Tooling | `npm install @hello-nexus/sdk`, `nexus-app build` | None. A text editor |
| JSX | Yes | No. Use `React.createElement` |
| Imports | `react`, `@hello-nexus/sdk`, `@hello-nexus/sdk/ui` | None. Read `globalThis.__nexusRuntime` |
| Type checking | Yes, with the package types | No |
| Other npm packages | Bundled into `widget.mjs` by esbuild | Not possible |
| Best for | Real apps, anything over about 100 lines | Tiny apps, generated apps, AI-authored one-file widgets |

## Path A: the npm package and `nexus-app build`

Rules:

1. Install `@hello-nexus/sdk` and `react@^18`. The package is a public 0.x preview on npmjs.com, starting at 0.8.0. Until it is published, run the CLI from a nexus-web checkout (`node sdk/cli/nexus-app.mjs`).
2. Import hooks from `@hello-nexus/sdk` and components from `@hello-nexus/sdk/ui`. Import the Canvas renderer entry from `@hello-nexus/sdk/renderer`.
3. Only `react`, `react/jsx-runtime`, `@hello-nexus/sdk` and `@hello-nexus/sdk/ui` are external. `nexus-app build` replaces them with thin shims over the host runtime, so `widget.mjs` holds only your code (a starter app is about 1.6 KB). Any other package you import is bundled into `widget.mjs`.
4. The `react` shim re-exports only the names below. Importing any other name from `react` fails the build.

<!-- gen:react-exports -->
`react`: `useState`, `useEffect`, `useContext`, `useReducer`, `useCallback`, `useMemo`, `useRef`, `useImperativeHandle`, `useLayoutEffect`, `useDebugValue`, `useDeferredValue`, `useTransition`, `useId`, `useSyncExternalStore`, `useInsertionEffect`, `createElement`, `cloneElement`, `createContext`, `forwardRef`, `Fragment`, `memo`, `lazy`, `Suspense`, `StrictMode`, `Children`, `isValidElement`, `createRef`, `Component`, `PureComponent`, `startTransition`, `version`.

`react/jsx-runtime`: `jsx`, `jsxs`, `jsxDEV`, `Fragment`.
<!-- /gen:react-exports -->

5. `react-dom` is not available. Do not import it.

Commands (also see [Quick start](quick-start.md)):

```sh
nexus-app new my-app          # scaffold index.tsx, manifest.json, assets, config
nexus-app build my-app        # index.tsx -> widget.mjs  (--dev unminified, --sourcemap)
nexus-app dev my-app          # rebuild widget.mjs on every save, unminified
nexus-app validate my-app     # check manifest.json and the source against nexus.app/1 and the SDK catalog (--json for agents)
```

`build` also bundles `renderer.ts` into `renderer.mjs` when the file exists. `build`, `dev` and `validate` default to the current directory.

## Path B: the no-build hand-written module

Rules:

1. `widget.mjs` is the whole app. It is loaded as an ES module in the worker, after the host runtime has populated `globalThis.__nexusRuntime`.
2. Write no `import` statements. A worker has no import map, so every `import` of a bare name fails. Take everything from `globalThis.__nexusRuntime`, which holds `{ React, JsxRuntime, UI, SDK }`.
3. `React` is the React 18 namespace (`React.createElement`, `React.useState`, and so on). `UI` holds every component from [Components](components.md). `SDK` holds `mount` and every hook from [Hooks](hooks.md).
4. There is no JSX. Build elements with `React.createElement(Component, props, ...children)`.
5. Call `mount(App)` once. It is the only registration.
6. Do not use `export`. Nothing reads exports from the module.

Skeleton:

```js
const { React, UI, SDK } = globalThis.__nexusRuntime;
const { createElement: h } = React;
const { Stack, Text } = UI;
const { mount } = SDK;

function App() {
  return h(Stack, { direction: 'column', align: 'center', justify: 'center', grow: true },
    h(Text, { value: 'Hello' }));
}

mount(App);
```

A complete hand-written app is in [Examples](examples.md) (`hand-written-clock`).

## Choosing between the two

Choose Path B when the whole app fits comfortably in one file and you do not need a type checker. Choose Path A in every other case. An app can be moved from B to A by turning `h(...)` calls into JSX and the `__nexusRuntime` destructuring into imports; the manifest does not change.

---

# Quick start

Goal: a running app in five steps. This page uses Path A (see [Authoring paths](authoring-paths.md)). For a no-build start, copy `hand-written-clock` from [Examples](examples.md) and skip to step 5.

## 1. Scaffold

From a checkout of the open-source `nexus-web` repository, with nothing else installed:

```sh
node sdk/cli/nexus-app.mjs new my-app
```

With the package from npm (the public `@hello-nexus/sdk` package, a 0.x preview that starts at 0.8.0; until it is published, use the checkout form above):

```sh
npx -p @hello-nexus/sdk nexus-app new my-app
```

The scaffold creates `index.tsx`, `manifest.json`, `package.json`, `tsconfig.json`, `.gitignore`, `README.md` and `assets/icon.svg`. The manifest id is `com.example.<folder name>`. Change `com.example` to your own reverse-DNS prefix before you share the app.

Error: `error: <dir> exists and is not empty`. `new` refuses to write into a folder that has files.

## 2. Install

```sh
cd my-app
npm install
```

The scaffold's `package.json` depends on `@hello-nexus/sdk` and `react@^18`. No registry configuration is needed.

## 3. Edit

Open `index.tsx`. A minimal app:

```tsx
import { mount } from '@hello-nexus/sdk';
import { Stack, Text } from '@hello-nexus/sdk/ui';

function App() {
  return (
    <Stack direction="column" align="center" justify="center" grow>
      <Text value="Hello" size="1.6em" weight="bold" />
    </Stack>
  );
}

mount(App);
```

## 4. Build and validate

```sh
npx nexus-app build .
npx nexus-app validate .
```

`build` prints `built <dir>/widget.mjs (<size> KB)`. `validate` prints `ok: <dir> validates`, plus `warn:` lines for anything suspicious, or `error:` lines (each with a `fix:` line) and exit code 1. Add `--json` for machine-readable output. See [Manifest](manifest.md) and [Authoring for AI agents](ai-authoring.md) for the checks.

To rebuild on every save while you work:

```sh
npx nexus-app dev .
```

## 5. Run it in Nexus

Today, a side-loaded app is a folder inside the Nexus apps folder, and the folder name must equal the manifest id:

| OS | Apps folder |
| --- | --- |
| Windows | `%ProgramData%\Nexus\apps` (needs administrator rights to write) |
| macOS | `~/Library/Application Support/Nexus/apps` |
| Linux | `$XDG_DATA_HOME/Nexus/apps`, or `~/.local/share/Nexus/apps` when unset |

Create a folder there named exactly the manifest id (for example `com.example.my-app`) and copy into it only `manifest.json`, `widget.mjs`, `renderer.mjs` if the app has a renderer, and `assets/`. Do not copy `node_modules`, `index.tsx` or the other project files. Then restart Nexus. The app then appears in the widget picker of a panel.

Coming in Nexus (next release): side-loaded apps move to an `apps-local` folder that is only read while Developer mode is on, with hot reload and `nexus-app install`. See [Developer mode](developer-mode.md).

If the app does not appear, see [Debugging](debugging.md): Nexus skips an app folder silently when the folder name, schema, runtime or `widget.mjs` is wrong.

---

# Manifest reference

`manifest.json` sits next to `widget.mjs`. It is validated against the `nexus.app/1` schema by `nexus-app validate` and read by the Nexus service at startup.

Rules:

1. `schema` is `"nexus.app/1"`, `runtime` is `"sdk"`, and `id` equals the folder name. Nexus skips the app silently when any of the three is wrong, `nexus-app validate` reports a wrong schema or runtime as an error. It does not check the folder name.
2. `id` is a reverse-DNS string, validated by the same rules as the service: lowercase letters, digits, dots and hyphens, starting with a letter, ending with a letter or digit, at least one dot, no two dots in a row, no hyphen directly after a dot, at most 128 characters.
3. `version` is semver (`0.1.0`).
4. The page surface is switched on by `"page": true`. The `surfaces` field does not control it. `surfaces` lists the panels the app may be placed on.
5. `default_size` must be one of `sizes`. Each `grid_sizes` entry must be one of `sizes`.
6. An app with no valid size in `sizes` gets `2x2`.

## Fields

<!-- gen:manifest-fields -->
| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `schema` | `"nexus.app/1"` | yes | Manifest schema id. The host also still accepts the legacy `nexus.widget/2`; any other value is skipped by the host and fails validation. |
| `id` | `string` | yes | Reverse-DNS app id, for example `com.example.myapp`. Lowercase letters, digits, dots and hyphens; starts with a letter, ends with a letter or digit, has at least one dot, no two dots in a row, no hyphen directly after a dot, at most 128 characters. Must equal the app folder name. |
| `name` | `string` | yes | Display name. |
| `version` | `string` | yes | Semver, for example `0.1.0`. |
| `description` | `string` | no | One sentence shown in listings. |
| `author` | `{ name?, url?, email? }` | no | Author block. |
| `icon` | `string` | no | Bundle-relative path of the app icon, for example `assets/icon.svg`. |
| `min_nexus_version` | `string` | no | Lowest Nexus version that runs the app. |
| `runtime` | `"sdk"` | yes | Render runtime. Must be "sdk": the host silently skips an app without it. |
| `page` | `boolean` | no | True when the bundle has an expanded page surface (`mount({ cell, page })`). The tile then opens a full page. Default false. This is the only switch for the page surface; `surfaces` does not control it. |
| `surfaces` | `string[]` | no | Panel surfaces the app may be placed on. See the surface list below. Empty or absent: any panel. The legacy value `dashboard` restricts nothing. |
| `sizes` | `string[]` | no | Tile sizes the app supports. See the size list below. A list with no valid size falls back to `2x2`. |
| `default_size` | `string` | no | Size used when the tile is first placed. Must be one of `sizes`. |
| `grid_sizes` | `string[]` | no | Sizes offered on panels that hold several widgets, when fewer than `sizes`. Each entry must be one of `sizes`. |
| `freeform` | `boolean` | no | Lets the user drag a tile corner to any span of at least 4 by 4 cells. The app must lay out correctly at every ratio. Default false. |
| `immersive` | `boolean` | no | Opts the tile into the panel fullscreen immersive view. The app lays out from `useSize()`. Default false. |
| `immersive_double_swipe` | `boolean` | no | The immersive view needs a second swipe to close. Ignored unless `immersive` is true. |
| `single_instance` | `boolean` | no | Only one instance may sit on a panel. Default false. |
| `category` | `"device"` | no | `device` lists the app under Devices in the sidebar and renders its page in device-page chrome. |
| `preinstalled` | `boolean` | no | OEM bake-in. Honored for bundled apps only; ignored for side-loaded and Marketplace apps. |
| `listed` | `boolean` | no | Validated as a boolean when present. |
| `capabilities` | `object` | no | Permissions the app asks for. See the capability table. |
| `settings` | `Setting[]` | no | Per-instance settings schema. Each entry needs `key` and `type`; `label`, `default`, `min`, `max`, `step`, `filter`, `options` are optional, and `optionLabels` and `optionIcons` apply to `icon-select` only. |
| `renderers` | `string[]` | no | Bundle-relative renderer modules for `Canvas`, built from `renderer.ts` by `nexus-app build`. Each entry must exist and stay inside the app folder. |
| `viewport` | `{ min?, preferred?, max?, aspect? }` | no | Carried into the listing. Not validated. |
| `driver` | `object` | no | First-party device-driver block. Honored for bundled apps only; third-party apps do not use it. |
| `oem` | `{ manufacturer?: string[] }` | no | OEM gate for `preinstalled`. Bundled apps only. |
<!-- /gen:manifest-fields -->

## Surfaces, sizes and setting types

<!-- gen:surfaces-sizes -->
Surfaces (`surfaces`): `y70`, `q60`, `phone`, `desktop`, `monitor`, `kraken`, `lcd-round`, `lcd-square`, `lcd-wide`. `kraken` is the retired name of `lcd-round`. The legacy value `dashboard` is accepted and restricts nothing. An unknown surface is a validation warning.

Sizes (`sizes`, `default_size`, `grid_sizes`), written `<columns>x<rows>` in grid cells: `1x1`, `2x2`, `2x4`, `4x2`, `4x4`, `2x2round`. An unknown size is a validation error.

Setting types (`settings[].type`): `sensor`, `rgb-profile`, `color`, `number`, `boolean`, `string`, `select`, `text`, `icon-select`.
<!-- /gen:surfaces-sizes -->

## Settings

Each `settings` entry becomes a control in the per-instance settings pane. Read the values with `useSettings<T>()`. `type` selects the control:

| `type` | Value | Notes |
| --- | --- | --- |
| `number` | number | uses `min`, `max`, `step` |
| `boolean` | boolean | a toggle |
| `string`, `text` | string | single-line and multi-line text |
| `color` | hex string | color picker |
| `select` | string | one of `options`, shown as given |
| `icon-select` | string | one of `options`, shown as icons from `optionIcons` with display labels from `optionLabels` (the only type that uses either) |
| `sensor` | string | a picker over the sensors the app's `sensors.read` globs allow, narrowed by `filter` (a glob such as `cpu.*.temperature.*`); the value is the sensor id string, and a glob `default` stays selectable |
| `rgb-profile` | string | today a plain text box, with `filter` as its placeholder |

Always set `default`. `useSettings()` returns the stored values, and a value the user has not touched is the default.

## What `nexus-app validate` checks

It checks the manifest (below) and the source against the SDK catalog: unknown components, props, enum values and icons, values outside a documented limit, hooks and actions used without their capability, `min_nexus_version` for newer components, and the traps in [Gotchas](gotchas.md). The source checks and the `--json` output are in [Authoring for AI agents](ai-authoring.md). Each message is followed by `[code]` and, where there is one, a `fix:` line.

Errors exit with code 1 (exit code 2 means the folder could not be read):

| Message | Meaning |
| --- | --- |
| `missing index.tsx (or widget.mjs for a hand-written app)` | neither `index.tsx` (Path A) nor `widget.mjs` (Path B) exists |
| `missing manifest.json` | no manifest |
| `manifest.json is not valid JSON: <detail>` | the file does not parse |
| `manifest.id must be a reverse-DNS string (e.g. com.you.myapp): lowercase letters, digits, dots and hyphens, starting with a letter` | bad id |
| `manifest.schema must be "nexus.app/1"; the host skips any other value` | wrong or missing schema (the legacy `nexus.widget/2` is also accepted) |
| `manifest.runtime must be "sdk"; the host skips an app without it` | runtime missing or not `sdk` |
| `manifest.name is required` | missing name |
| `manifest.version must be semver (e.g. 0.1.0)` | bad version |
| `manifest.page must be a boolean` | wrong type |
| `manifest.surfaces must be an array` / `manifest.surfaces entries must be strings` | wrong type |
| `manifest.sizes must be an array` / `manifest.sizes entries must be strings` | wrong type |
| `unknown size "<size>" (known: ...)` | a size outside the list above |
| `manifest.default_size "<size>" is not one of manifest.sizes` | default not offered |
| `manifest.grid_sizes must be an array` / `manifest.grid_sizes entry "<size>" is not one of manifest.sizes` | bad grid size |
| `manifest.freeform must be a boolean` | wrong type |
| `manifest.settings must be an array` / `settings[<i>] must be an object` / `settings[<i>].key is required` / `settings[<i>].type is required` | bad settings entry |
| `manifest.renderers must be a string array` | wrong type |
| `manifest.renderers entry "<path>" must be a path inside the app` | absolute path or `..` |
| `manifest.renderers entry "<path>" does not exist (run \`nexus-app build\`)` | renderer file missing |
| `manifest.listed must be a boolean` | wrong type |
| `manifest.capabilities must be an object` | wrong type |
| `capability "<key>" must be a string array` / `capability "<key>" must be a boolean` | wrong capability value type |
| `net.fetch entry "<host>" must be a bare host name, not a URL` | a URL where a host name goes |
| `net.fetch entry "<host>" is a Nexus cloud host; apps must not call Nexus services` | `hellonexus.com` or a subdomain |
| `settings[<i>].type "<type>" is not a setting type` | a type outside the list above |
| `settings[<i>] "<key>" is a <type> setting, so its default must be a <kind>` | a default of the wrong type, outside `min` and `max`, or not one of `options` |
| `manifest.min_nexus_version is missing, but the app uses features newer than Nexus <version>` | the app uses a newer component, prop or hook (also raised when the field is too low) |

Warnings do not fail validation:

| Message | Meaning |
| --- | --- |
| `unknown surface "<surface>" (known: ...)` | surface this CLI does not know |
| `settings[<i>].label is missing` | a setting without a label |
| `capability "code" is usually "worker"` | other code model |
| `unknown capability "<key>"` | capability this CLI does not know |

---

# Capabilities and permissions

Everything an app does outside its sandbox is a capability. The manifest asks for it in `capabilities`. The user approves it: when installing from the Marketplace today, and coming in Nexus on the first load of a side-loaded app. An update that adds a capability waits for approval again.

Rules:

1. Declare the narrowest grant that works. Arrays are allowlists: an empty or absent array grants nothing.
2. Boolean capabilities default to false, except `config`, which the service defaults to true.
3. A call without its grant is refused. Most refusals are an error response (tables below); `useSensor` simply stays `undefined`.
4. `capabilities.code` is always `"worker"` for SDK apps.
5. `net.fetch` entries are bare host names (`api.open-meteo.com`), not URLs. Only `https:` URLs are fetched. Loopback and private network addresses are always refused.
6. An app must not call Nexus cloud services (enforcement for side-loaded apps is coming in Nexus). Do not list `hellonexus.com` or a subdomain of it in `net.fetch`. See [Gotchas](gotchas.md).

## Capability keys

<!-- gen:capability-fields -->
| Key | Type | Grants |
| --- | --- | --- |
| `sensors.read` | `string[]` | Glob patterns of sensor ids the app may read with `useSensor`. Empty or absent: no sensors. |
| `net.fetch` | `string[]` | HTTPS host names the app may reach with `useFetch` and `request`, and open as links with `system.openUrl`. Loopback and private addresses are always refused. |
| `dispatch` | `string[]` | Host action names the app may call with `useDispatch` and `useHostAction`. An action not listed is refused with HTTP 403. |
| `mediaImport` | `string[]` | Service route paths the `MediaImport` component may upload files to. |
| `appData` | `boolean` | Grants `useAppData`, one persistent JSON document per key, shared by every instance of the app. |
| `audio` | `boolean` | Grants `useAudio`, a host-side WebAudio sampler for PCM the app synthesizes. |
| `telemetry` | `boolean` | Grants `track`, anonymous usage events. |
| `config` | `boolean` | Whether the app has a settings pane. The service defaults it to true when absent. |
| `rgb.read` | `boolean` | Reserved. No host action consumes it yet. |
| `rgb.write` | `boolean` | Reserved. No host action consumes it yet. |
| `code` | `"worker"` | The execution model. Always "worker" for SDK apps. |
<!-- /gen:capability-fields -->

## Which grant each hook needs

| Hook or component | Capability |
| --- | --- |
| `useSensor` | `sensors.read` |
| `useFetch`, `request` | `net.fetch` |
| `useDispatch`, `useHostAction`, `useTopic` | `dispatch` (each action name listed) |
| `MediaImport` | `mediaImport` (each upload path listed) |
| `useAppData` | `appData` |
| `useAudio` | `audio` |
| `track` | `telemetry` |
| `system.openUrl` action | `dispatch` containing `system.openUrl`, and `net.fetch` containing the link's host |

A hook used without its grant still renders. `useAppData` and `useAudio` fall back to in-memory behavior and `useAudio().available` is `false`. `useSensor` stays `undefined`. `useFetch` returns an `error`. A dispatch call returns the errors listed in [Dispatch actions](dispatch-actions.md).

## Network errors (`useFetch`, `request`)

The host proxy answers with these messages in its `error` field:

| Message | Meaning |
| --- | --- |
| `url must be absolute https://` | the URL is relative or not `https:` |
| `host '<host>' is not in the manifest's net.fetch allowlist` | add the host to `capabilities.net.fetch` |
| `host '<host>' resolves to a non-routable address; refused` | loopback or private address |
| `rate limit exceeded` | more than 300 requests a minute for this app |
| `method '<method>' is not permitted` | an HTTP method the proxy refuses |
| `too many concurrent requests; try again` | too many in flight at once |
| `response exceeded <n>-byte cap; truncated` | text and JSON are capped at 1 MiB, binary at 4 MiB (less through a relay) |
| `upstream timeout` | the remote host did not answer in time |

`request()` throws `[sdk] net.fetch unavailable` when the host runtime is missing, for example outside Nexus.

---

# Components

Import every component from `@hello-nexus/sdk/ui` (Path A) or read it from `globalThis.__nexusRuntime.UI` (Path B).

Rules:

1. Use only the components below. An element Nexus does not know renders nothing, and a misspelled component name throws a minified React error (see [Gotchas](gotchas.md)).
2. Components take semantic props (`tone`, `size`, `weight`, `variant`). There is no `style` and no `className`.
3. Numbers for `gap`, `padding`, `radius` and `size` are pixels. `Text` `size` also accepts a CSS length string such as `"2.4em"`.
4. Event props receive the value or payload directly (a number, a string, a boolean, a point list, a `{ x, y }` object), never a DOM event object.
5. Interactive components fire their handlers asynchronously. A drag is a series of round trips, so keep optimistic local state for sliders.
6. `Input` is not a controlled binding: typing is local, and `value` only sets the text programmatically (a reset or a computed result). Read what the user typed from `onValueChange`.
7. Hold the value of every other input (`Slider`, `Select`, `Toggle`, ...) in `useLocalState` and pass it back in.
8. Render text with `Text`.
9. A raw color is `"#rgb"` or `"#rrggbb"` as the `tone` of any component except `Button`. Anything else (`red`, `rgb(...)`, a stray character) is ignored and the component falls back to its default, so validate on your side if you build the string.

<!-- gen:components -->
Tone tokens (the `tone` prop): `text`, `text-dim`, `text-faded`, `accent`, `accent-deep`, `accent-glow`, `good`, `warn`, `bad`, `border`, `bg-card`, `currentColor`. Every `tone` prop except `Button`'s also accepts a raw `#rgb` or `#rrggbb` colour such as `#ff8800` (typed `UiColor`); the host ignores any other string, so a named color or `rgb()` does nothing. Text inside a `Frame` with a raw color that names no tone of its own switches to black or white, whichever reads better on it. `Button` takes the tokens only.

Shared prop types: `GlideSpeed` = `'fast' \| 'normal' \| 'slow'`; `Align` = `'start' \| 'center' \| 'end' \| 'baseline' \| 'stretch'`; `Justify` = `'start' \| 'center' \| 'end' \| 'between' \| 'around'`; `Weight` = `'light' \| 'regular' \| 'medium' \| 'semibold' \| 'bold' \| 'black'`; `Transform` = `'none' \| 'uppercase' \| 'lowercase' \| 'capitalize'`.

### Layout

#### `Stack`

Flexbox row or column. The basic layout container. Host element: `ui-stack`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `direction` | `'row' \| 'column'` | no |  |
| `gap` | `number` | no |  |
| `padding` | `number` | no |  |
| `align` | `Align` | no |  |
| `justify` | `Justify` | no |  |
| `wrap` | `boolean` | no |  |
| `grow` | `boolean` | no |  |
| `flex` | `number` | no |  |
| `basis` | `string` | no |  |
| `children` | `ReactNode` | no |  |

#### `Grid`

CSS grid container. Host element: `ui-grid`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `columns` | `number` | no |  |
| `rows` | `number` | no |  |
| `gap` | `number` | no |  |
| `padding` | `number` | no |  |
| `align` | `Align` | no |  |
| `justify` | `Justify` | no |  |
| `grow` | `boolean` | no |  |
| `children` | `ReactNode` | no |  |

#### `Frame`

A box with a tone background, border, radius and optional cover image. Host element: `ui-frame`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `padding` | `number` | no |  |
| `gap` | `number` | no |  |
| `direction` | `'row' \| 'column'` | no |  |
| `align` | `Align` | no |  |
| `justify` | `Justify` | no |  |
| `tone` | `UiColor` | no |  |
| `radius` | `number` | no |  |
| `border` | `boolean` | no |  |
| `grow` | `boolean` | no |  |
| `image` | `string` | no | https:, data:image/, blob: or app-asset URL painted cover-fit under the children, over the tone. |
| `children` | `ReactNode` | no |  |

#### `Spacer`

Empty space. With `size` a fixed gap in pixels, without it flexible space that fills the remainder. Host element: `ui-spacer`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `size` | `number` | no |  |

#### `Divider`

A horizontal rule. Host element: `ui-divider`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `tone` | `UiColor` | no |  |

#### `Scroll`

A scrollable container. Use it for any list longer than the tile. Host element: `ui-scroll`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `direction` | `'vertical' \| 'horizontal' \| 'both'` | no |  |
| `gap` | `number` | no |  |
| `padding` | `number` | no |  |
| `grow` | `boolean` | no |  |
| `children` | `ReactNode` | no |  |

#### `Layer`

A clipped, positioned stage. `Sprite` and `Manipulable` children place themselves freely and may overlap. `onPress` reports a layer-local `{ x, y }`. With `gestures`, drag, pinch and twist edit `Manipulable` children. Host element: `ui-layer`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `grow` | `boolean` | no | Fill the available space (the usual case for a stage). |
| `padding` | `number` | no |  |
| `aspect` | `string \| number` | no |  |
| `tone` | `UiColor` | no |  |
| `radius` | `number` | no |  |
| `interactive` | `boolean` | no | Make the stage tappable; onPress reports layer-local { x, y }. |
| `gestures` | `boolean` | no | Manipulation stage: a drag, pinch or twist that starts on an editable `Manipulable` child edits it, and a second finger anywhere on the layer joins the gesture. Implies `interactive` (a tap on empty stage still fires onPress, the usual "deselect"). |
| `onPress` | `(at: { x: number; y: number }) => void` | no |  |
| `children` | `ReactNode` | no |  |

#### `Animate`

Plays an enter animation on its children, and an exit animation when `show` turns false. Host element: `ui-animate`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `kind` | `'fade' \| 'slide-up' \| 'slide-down' \| 'scale'` | no | `fade` (default), `slide-up`, `slide-down` or `scale`. |
| `duration` | `'fast' \| 'normal' \| 'slow'` | no | `fast`, `normal` (default) or `slow`. |
| `delay` | `number` | no | Wait before the enter animation starts, in milliseconds (see Limits). |
| `show` | `boolean` | no | False plays the exit, then draws nothing. Default true. |
| `trigger` | `string \| number` | no | Change this value to replay the enter animation. |
| `grow` | `boolean` | no | Fill the remaining space of a `Stack`, like `Stack` `grow`. |
| `children` | `ReactNode` | no |  |

### Content

#### `Text`

One run of text. Pass `value` or children. Nest `Text` runs (and `Icon`s) inside one `Text` to mix weight, color and glyphs in a single wrapping line; each nested run is inline. `href` makes a link run. `tabular` keeps ticking digits from reflowing, `fit` scales one line to its box and `maxLines` clamps a wrapped run. Host element: `ui-text`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `string \| number` | no |  |
| `tone` | `UiColor` | no |  |
| `size` | `number \| string` | no |  |
| `weight` | `Weight` | no |  |
| `align` | `Align` | no |  |
| `transform` | `Transform` | no |  |
| `mono` | `boolean` | no |  |
| `opacity` | `number` | no |  |
| `letterSpacing` | `number` | no |  |
| `lineHeight` | `number` | no |  |
| `tabular` | `boolean` | no |  |
| `truncate` | `boolean` | no |  |
| `copyable` | `boolean` | no |  |
| `fit` | `boolean` | no | Scale one line down to fit its box instead of wrapping. Works with `value` only, not children (ignored, with a console warning in a developer build). Start or center aligned. Ignored with `maxLines` above one; `href`, `copyable` and digit cells do not apply to it. |
| `maxLines` | `number` | no | Clamp a wrapped run to this many lines with an ellipsis (see Limits). The run then becomes a block, so use it on the outer run, not a nested one. |
| `href` | `string` | no | Makes the run a link. An `https:` URL opens in the system browser like `Button` `href`; anything else is ignored. |
| `children` | `ReactNode` | no |  |

#### `Icon`

A glyph by lowercase name from the list under Icon names, or a weather glyph from a WMO code with `weatherCode`. Host element: `ui-icon`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `name` | `string` | no | A glyph name (see the Icon names list). An unknown name logs a console warning and, in a dev-tools build, draws a visible placeholder. |
| `size` | `number` | no |  |
| `tone` | `UiColor` | no |  |
| `weatherCode` | `number` | no | A WMO weather code. The host picks the glyph, so it wins over `name`. |
| `night` | `boolean` | no | With `weatherCode`, swap the sun for the moon. |

#### `Image`

An image from an `https:`, `data:` or `blob:` URL, or an app asset. Host element: `ui-image`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `src` | `string` | yes |  |
| `alt` | `string` | no |  |
| `fit` | `'cover' \| 'contain' \| 'fill' \| 'none'` | no |  |
| `radius` | `number` | no |  |
| `width` | `number` | no |  |
| `height` | `number` | no |  |
| `aspect` | `string \| number` | no |  |
| `tone` | `UiColor` | no |  |
| `pixelated` | `boolean` | no | Nearest-neighbour scaling, for pixel art authored at its native grid. |

#### `Video`

A looping, muted, inline video from an `https:`, `data:` or `blob:` URL. Host element: `ui-video`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `src` | `string` | yes |  |
| `fit` | `'cover' \| 'contain' \| 'fill' \| 'none'` | no |  |
| `radius` | `number` | no |  |
| `width` | `number` | no |  |
| `height` | `number` | no |  |
| `aspect` | `string \| number` | no |  |
| `tone` | `UiColor` | no |  |
| `loop` | `boolean` | no | Loop playback (default true). Always muted + autoplay + inline. |

#### `Sprite`

One cell of a sprite atlas, placed inside a `Layer`. Ship the atlas once as a `data:` URL and animate by changing `frame`. Host element: `ui-sprite`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `src` | `string` | yes | The atlas, shipped once as an https/data/blob URL. |
| `frame` | `number` | no | Cell index into the atlas, row-major. |
| `cols` | `number` | no | Cells per atlas row. |
| `cw` | `number` | no | Cell size in atlas pixels (defaults to 32x32). |
| `ch` | `number` | no |  |
| `x` | `number` | no | Position within the parent Layer, in CSS pixels. |
| `y` | `number` | no |  |
| `z` | `number` | no |  |
| `scale` | `number` | no |  |
| `flip` | `boolean` | no | Mirror horizontally - the usual way to face a sprite the other way. |
| `opacity` | `number` | no |  |
| `pixelated` | `boolean` | no | Nearest-neighbour scaling. On by default; pass false for smooth art. |
| `alt` | `string` | no |  |
| `glide` | `GlideSpeed` | no | Eases each position change over a short fixed time (`fast`, `normal` or `slow`), so a coarse `useTick` update moves smoothly at display rate. Off unless set, and off under reduced motion. Do not combine it with fast frame-by-frame movement of your own. |

#### `Badge`

A small status pill. With `onPress` it is a button. Host element: `ui-badge`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `label` | `string` | yes |  |
| `tone` | `UiColor` | no |  |
| `icon` | `string` | no |  |
| `filled` | `boolean` | no | Solid fill in the tone with contrasting text. |
| `uppercase` | `boolean` | no | Capital letters (off unless set). |
| `compact` | `boolean` | no | Less horizontal padding. |
| `size` | `'caption' \| 'small'` | no |  |
| `iconPosition` | `'start' \| 'end'` | no | Which side of the label the icon sits on (start unless `end`). |
| `tooltip` | `{ title?: string; body: string }` | no | Hover explanation, also the badge's accessible name. |
| `onPress` | `() => void` | no | Makes the badge a button. |

#### `Empty`

An empty-state block with a title, a hint and an icon, and an optional action button. Host element: `ui-empty`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `title` | `string` | yes |  |
| `hint` | `string` | no |  |
| `icon` | `string` | no |  |
| `compact` | `boolean` | no |  |
| `hero` | `boolean` | no | The page-intro look: the icon in a halo and the title as a heading. |
| `actionLabel` | `string` | no | Adds a button with this label; it fires `onPress`. |
| `onPress` | `() => void` | no |  |

#### `Section`

A titled group of children. Host element: `ui-section`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `title` | `string` | yes |  |
| `grow` | `boolean` | no |  |
| `children` | `ReactNode` | no |  |

#### `Card`

A surface with an optional title and subtitle. With `interactive` it is pressable. Host element: `ui-card`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `title` | `string` | no |  |
| `subtitle` | `string` | no |  |
| `interactive` | `boolean` | no |  |
| `icon` | `string` | no | Icon name before the title. |
| `compact` | `boolean` | no | Tighter padding. |
| `selected` | `boolean` | no | The selected look: accent border and fill. |
| `pressed` | `boolean` | no | For an interactive card that toggles a choice: announces its pressed state. |
| `truncateSubtitle` | `boolean` | no | One-line subtitle with an ellipsis. |
| `fillHeight` | `boolean` | no | Fill the parent's height and scroll the body under a pinned header. |
| `onPress` | `() => void` | no |  |
| `onLongPress` | `() => void` | no | Fires on a press held past the long-press threshold (interactive cards). |
| `children` | `ReactNode` | no |  |

#### `YouTube`

A YouTube embed player by video id, 16:9 and as wide as its parent. Host element: `ui-youtube`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `videoId` | `string` | yes |  |
| `autoplay` | `boolean` | no | Muted autoplay (default true). |
| `title` | `string` | no | Accessible frame title. |
| `radius` | `number` | no |  |

#### `Avatar`

A circular picture, or the name's initial when there is none. Host element: `ui-avatar`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `name` | `string` | yes | Display name: the initial shows when there is no usable `src`, and it is the accessible name. |
| `src` | `string` | no | An `https:`, `data:image/`, `blob:` or app-asset URL. |
| `size` | `number` | no | Diameter in pixels (see Limits). |

#### `Stat`

A boxed value over a label. Put several in a `Grid`. Host element: `ui-stat`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `label` | `string` | yes |  |
| `value` | `string \| number` | yes |  |
| `tone` | `UiColor` | no |  |

#### `InfoRows`

Label and value rows from a data array. `list` is a bordered list, `zebra` wraps long values. Host element: `ui-inforows`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `rows` | `InfoRow[]` | yes | The rows (see Limits). |
| `variant` | `'list' \| 'zebra'` | no | `list` is a bordered list with one line per row; `zebra` stripes the rows and wraps long values. |

#### `Notice`

An inline notice block with a level, a message, optional action buttons and an optional close button. Host element: `ui-notice`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `tone` | `'info' \| 'warning' \| 'critical'` | yes | `info` is neutral guidance, `warning` needs attention, `critical` is something that went wrong. |
| `role` | `'alert' \| 'status'` | no | `alert` interrupts, `status` merely appears. |
| `actions` | `NoticeAction[]` | no | Small buttons on the right (see Limits). |
| `dismissible` | `boolean` | no | Adds a close button; you decide when the notice may return. |
| `onAction` | `(key: string) => void` | no |  |
| `onDismiss` | `() => void` | no |  |
| `children` | `ReactNode` | no |  |

#### `InfoTip`

A small info glyph; its message shows on hover, focus or tap. Keep it to one sentence. Host element: `ui-infotip`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `message` | `string` | yes | One sentence, shown on hover, focus or tap. |
| `side` | `'top' \| 'bottom' \| 'left' \| 'right'` | no |  |
| `tone` | `'warning' \| 'critical'` | no | Colors the glyph as a flag. |

#### `SettingRow`

A settings row: label, description and state chip on the left, a child control on the right. Host element: `ui-settingrow`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `label` | `string` | no |  |
| `description` | `string` | no |  |
| `icon` | `string` | no | An icon name drawn before the label. |
| `state` | `SettingRowState` | no | A short chip beside the control, for a row whose control is an action button. |
| `disabled` | `boolean` | no |  |
| `children` | `ReactNode` | no |  |

#### `StatusRow`

One list row for a monitored thing: name, status chip, reading and an optional switch. Host element: `ui-statusrow`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `name` | `string` | yes |  |
| `subtitle` | `string` | no | A dim line under the name. |
| `icon` | `string` | no | An icon name drawn before the name. |
| `value` | `string` | no | The reading, a dim line under the chip. |
| `note` | `string` | no | A small extra line under the reading. |
| `chip` | `StatusRowChip` | no |  |
| `toggle` | `boolean` | no | Draws a switch at this state; fires `onToggle`. The switch flips at once, and returns to this value if you do not change it within a short wait (see Limits). Omit for none. |
| `selected` | `boolean` | no |  |
| `dimmed` | `boolean` | no | Dims the name and reading, for a thing that is switched off. |
| `danger` | `boolean` | no | Draws the danger border. |
| `onPress` | `() => void` | no | With this set the name is a button that selects the row. |
| `onToggle` | `(value: boolean) => void` | no |  |

#### `Markdown`

Markdown text drawn by the host: paragraphs, headings, lists, bold, italic, code and https links. No HTML, no images. Host element: `ui-markdown`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `string` | yes | The markdown source (see Limits). |
| `tone` | `UiColor` | no |  |
| `size` | `number \| string` | no | Base text size; headings scale from it. |

### Data visualization

#### `Ring`

A circular progress ring with a centered label. Children draw in the center as well. Host element: `ui-ring`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `number` | yes |  |
| `min` | `number` | no |  |
| `max` | `number` | no |  |
| `label` | `string` | no |  |
| `sublabel` | `string` | no |  |
| `tone` | `UiColor` | no |  |
| `thickness` | `number` | no |  |
| `smooth` | `boolean` | no | Ease to a new value instead of jumping. Off unless set. |
| `children` | `ReactNode` | no |  |

#### `Bar`

A horizontal progress bar. Host element: `ui-bar`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `number` | yes |  |
| `min` | `number` | no |  |
| `max` | `number` | no |  |
| `tone` | `UiColor` | no |  |
| `label` | `string` | no |  |
| `smooth` | `boolean` | no | Ease to a new value instead of jumping (on unless false). |

#### `Range`

A bar that shows a low-to-high span on a scale, for example a temperature range. Host element: `ui-range`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `lo` | `number` | yes |  |
| `hi` | `number` | yes |  |
| `min` | `number` | no |  |
| `max` | `number` | no |  |
| `gradient` | `'temp' \| 'accent'` | no |  |
| `glow` | `boolean` | no |  |
| `height` | `number` | no |  |
| `radius` | `number` | no |  |
| `smooth` | `boolean` | no | Ease to a new span instead of jumping. Off unless set. |

#### `Gauge`

A 270 degree arc meter. Host element: `ui-gauge`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `number` | yes |  |
| `min` | `number` | no |  |
| `max` | `number` | no |  |
| `tone` | `UiColor` | no |  |
| `label` | `string` | no |  |
| `sublabel` | `string` | no |  |
| `smooth` | `boolean` | no | Ease to a new value instead of jumping. Off unless set. |

#### `Sparkline`

A bare single-series polyline. Host element: `ui-sparkline`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `values` | `number[]` | yes |  |
| `min` | `number` | no |  |
| `max` | `number` | no |  |
| `tone` | `UiColor` | no |  |
| `height` | `number` | no | Height in pixels (see Limits). |
| `fill` | `boolean` | no | Draw the area under the line (on unless false). |
| `strokeWidth` | `number` | no | Line width (see Limits). |
| `sampleCount` | `number` | no | Draw exactly this many of the newest samples; a shorter history is padded on the left. |

#### `Chart`

A multi-series line and area chart. Set `axes` (or a bar `mode`) for axes, a hover tooltip, a legend, thresholds, bands and bars. Host element: `ui-chart`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `series` | `ChartSeriesInput[]` | yes |  |
| `min` | `number` | no |  |
| `max` | `number` | no |  |
| `height` | `number` | no |  |
| `gridlines` | `boolean` | no |  |
| `tone` | `UiColor` | no |  |
| `axes` | `boolean` | no | Switches to the axis chart: axes, hover tooltip, legend, thresholds and bands. A chart without `axes` (and without bars) draws the plain chart. Everything below applies to the axis chart only. |
| `mode` | `'line' \| 'bar'` | no | `bar` draws columns from `baseline` and implies `axes`. Grouped side by side when several series are bars. |
| `legend` | `boolean` | no | The legend. On by default with several series. |
| `xFormat` | `'time' \| 'date' \| 'datetime' \| 'number'` | no | How x values print on the axis and in the tooltip: `time` (follows the user's clock setting), `date`, `datetime` or `number`. `time` is the default when series have `x`, else `number`. |
| `unit` | `string` | no | A suffix for y values: `%`, `C`, `F`, `W`, `RPM`, `B/s`, `FPS`, `none`, or a short literal. |
| `decimals` | `number` | no | Decimal places for y values (see Limits). Trailing zeros are dropped. |
| `xTicks` | `number` | no | Target label counts for the x and y axes (see Limits). |
| `yTicks` | `number` | no |  |
| `yDomain` | `[number \| null, number \| null]` | no | Force one or both y bounds; `null` leaves that side to the data, as `[0, null]`. |
| `thresholds` | `ChartThreshold[]` | no | Dashed horizontal lines at fixed y values (see Limits). |
| `bands` | `ChartBand[]` | no | Shaded vertical spans between two x values (see Limits). |
| `yAxisSide` | `'left' \| 'right'` | no |  |
| `fillGradient` | `boolean` | no | Fill each line series with a fading gradient. |
| `selectedT` | `number` | no | A persistent vertical marker at this x. |
| `baseline` | `number` | no | The y value bars grow from. |
| `onPointClick` | `(x: number) => void` | no | A plain click on the plot, with the x under the pointer. |
| `onRangeSelect` | `(range: [number, number]) => void` | no | A horizontal drag on the plot, with the selected `[from, to]` x range. |

### Input

#### `Slider`

A value slider. `onInput` fires continuously while dragging, `onChange` on release. Host element: `ui-slider`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `number` | yes |  |
| `min` | `number` | no |  |
| `max` | `number` | no |  |
| `step` | `number` | no |  |
| `tone` | `UiColor` | no |  |
| `label` | `string` | no |  |
| `disabled` | `boolean` | no |  |
| `trackFill` | `boolean \| number` | no |  |
| `orientation` | `'inline' \| 'stacked' \| 'bare'` | no |  |
| `thumbIcon` | `string` | no | Icon name drawn on the track at the value in place of the knob, tinted by `tone`. |
| `marks` | `SliderMark[]` | no | Labelled points on the scale, placed with the knob's travel and kept inside the track; `bare` and `stacked` layouts. |
| `info` | `string` | no | One sentence shown behind an info affordance beside the label. |
| `editable` | `boolean` | no | Click the value to type an exact number. |
| `showRange` | `boolean` | no | Print the min and max under the track. |
| `zeroMarker` | `boolean` | no | Draw a tick at 0 when the range straddles it. |
| `marker` | `number` | no | A pointer drawn at this value on the track, for a second level such as a cap. |
| `band` | `[number, number]` | no | A [from, to] span of the scale drawn on the track. |
| `fillCap` | `number` | no | Past this value the fill is drawn dimmed. Needs `trackFill`. |
| `format` | `'percent' \| 'int' \| 'decimal1' \| 'decimal2'` | no | How the value reads. Functions cannot cross to the host, so this is a closed set. |
| `unit` | `string` | no | Suffix after the value, e.g. `"ms"` (see Limits). |
| `onInput` | `(value: number) => void` | no |  |
| `onChange` | `(value: number) => void` | no |  |

#### `Button`

A button. With `href` it also opens an `https:` link in the system browser on press. Host element: `ui-button`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `label` | `string` | no |  |
| `tone` | `UiTone` | no |  |
| `variant` | `'solid' \| 'soft' \| 'ghost'` | no |  |
| `disabled` | `boolean` | no |  |
| `icon` | `string` | no |  |
| `size` | `'sm' \| 'md' \| 'lg'` | no |  |
| `href` | `string` | no | https URL the host opens in the system browser on press (press still fires). |
| `loading` | `boolean` | no | Disables the button and shows a spinner in place of the icon. |
| `pill` | `boolean` | no | Fully rounded ends. |
| `status` | `'online' \| 'offline'` | no | A trailing green or red dot for a live state. |
| `onPress` | `() => void` | no |  |
| `onLongPress` | `() => void` | no | Fires on a press held past the long-press threshold (touch + mouse). |
| `children` | `ReactNode` | no |  |

#### `Stepper`

A numeric up and down control. Host element: `ui-stepper`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `number` | yes |  |
| `min` | `number` | no |  |
| `max` | `number` | no |  |
| `step` | `number` | no |  |
| `label` | `string` | no |  |
| `disabled` | `boolean` | no |  |
| `orientation` | `'vertical' \| 'horizontal'` | no | `vertical` (default) stacks up, value, down; `horizontal` is minus, value, plus. |
| `pad` | `boolean` | no | Zero-pad the value to two digits (on unless false). |
| `onChange` | `(value: number) => void` | no |  |

#### `Input`

A text input. Typing is local; read it through `onValueChange`. `value` only sets it programmatically. Host element: `ui-input`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `string` | no | A value to SET programmatically (reset / computed result). Not a controlled binding - typing is local + reported via onValueChange, so the cursor stays put. |
| `placeholder` | `string` | no |  |
| `type` | `'text' \| 'number' \| 'search' \| 'password'` | no |  |
| `disabled` | `boolean` | no |  |
| `maxLength` | `number` | no |  |
| `tone` | `UiColor` | no |  |
| `align` | `Align` | no |  |
| `size` | `'sm' \| 'md'` | no |  |
| `mono` | `boolean` | no |  |
| `invalid` | `boolean` | no | Error-state border. Pair it with a message of your own. |
| `sanitize` | `'digits' \| 'integer' \| 'decimal'` | no | Reduces what is typed or pasted: `digits`, `integer` (optional leading minus) or `decimal`. |
| `onValueChange` | `(value: string) => void` | no |  |
| `onEnter` | `(value: string) => void` | no |  |
| `onLeave` | `(value: string) => void` | no |  |
| `onFocused` | `() => void` | no | Fires when the field gains focus. |

#### `Toggle`

A boolean switch; `showLabel` draws its label beside it. Use it for every on and off setting. Host element: `ui-toggle`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `boolean` | no |  |
| `disabled` | `boolean` | no |  |
| `label` | `string` | no | The switch's accessible name. |
| `showLabel` | `boolean` | no | Also draw `label` beside the switch. Without it the label is for assistive tech only. |
| `size` | `'md' \| 'sm'` | no | `sm` is a compact pill. |
| `mixed` | `boolean` | no | The targets this switch controls disagree: an indeterminate knob. A press sets it on. |
| `onChange` | `(value: boolean) => void` | no |  |

#### `Checkbox`

A labelled tick box, for a choice inside a form or dialog. Use `Toggle` for a setting that applies at once. Host element: `ui-checkbox`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `boolean` | no |  |
| `disabled` | `boolean` | no |  |
| `label` | `string` | yes | The visible label and the accessible name. |
| `onChange` | `(value: boolean) => void` | no |  |

#### `Segmented`

A row of icon and label pills, one active at a time. Host element: `ui-segmented`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `options` | `SegmentedOption[]` | yes |  |
| `value` | `string` | no |  |
| `disabled` | `boolean` | no |  |
| `onChange` | `(key: string) => void` | no |  |

#### `Select`

A dropdown of `{ value, label }` options. Host element: `ui-select`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `string` | no |  |
| `options` | `SelectOption[]` | yes |  |
| `placeholder` | `string` | no |  |
| `disabled` | `boolean` | no |  |
| `accentValue` | `boolean` | no | Tint the selected label with the accent. |
| `triggerIconOnly` | `boolean` | no | Show only the selected option's icon in the trigger. |
| `ariaLabel` | `string` | no |  |
| `onChange` | `(value: string) => void` | no |  |

#### `ChipGroup`

A row of selectable chips: one active at a time, or several with `multiple`. Host element: `ui-chipgroup`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `string \| string[]` | no | The active key, or with `multiple` the list of active keys. |
| `options` | `ChipGroupOption[]` | yes |  |
| `disabled` | `boolean` | no |  |
| `multiple` | `boolean` | no | Chips toggle independently; `value` is a key list and `onChangeMultiple` fires. |
| `wrap` | `boolean` | no | Reflow onto further lines instead of growing the row. |
| `fullWidth` | `boolean` | no | Stretch the row, each chip sharing the width. |
| `ariaLabel` | `string` | no |  |
| `onChange` | `(key: string) => void` | no | Single select: fires with the chosen key. |
| `onChangeMultiple` | `(keys: string[]) => void` | no | With `multiple`: fires with the new key list, in option order. |

#### `Tabs`

A tab strip for switching between views inside a tile. It scrolls with arrows when narrow. For a page header use `ViewHeader`. Host element: `ui-tabs`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `tabs` | `TabsTab[]` | yes |  |
| `value` | `string` | yes | The active tab key. |
| `fullWidth` | `boolean` | no |  |
| `ariaLabel` | `string` | no |  |
| `onChange` | `(key: string) => void` | no |  |

#### `Pager`

Previous, "Page N of M" and Next. Renders nothing for a single page. Host element: `ui-pager`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `page` | `number` | yes | Zero-based. |
| `pageCount` | `number` | yes |  |
| `onChange` | `(page: number) => void` | no |  |

#### `Swatches`

A row of color swatches that picks a slot, for example one of a palette. Host element: `ui-swatches`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `colors` | `string[]` | yes | Colors as `#rgb` or `#rrggbb` (see Limits); an invalid entry draws gray. |
| `activeIndex` | `number` | no | The selected slot; omit for none. |
| `ariaLabel` | `string` | no |  |
| `onChange` | `(index: number) => void` | no |  |

#### `Color`

The native HSV color picker with a hex field. Host element: `ui-color`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `string` | yes | The selected colour as a hex string (e.g. "#ff8800"). |
| `onPreview` | `(hex: string) => void` | no | Fires continuously while dragging (live preview, no persist). |
| `onChange` | `(hex: string) => void` | no | Fires once on commit (drag release / valid hex entry). |

#### `Curve`

A draggable X and Y curve editor. Drag a point, double-click to add, right-click to remove. Host element: `ui-curve`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `points` | `CurvePoint[]` | yes |  |
| `xmin` | `number` | no |  |
| `xmax` | `number` | no |  |
| `ymin` | `number` | no |  |
| `ymax` | `number` | no |  |
| `tone` | `UiColor` | no |  |
| `onPreview` | `(points: CurvePoint[]) => void` | no | Fires continuously while dragging a point (live, cheap - no persist). |
| `onChange` | `(points: CurvePoint[]) => void` | no | Fires on a commit: drag release, add (double-click), or remove (right-click). |

#### `CopyButton`

A ghost icon button that copies `value` to the clipboard on press. Host element: `ui-copybutton`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `string` | yes |  |
| `size` | `'sm' \| 'md'` | no |  |

#### `Spinner`

A loading arc. Host element: `ui-spinner`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `size` | `number` | no |  |
| `tone` | `UiColor` | no |  |

#### `Manipulable`

A child of a `Layer` with `gestures` that the user can drag, pinch and twist. Reports its normalized transform. Host element: `ui-manipulable`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `id` | `string` | yes | Stable id, echoed in events. |
| `size` | `number` | no | Unscaled size as a fraction of the layer's shorter side (default 0.24). |
| `z` | `number` | no |  |
| `minScale` | `number` | no |  |
| `maxScale` | `number` | no |  |
| `editable` | `boolean` | no | Lets the layer's gestures move it (the layer needs `gestures` too). |
| `selected` | `boolean` | no | Draws the selection outline. |
| `alt` | `string` | no |  |
| `onPress` | `() => void` | no | A tap on it (editable or not). |
| `onChange` | `(t: ManipulableTransform) => void` | no | The settled transform after a drag, pinch or twist. |
| `onRemove` | `() => void` | no | Set it and the host draws a remove handle at the top-right corner while `selected`; fires on tap. |
| `glide` | `GlideSpeed` | no | Eases position, scale and rotation changes that come from your own updates (not the user's gesture) over a short fixed time. Off unless set, and off under reduced motion. |
| `children` | `ReactNode` | no |  |
| `x` | `number` | yes |  |
| `y` | `number` | yes |  |
| `scale` | `number` | yes |  |
| `rotation` | `number` | yes |  |

#### `Calendar`

A month grid with header arrows and a year view. Days are `YYYY-MM-DD` strings. Host element: `ui-calendar`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `month` | `CalendarMonth` | no | The month to show. Defaults to the month of `selected`, else the current one. The grid also changes month by itself when the user moves it; set this to move it from code. |
| `selected` | `string` | no | The selected day. A day the user picks shows at once, and reverts to this value if you do not change it within a short wait (see Limits). |
| `weekStart` | `0 \| 1` | no | `0` weeks start on Sunday (default), `1` on Monday. |
| `min` | `string` | no | Days before this one cannot be picked. |
| `max` | `string` | no | Days after this one cannot be picked. |
| `onPick` | `(day: string) => void` | no |  |
| `onMonthChange` | `(month: CalendarMonth) => void` | no |  |

#### `Brush`

A strip to pan, resize and zoom a window of a time domain. Pairs with a `Chart` in axis mode. Host element: `ui-brush`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `domain` | `[number, number]` | yes | The whole span the strip covers, `[start, end]`. |
| `range` | `[number, number]` | no | The selected window, `[from, to]`. Defaults to the whole domain. The strip follows the user at once, and returns to this value if you do not change it within a short wait (see Limits). |
| `silhouette` | `BrushPoint[]` | no | A faint outline of the data behind the strip (see Limits). |
| `minWindowMs` | `number` | no | The narrowest window the user can make, in milliseconds. |
| `ariaLabel` | `string` | no | The accessible name. |
| `edgeLabels` | `boolean` | no | Draw the start and end times at the strip's edges. |
| `height` | `number` | no | Strip height in pixels. |
| `onInput` | `(range: [number, number]) => void` | no | Fires while dragging, throttled. |
| `onChange` | `(range: [number, number]) => void` | no | Fires once on release. |

#### `DatePicker`

A date field with a month popup, kept inside the tile. Days are `YYYY-MM-DD` strings. Host element: `ui-datepicker`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `string` | yes | The chosen day. An empty or invalid string means no date: the field shows a placeholder and the popup opens on the current month. The picked day shows at once, and reverts to this value if you do not change it within a short wait (see Limits). |
| `min` | `string` | no | Days before this one cannot be picked. |
| `max` | `string` | no | Days after this one cannot be picked. |
| `ariaLabel` | `string` | no | The accessible name of the field. |
| `onChange` | `(day: string) => void` | no |  |

#### `EmojiPicker`

A grid of native emoji in categories, with optional search. Host element: `ui-emojipicker`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `string` | no | The chosen emoji, highlighted. It follows the user at once, and reverts to this value if you do not change it within a short wait (see Limits). |
| `searchable` | `boolean` | no | Adds a search field above the categories. |
| `onSelect` | `(emoji: string) => void` | no |  |

#### `TimezonePicker`

A searchable list of IANA time zones, with a system zone entry. Host element: `ui-timezonepicker`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `string \| null` | yes | An IANA zone id such as `Europe/Berlin`, or `null` to follow the system zone. The choice shows at once, and reverts to this value if you do not change it within a short wait (see Limits). |
| `onChange` | `(timezone: string \| null) => void` | no | Gets the chosen zone id, or `null` for the system zone. |

### Composites hosted natively

#### `Canvas`

A GPU canvas drawn by your own renderer module. See the Canvas renderers page. Host element: `ui-canvas`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `renderer` | `string` | yes | Bundle-relative path of the renderer module, e.g. "renderer.mjs". |
| `props` | `Record<string, unknown>` | no | JSON-serializable object handed to the renderer on start and on every change. |
| `share` | `string` | no | Mounts of this app with the same `renderer` and `share` key share ONE renderer worker and canvas, which moves to the newest mount. Omit for one renderer per mount. |
| `interactive` | `boolean` | no | Forward pointer and wheel input to the renderer. Applies only while this mount holds the canvas; inside a Layer it is also held back while one of the layer's Manipulable gestures is live. |
| `onMessage` | `(data: unknown) => void` | no | Fires with the structured-clone data the renderer posts. |

#### `ClockFace`

The native clock designs. Host element: `ui-clockface`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `nowMs` | `number` | yes |  |
| `design` | `string` | no |  |
| `tz` | `string` | no |  |
| `showSeconds` | `boolean` | no |  |
| `showDate` | `boolean` | no |  |
| `showTimezone` | `boolean` | no |  |
| `hour12` | `boolean` | no |  |
| `useAccentColor` | `boolean` | no |  |
| `size` | `string` | no |  |
| `layout` | `'horizontal' \| 'stacked'` | no |  |

#### `WorldClock`

The native day and night world map with a city list. Host element: `ui-worldclock`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `highlightTz` | `string` | no |  |

#### `ViewHeader`

The native page header: a title and a tab strip. Use it on a page surface. Host element: `ui-viewheader`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `title` | `string` | yes |  |
| `tabs` | `ViewHeaderTab[]` | no |  |
| `activeTab` | `string` | no |  |
| `onChange` | `(key: string) => void` | no |  |

#### `MediaImport`

Host-mediated file pick, crop and upload to a service route listed in `capabilities.mediaImport`. Desktop and LAN only. Host element: `ui-mediaimport`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `uploadPath` | `string` | yes | Service route to POST the file to, e.g. "/mydevice/media". Must be in the manifest's capabilities.mediaImport allowlist or the button is inert. |
| `accept` | `string` | no | MIME type filter for the file picker (default "video/*"). |
| `aspectRatio` | `number \| string` | no | Target aspect ratio as a number (width/height) or "W:H" string. When set, the host shows the crop dialog before uploading. |
| `minWidth` | `number` | no |  |
| `minHeight` | `number` | no |  |
| `maxWidth` | `number` | no |  |
| `maxHeight` | `number` | no |  |
| `targetWidth` | `number` | no |  |
| `targetHeight` | `number` | no |  |
| `label` | `string` | no | Button label (falls back to the locale's "Choose video" string). |
| `onProgress` | `(fraction: number) => void` | no | Fires with a fraction 0..1 during the import flow. |
| `onComplete` | `(result: unknown) => void` | no | Fires with the parsed service response JSON on success. |
| `onError` | `(message: string) => void` | no | Fires with an error message string on failure. |

#### `MediaGrid`

The media library grid the panel background picker uses. Host element: `ui-mediagrid`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `items` | `MediaGridItem[]` | yes |  |
| `thumbs` | `Record<string, string>` | yes |  |
| `activeId` | `string` | no |  |
| `thumbAspect` | `number` | no |  |
| `deleteAriaLabel` | `string` | no |  |
| `onPlay` | `(id: string) => void` | no |  |
| `onDelete` | `(id: string) => void` | no |  |

#### `ConfirmDialog`

The native confirm dialog. `open` is controlled by the app. Host element: `ui-confirm`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `open` | `boolean` | yes |  |
| `title` | `string` | yes |  |
| `message` | `string` | yes |  |
| `note` | `string` | no |  |
| `confirmLabel` | `string` | no |  |
| `cancelLabel` | `string` | no |  |
| `destructive` | `boolean` | no |  |
| `bullets` | `string[]` | no | A bulleted list under the message (see Limits). |
| `noteTone` | `'info' \| 'warning' \| 'critical'` | no | The note's level. |
| `size` | `'default' \| 'wide' \| 'wider'` | no | `wide` fits a line of prose or a list of sentences. |
| `icon` | `string` | no | Icon name left of the title. |
| `hideConfirm` | `boolean` | no | Drop the confirm button, leaving only Cancel (relabel it with `cancelLabel`). |
| `primaryLabel` | `string` | no | A third action drawn as the accent button, with confirm demoted beside it. Fires `onPrimary`. |
| `onConfirm` | `() => void` | no |  |
| `onCancel` | `() => void` | no |  |
| `onPrimary` | `() => void` | no |  |

#### `PromptDialog`

The native one-line text prompt. `open` is controlled by the app; set `error` to reject a confirm. Host element: `ui-prompt`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `open` | `boolean` | yes |  |
| `title` | `string` | yes |  |
| `message` | `string` | no |  |
| `placeholder` | `string` | no |  |
| `initialValue` | `string` | no | The text the field starts with each time the dialog opens. |
| `maxLength` | `number` | no | Longest entry (see Limits). |
| `confirmLabel` | `string` | no |  |
| `cancelLabel` | `string` | no |  |
| `required` | `boolean` | no | An empty entry cannot be confirmed unless this is false. Default true. |
| `charset` | `'any' \| 'digits' \| 'identifier'` | no | What the field accepts: `any` (default), `digits`, or `identifier` (letters, digits, hyphen and underscore). Enforced by the host; there is no pattern option. |
| `error` | `string` | no | An error message shown under the field. It blocks confirming; clear it from `onValueChange`. |
| `onValueChange` | `(value: string) => void` | no | Fires on every edit. |
| `onConfirm` | `(value: string) => void` | no |  |
| `onCancel` | `() => void` | no |  |

#### `Collapsible`

A collapsible section header. Controlled: hold `open` and flip it from `onToggle`. Host element: `ui-collapsible`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `title` | `string` | yes |  |
| `open` | `boolean` | yes |  |
| `right` | `string` | no |  |
| `compact` | `boolean` | no |  |
| `onToggle` | `() => void` | no |  |
| `children` | `ReactNode` | no |  |

#### `Tooltip`

A hover and focus tooltip around one child. Host element: `ui-tooltip`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `body` | `string` | yes |  |
| `title` | `string` | no |  |
| `side` | `'top' \| 'bottom' \| 'left' \| 'right'` | no |  |
| `children` | `ReactNode` | no |  |

#### `Popover`

A card shown beside the `trigger` prop while `open`, kept inside the tile. Its children are the card content. Host element: `ui-popover`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `open` | `boolean` | yes |  |
| `trigger` | `ReactNode` | yes | The element the card opens beside, usually a `Button` that flips `open`. |
| `children` | `ReactNode` | no | The card content. |
| `placement` | `'bottom-start' \| 'bottom-end' \| 'right-start' \| 'right-end' \| 'top-start' \| 'top-end' \| 'left-start'` | no | Where the card opens: `bottom-start` (default), `bottom-end`, `right-start`, `right-end`, `top-start`, `top-end` or `left-start`. It flips or shifts when there is no room. |
| `ariaLabel` | `string` | no | The accessible name of the card. |
| `grow` | `boolean` | no | Lets the trigger grow in a row or column, as `grow` does on `Stack`. |
| `onClose` | `() => void` | no |  |

### Supporting types

#### `SliderMark`

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `number` | yes | Position on the scale, in [min, max]. |
| `label` | `string` | yes |  |
| `detail` | `string` | no |  |
| `tone` | `UiColor` | no |  |
| `side` | `'above' \| 'below'` | no | 'above' sits over the track with no pointer; default 'below', pointing up at the value. |
| `large` | `boolean` | no | Larger detail text, for a headline figure. |

#### `ManipulableTransform`

The transform of a `Manipulable`: centre as 0..1 of the layer box, scale multiplier, rotation in degrees.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `x` | `number` | yes |  |
| `y` | `number` | yes |  |
| `scale` | `number` | yes |  |
| `rotation` | `number` | yes |  |

#### `ChartCandle`

One candle of a `mode: 'candle'` series. `t` is epoch milliseconds; give it on every candle or on none, since one candle without it makes the index the x of all of them. A swapped `h` and `l` are put right, and both are widened to hold `o` and `c`. A close at or above the open draws in the good tone, a lower close in the bad tone.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `t` | `number` | no |  |
| `o` | `number` | yes |  |
| `h` | `number` | yes |  |
| `l` | `number` | yes |  |
| `c` | `number` | yes |  |

#### `ChartSeriesInput`

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `values` | `number[]` | no | The y values. Not used by a candle series, which sends `candles` instead. |
| `candles` | `ChartCandle[]` | no | Axis mode, candle series: the candles (see Limits). |
| `tone` | `UiColor` | no |  |
| `area` | `boolean` | no |  |
| `x` | `number[]` | no | Axis mode: the time of each value, in epoch milliseconds. Without it the index is the x. |
| `name` | `string` | no | Axis mode: the legend and tooltip name. |
| `mode` | `'line' \| 'bar' \| 'candle'` | no | Axis mode: draw this series as `line`, `bar` or `candle`; overrides the chart `mode`. A candle series reads `candles`, ignores `tone`, and implies `axes`. |

#### `ChartThreshold`

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `number` | yes |  |
| `tone` | `UiTone` | no |  |

#### `ChartBand`

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `from` | `number` | yes |  |
| `to` | `number` | yes |  |
| `tone` | `UiTone` | no |  |

#### `ViewHeaderTab`

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `key` | `string` | yes |  |
| `label` | `string` | yes |  |
| `disabled` | `boolean` | no |  |
| `icon` | `string` | no |  |
| `tooltip` | `string` | no |  |
| `ariaLabel` | `string` | no |  |

#### `SegmentedOption`

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `key` | `string` | yes |  |
| `label` | `string` | no |  |
| `icon` | `string` | no |  |

#### `SelectOption`

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `value` | `string` | yes |  |
| `label` | `string` | yes |  |
| `icon` | `string` | no | Icon name drawn before the label. |
| `description` | `string` | no | A dimmer second line under the label in the menu. |
| `disabled` | `boolean` | no |  |
| `divider` | `boolean` | no | A thin rule between groups. `value` and `label` are ignored. |
| `header` | `boolean` | no | A non-selectable section heading drawn from `label`. |

#### `ChipGroupOption`

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `key` | `string` | yes |  |
| `label` | `string` | no |  |
| `disabled` | `boolean` | no |  |
| `tooltip` | `string` | no | Hover explanation. Not for a disabled chip: it cannot take focus. |
| `ariaLabel` | `string` | no | Accessible name for a chip whose label is only a glyph. |

#### `CurvePoint`

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `x` | `number` | yes |  |
| `y` | `number` | yes |  |

#### `MediaGridItem`

The media library grid - the real MediaGrid the panel-background picker uses. `thumbs` maps an item id to a thumbnail URL; `durationSec` (when > 0) marks an animated clip so the tile shows its length.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `id` | `string` | yes |  |
| `name` | `string` | yes |  |
| `durationSec` | `number` | no |  |

#### `InfoRow`

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `label` | `string` | yes |  |
| `value` | `string \| number` | yes |  |
| `tone` | `UiTone` | no |  |

#### `NoticeAction`

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `key` | `string` | yes |  |
| `label` | `string` | yes |  |

#### `TabsTab`

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `key` | `string` | yes |  |
| `label` | `string` | yes |  |
| `icon` | `string` | no |  |
| `disabled` | `boolean` | no |  |
| `tooltip` | `string` | no |  |
| `ariaLabel` | `string` | no |  |

#### `SettingRowState`

The state chip a `SettingRow` can carry beside its control.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `label` | `string` | yes |  |
| `tone` | `'neutral' \| 'accent' \| 'good' \| 'warn'` | no |  |

#### `StatusRowChip`

The chip on a `StatusRow`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `label` | `string` | yes |  |
| `tone` | `UiColor` | no |  |

#### `CalendarMonth`

A month shown by `Calendar`: `month` runs 1 to 12.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `year` | `number` | yes |  |
| `month` | `number` | yes |  |

#### `BrushPoint`

A point of the silhouette behind a `Brush`.

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `t` | `number` | yes |  |
| `v` | `number` | yes |  |
<!-- /gen:components -->

## Limits and newer components

The host clamps these author values. Anything outside is held to the nearest limit.

| Value | Limit |
| --- | --- |
| `Text` `maxLines` | 1 to 20 |
| `Sparkline` `height` | 8 to 200 pixels (24 by default) |
| `Sparkline` `strokeWidth` | 0.5 to 6 (1.5 by default) |
| `Sparkline` `sampleCount` | 2 to 500 |
| `Slider` `unit` | 8 characters |
| `Avatar` `size` | 12 to 128 pixels (36 by default) |
| `InfoRows` `rows` | 100 |
| `Swatches` `colors` | 24 |
| `Notice` `actions` | 3 |
| `ConfirmDialog` `bullets` | 20 lines |
| `Chart` (axis mode) series | 8 series, 2000 points each |
| `Chart` `decimals` | 0 to 4 (2 by default) |
| `Chart` `xTicks`, `yTicks` | 2 to 12 |
| `Chart` `thresholds`, `bands` | 8 and 16 entries |
| `Chart` candle series | 500 candles |
| `Brush` `silhouette` | 200 points |
| `Chart` (axis mode) `height` | 40 to 600 pixels (160 by default) |
| `Brush` `height` | 24 to 120 pixels |
| `StatusRow` `toggle`, `Calendar` `selected` and `month`, `DatePicker` `value`, `EmojiPicker` `value`, `TimezonePicker` `value`, `Brush` `range`, `ChipGroup` `multiple` | a change you do not apply reverts after 2000 milliseconds |
| `Brush` `onInput` | at most one event per 100 milliseconds while dragging |
| `Markdown` `value` | 20000 characters, 200 blocks, 300 list items |
| `Markdown` links | `https:` only, at most 2048 characters; anything else shows its label as plain text |
| `PromptDialog` `maxLength` | 1 to 200 characters |
| `Animate` `delay` | 0 to 2000 milliseconds |
| `Animate` `duration` | `fast` 150, `normal` 250, `slow` 400 milliseconds |
| `Sprite`, `Manipulable` `glide` | `fast` 80, `normal` 140, `slow` 240 milliseconds |

Components and props added in the last two rounds (`Checkbox`, `Avatar`, `Stat`, `InfoRows`, `Pager`, `Swatches`, `InfoTip`, `Notice`, `Tabs`, `SettingRow`, `StatusRow`, `Calendar`, `Brush`, `PromptDialog`, `Markdown`, `Animate`, `Popover`, `DatePicker`, `EmojiPicker`, `TimezonePicker`, the axis mode, bars and candles of `Chart`, and the new props on existing components) do not exist in an older Nexus host: the runtime it loads lacks them, so they render nothing. An app that uses them should set `min_nexus_version` in its manifest to the first release that has them.

`Text` `tabular` draws fixed-width digit cells only for the `value` form, and not with `mono` or `copyable`; with children it only asks the font for tabular figures. `fit` also works with `value` only.

## Icon names

`Icon`, and every `icon` prop (`Button`, `Badge`, `Card`, `Empty`, `Select` options, `Tabs` tabs and others), take one of these lowercase names. An unknown name is never silent: it logs a console warning once, and a developer build draws a visible `?` placeholder in place of the glyph (a release build draws nothing). For weather, pass a WMO code to `Icon` as `weatherCode` (with `night` after dark) and the host picks the glyph.

<!-- gen:icon-names -->
147 names: `activity`, `alert-circle`, `app-window`, `arrow-down`, `arrow-down-right`, `arrow-left`, `arrow-right`, `arrow-up`, `arrow-up-right`, `battery`, `battery-charging`, `battery-low`, `bell`, `bitcoin`, `bluetooth`, `bookmark`, `calendar`, `camera`, `cart`, `chart`, `check`, `check-circle`, `chevron-down`, `chevron-left`, `chevron-right`, `chevron-up`, `clock`, `cloud`, `cloud-drizzle`, `cloud-fog`, `cloud-lightning`, `cloud-moon`, `cloud-rain`, `cloud-rain-wind`, `cloud-snow`, `cloud-sun`, `coffee`, `coins`, `copy`, `cpu`, `dollar`, `download`, `droplet`, `dumbbell`, `edit`, `external-link`, `eye`, `eye-off`, `fan`, `file`, `film`, `filter`, `flag`, `flame`, `folder`, `gamepad`, `gauge`, `globe`, `hand-helping`, `hard-drive`, `hash`, `headphones`, `heart`, `help-circle`, `home`, `hourglass`, `image`, `info`, `key`, `laptop`, `leaf`, `life-buoy`, `lightbulb`, `line-chart`, `link`, `list`, `lock`, `mail`, `map-pin`, `memory`, `menu`, `message-circle`, `mic`, `mic-off`, `minus`, `monitor`, `monitor-pc`, `moon`, `more`, `music`, `navigation`, `news`, `package-open`, `palette`, `pause`, `phone`, `pie-chart`, `play`, `plug`, `plus`, `power`, `radio`, `refresh`, `rocket`, `rotate-ccw`, `save`, `search`, `server`, `settings`, `share`, `shield`, `skip-back`, `skip-forward`, `smartphone`, `snowflake`, `sparkles`, `square`, `star`, `sticker`, `sun`, `sunrise`, `sunset`, `tag`, `thermometer`, `timer`, `trash`, `trending-down`, `trending-up`, `trophy`, `tv`, `umbrella`, `unlock`, `upload`, `user`, `users`, `video`, `volume`, `volume-off`, `warning`, `wifi`, `wifi-off`, `wind`, `wrench`, `x`, `x-circle`, `zap`, `zoom-in`.
<!-- /gen:icon-names -->

## Chart, bars and a brush

`Chart` draws the plain chart until you set `axes` (or a bar `mode`). Axis mode adds axes, a hover tooltip, a legend, thresholds and bands. Formatters cannot cross the worker, so the readout is `unit`, `decimals` and `xFormat`, and the host follows the user's clock and date settings.

```tsx
<Chart
  axes
  height={180}
  unit="C"
  decimals={0}
  yDomain={[0, null]}
  thresholds={[{ value: 85, tone: 'bad' }]}
  series={[{ name: 'CPU', x: times, values: temps, tone: 'accent' }]}
/>
```

Bars take `mode="bar"` on the chart or on a series, and sit side by side when there are several. A `Brush` under the chart picks the window; `onInput` is throttled while dragging and `onChange` fires on release, so refetch on `onChange`:

```tsx
<Chart axes series={[{ x: times, values: loads, mode: 'bar' }]} />
<Brush domain={[start, end]} range={window} onChange={setWindow} edgeLabels />
```

A series with `mode: 'candle'` sends `candles` of `{ t, o, h, l, c }` instead of `values`. Give `t` on every candle or on none: one candle without it makes the index the x of all of them. A close at or above the open draws in the good tone and a lower close in the bad tone; the tooltip lists open, high, low and close. Candles and bars in one chart share each point's width. Candles are opt-in and need no other prop:

```tsx
<Chart height={200} unit="W" series={[{ name: 'Power', mode: 'candle', candles }]} />
```

## Popups stay inside the tile

`Select` menus, `Tooltip` and `InfoTip` bubbles, `Popover` and the `DatePicker` popup are kept inside the tile that hosts them: they shift, flip or shrink instead of drawing over neighboring tiles. A popup bigger than the tile shrinks to it and scrolls its content, so keep `Popover` content small enough to be useful on the smallest tile you support.

`Popover` takes the trigger as the `trigger` prop and the card content as children. Flip `open` from the trigger and set it to false in `onClose`:

```tsx
<Popover
  open={open}
  placement="bottom-end"
  onClose={() => setOpen(false)}
  trigger={<Button label="Options" onPress={() => setOpen(!open)} />}
>
  <Stack gap={8}><Text value="Refresh every" /><Stepper value={sec} min={1} max={60} onChange={setSec} /></Stack>
</Popover>
```

The user can always close a `Popover`: an outside press, Escape or a scroll of the page hides it at once and fires `onClose`, whether or not you act on it, and it shows again only when `open` goes from false to true. Focus moves into the card when it opens and back to the trigger when it closes. With one `Popover` inside another, Escape closes the inner one first. `DatePicker` takes `value`, `min` and `max` as `YYYY-MM-DD` days; an empty or invalid `value` shows a placeholder. `EmojiPicker` sends no emoji list; the host owns the data and `onSelect` carries the chosen emoji. `TimezonePicker` takes an IANA zone id, or `null` for the system zone.

## Markdown, rows and dialogs

`Markdown` renders text an LLM or a feed produced without opening an HTML path: a link opens in the system browser only when it is `https:`, and an image or raw tag shows as plain text. `SettingRow` puts a control (`Toggle`, `Select`, `Slider`) beside a label the way native settings pages do, and `StatusRow` is the list row for a monitored thing. `PromptDialog` asks for a line of text: validate with `charset` and `required`, and reject a confirm by setting `error` while `open` stays true.

```tsx
<PromptDialog
  open={asking}
  title="Rename"
  initialValue={name}
  charset="identifier"
  error={taken ? 'That name is taken' : undefined}
  onValueChange={() => setTaken(false)}
  onConfirm={(v) => (exists(v) ? setTaken(true) : save(v))}
  onCancel={() => setAsking(false)}
/>
```

Controls that answer at once (the `StatusRow` switch, a `Calendar` day or month, a `Brush` window, a multi-select `ChipGroup`) keep the user's value while your app catches up. If your app does not change the matching prop within the wait in the Limits table, because it refused the change, the control reverts to your value. `ConfirmDialog` and `PromptDialog` can always be dismissed: Cancel, Escape or a click outside hides them at once and fires `onCancel`, whether or not you act on it, and they show again only when `open` goes from false to true.

`Animate` plays an enter animation when it mounts; set `show` to false to play the exit before it disappears, and change `trigger` to replay the enter. `glide` on `Sprite` and `Manipulable` eases a coarse position update.

## Common patterns

Mixed styles in one line (nested runs are inline and wrap together):

```tsx
<Text size={14}>
  Today is <Text weight="bold" tone="accent" value="sunny" /> and <Text tone="text-dim" value="24 C" tabular />
  <Icon name="sun" size={14} />
</Text>
```

A link run (https only; it opens in the system browser):

```tsx
<Text href="https://example.com/docs" value="Read the docs" />
```

Several chips at once:

```tsx
<ChipGroup multiple value={s.picked} options={opts} onChangeMultiple={(picked) => set({ picked })} />
```

Pressable tile with a long press:

```tsx
<Card interactive title="Hold me" onPress={() => set({ busy: true })} onLongPress={() => set({ busy: false })}>
  <Text value="tap to start, hold to stop" tone="text-dim" size={12} />
</Card>
```

Slider with optimistic local state:

```tsx
const [s, set] = useLocalState({ level: 50 });
<Slider value={s.level} min={0} max={100} step={1} label="Level" onInput={(v) => set({ level: v })} onChange={(v) => dispatch('displays.setBrightness', { id, value: Math.round(v) })} />
```

A list that scrolls:

```tsx
<Scroll grow gap={8} padding={12}>
  {items.map((item) => <Text key={item.id} value={item.name} />)}
</Scroll>
```

Link that opens in the system browser (the host must allow the host name in `net.fetch`):

```tsx
<Button label="Open docs" href="https://example.com/docs" />
```

---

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

---

# Dispatch actions

Host actions let an app read Nexus state or ask Nexus to do something that is not a sensor or an HTTPS call. Call them with `useDispatch()`, poll them with `useHostAction()`, or for `media.nowPlaying`, `displays.list`, `lighting.state`, `cooling.state`, `audio.volume`, `audio.mixer`, `profiles.list`, `focus.state`, `fps.current` and `homeAssistant.entities` receive pushes with `useTopic()`. A topic needs the same `capabilities.dispatch` entry as the action.

Rules:

1. List every action the app uses in `capabilities.dispatch`.
2. A dispatch call returns `{ ok: boolean, result?: unknown }` when the service answers with a 2xx status. It fails in one of two shapes. When the service refuses the call (any non-2xx status: 400, 403, 404, 429, 500) or never answers it (a transport failure), the call returns `null`, and the app never sees the service's error text. When the Nexus window stops the call itself, it returns `{ ok: false, error }`: an action that needs the user's confirmation (rule 9) but is missing from `capabilities.dispatch`, or whose confirmation the user declined or could not be asked, `diagnostics.supportBundle` (rule 6), `nexus.open` without a click or key press just before, and a `displays.setBrightness` drag step the service did not answer in time. Always write `const res = await dispatch(...); if (!res?.ok) { /* failed */ }`, which covers both. `useHostAction` unwraps a successful envelope to `result` and leaves `data` undefined otherwise.
3. A 2xx envelope can still be a failure the action reports itself, for example `{ ok: true, result: { ok: false, message: "hex must be #RRGGBB" } }` from `lighting.setColor`, or `{ ok: true, result: null }` from `displays.setBrightness` with a bad argument. Check `res.result` before reading it.
4. At most 20 calls per second per app. More is answered 429, which reaches the app as `null`.
5. Cooling writes go through the same code as the Cooling page. Nothing protects a fan or pump from a low speed except the CPU thermal guard, which stays in charge while it is on and overriding, and the minimum some coolers enforce for their own pump. A profile switch (`profiles.switch`) restarts apps that keep profile data, so the service sends its reply first and switches after it; see the action's note for what is and is not guaranteed.
6. `diagnostics.supportBundle` is handled by the Nexus web host instead of the service and answers with `{ ok: false, error }` itself. `app.install` and `app.installStatus` only work for apps that declare a `driver` block, which only bundled apps may do.
7. A preview render (catalog) answers every call with `{ ok: false }`.
8. An app running on a paired phone (over the LAN, the relay or the USB tunnel) can run only the actions whose Nexus route a phone can reach itself. The rest are desktop only and the service refuses them with a 403 (`null` to the app): `profiles.list`, `profiles.switch`, `devices.list`, `displays.panelVariant`, `cooling.setFanSpeed`, `cooling.releaseFan`, `focus.state`, `focus.setActive`, `panel.pages`, `panel.activatePage`, `streamdeck.pages`, `streamdeck.setPage`, `homeAssistant.entities`, `homeAssistant.setEntity`, `system.launch`, `system.sendKeys`, `system.sendText` and `notify.show`. Every other action runs on a phone too, except that the five that need the user's confirmation (rule 9) have no window to ask in on a phone.
9. `system.power`, `system.launchShortcut`, `system.launch`, `system.sendKeys` and `system.sendText` act on the user's PC, so Nexus asks the user to allow each call in a dialog in its window, naming the app and the exact action (which power action, which program or link, which keys, which text). The call waits for the answer. A no returns `{ ok: false, error: "declined by the user" }` and Nexus does not ask that app again for 30 seconds (`error: "the user declined a moment ago"`); a second call while a dialog of the app is open returns `{ ok: false, error: "a confirmation for this app is already open" }`. Where Nexus has no window to ask in, such as a paired phone or a display panel, the call returns `{ ok: false, error: "there is no Nexus window to confirm in" }`. The service enforces it too: without the user's yes to that exact call it refuses with a 403 (`null`), and a confirmation is good for one call. A preview render answers them with a preview and never runs them. Plan for the pause: the call can take as long as the user takes. The dialog shows the whole text or target, draws line breaks, spells out invisible characters, names the app (cleaned and cut to 40 characters) and always shows its id, and Enter does not answer it. A question nobody answers within a minute, or whose app has closed, is withdrawn.

   Key presses and typed text have one more choice. For an app that is on this PC but not from the Marketplace (a Wingman widget or a side-loaded app), the dialog has an Always allow checkbox. Once the user ticks it and allows, `system.sendKeys` and `system.sendText` of that app run without a dialog, on the dashboard, in desktop widgets and on panels, until the user revokes it in Settings. A Marketplace app is asked on every call. `system.power`, `system.launchShortcut` and `system.launch` are asked on every call for every app, and a preview render never uses the grant. An app on a paired phone never runs these actions. A call the service would refuse, such as keys that name more than one key, text or targets holding invisible characters, or a launch target with `%VARIABLES%`, a `{folder}` prefix or quotes, answers `null` before the user is asked.

What the service answers, for reference when reading the service log (the app only ever sees `null` for these):

| Message | Status | Meaning |
| --- | --- | --- |
| `invalid widget id` | 400 | the app id is malformed |
| `widget not installed` | 404 | the service does not know this app id |
| `action '<name>' not in manifest allowlist` | 403 | add the action to `capabilities.dispatch` |
| `action '<name>' is not registered` | 404 | the service has no such action |
| `rate limit exceeded` | 429 | over 20 calls a second |
| `this action needs the user's confirmation` | 403 | a confirmed action reached the service without the user's yes (rule 9) |
| the handler's exception message | 500 | the action threw, for example a non-integer `displays.setBrightness` value |

When a call returns `null`, check in this order: the action is listed in `capabilities.dispatch`, the name is spelled as in the table below, the arguments have the right types, and the app is not calling faster than 20 a second.

## Action list

<!-- gen:actions -->
67 actions exist.

| Action | Kind | Arguments | Result | Notes |
| --- | --- | --- | --- | --- |
| `screentime.today` | read | none | `{ focus: { name, totalMs, formatted } \| null, history: [{ name, totalMs, formatted, pctOfMax }], totalMs, totalFormatted, maxMs, hasData }` | `formatted` strings look like `3h 12m`. |
| `displays.list` | read | none | `{ displays: [{ id, name, manufacturer, model, isInternal, isDdcCapable, ddcEnabled, capabilities, brightnessControl: { supported, min, max, current, controlPath, writeMode } }], hint }` | Besides the monitors it lists panels whose backlight Nexus can set: cooler and streamed LCD panels (`id` starts with `panel:`), Tryx Panorama (`tryx`) and the Q-series panel (`qseries`). Only ones attached now are listed. Read `brightnessControl.supported` before offering a slider; `current` can be null when the level is not known yet. |
| `displays.setBrightness` | write | `{ id: string, value: integer 0..100, live?: boolean }` | `{ id, brightness, requestedBrightness, appliedBrightness, status, error }` | `id` comes from `displays.list`, monitors and panels alike. `value` must be a whole number (a whole number in a string is accepted for older widgets). A missing id or a value that is fractional or outside 0..100 returns a result with `status: "failed"` and the reason in `error`; nothing is written. Send each step of a slider drag with `live: true` and the final value without it. Nexus sends the calls for one display one at a time in the order issued, sends at most ten drag steps per second, keeps only the newest queued step, and sends the committing call after earlier steps without delay (a send that has not answered after ten seconds is abandoned and answers `{ ok: false, error }`, and the service drops a drag step that reaches it after a later commit), so a step never overrides the commit; a replaced step answers `status: "superseded"`. Only a streamed panel (`id` starts with `panel:`) acts on a live step, as a preview that is not saved; a monitor, `tryx` and `qseries` answer `status: "ignored"` and write nothing until the committing call. Commit on release (the slider's `onChange`). |
| `displays.panelVariant` | read | none | `{ variant: string }` | `variant` is `y70-gw`, `y70-ina`, or an empty string when no DDC-only HYTE panel is attached. |
| `lighting.state` | read | none | `{ sync: string, paused: boolean, studioLive: boolean }` | `sync` is the current sync mode, `none` when idle. `paused` and `studioLive` are always false today. A topic: it is pushed when lighting changes. |
| `lighting.brightness` | read | none | `{ value: integer 0..100, masterScalesDevices: boolean }` | The master brightness slider, on the same 0..100 scale as `displays.setBrightness`. The time-of-day schedule and idle dim can hold the lights lower than this value. |
| `lighting.setBrightness` | write | `{ value: number 0..100 }` | `{ ok, message?, error?, applied? }` | Sets the master brightness slider, the same change as the dashboard slider. `value` must be a JSON number (a string is refused). `applied` is the new level as a string. A missing, non-numeric or out-of-range `value` returns `ok: false` with the reason in `message`; nothing is written. |
| `lighting.setMode` | write | `{ mode: string }` (alias `sync`) | `{ ok, message?, error?, applied? }` | `none` and `off` stop all lighting. Without `mode` it returns `{ ok: false, message: "missing mode" }`. |
| `lighting.setColor` | write | `{ hex: "#RRGGBB", devices?: string \| string[] }` (alias `color` for `hex`; alias `id` for one device) | `{ ok, message?, error?, applied? }` | The lights show exactly this color, as the Static look with the picked color (the same start the MCP `set_static_color` tool uses). The `#` is optional. A bad value returns `message: "hex must be #RRGGBB"`; with lighting turned off in Settings, `message: "lighting disabled"`. It is saved into the active lighting look like the lighting page and the MCP tool do, so it survives a restart and the active preset keeps it. With `devices` (one id or an array of ids from `lighting.devices`) only those devices change: they show this color and stop following the global mode, the same as giving a device its own color on the Lighting page. The global mode and every other device are untouched, and the change is saved into the active lighting preset. It is all or none: an unknown id returns `message: "unknown device"`, a device that is not under Nexus control returns `message: "this device is not under Nexus control"`, an empty list returns `message: "devices must name at least one device"`, and a value that is not an id or an array of ids returns `message: "devices must be a device id or an array of device ids"` (or `"devices must be device ids"` for a non-string entry). There is no per-zone write. A Nexus without per-device targeting ignores `devices` and `id` and recolors every light, so an app that needs it should check that `lighting.devices` exists first. |
| `lighting.effects` | read | `{ key?: string }` | `{ effects: [{ key, name, kind, audio, params: [{ name, min, max, step, default }] }] }` | Every effect `lighting.setEffect` takes, including the user's custom ones. `kind` is `static`, `animate` or `custom`; `name` is an English display name; `params` lists the values the effect declares (`speed`, `hue`, `colorize`, `saturation`, `contrast` plus effect-specific ones). `key` returns just that effect; an unknown key returns `{ ok: false, message: "unknown effect" }`. The full list is large, so read it once. |
| `lighting.setEffect` | write | `{ key: string, params?: { [name]: number }, devices?: string \| string[], followGlobal?: boolean }` (alias `id` for one device) | `{ ok, message?, error?, applied? }` | Starts the effect with its saved look, with `params` laid over it. Names are the `params[].name` of `lighting.effects`; `speed` is 1 for normal and negative runs backwards. A value outside the range is clamped. Keys match case-insensitively; an unknown key returns `message: "unknown effect"` and a name the effect does not declare returns `message: "effect 'x' has no parameter 'y'"`. With `devices` (one id or an array of ids from `lighting.devices`) only those devices change: they show the effect and stop following the global mode, the same as giving a device its own effect on the Lighting page. The global mode and every other device are untouched, and the change is saved into the active lighting preset. It is all or none, with the same errors as `lighting.setColor`: `"unknown device"`, `"this device is not under Nexus control"`, `"devices must name at least one device"`, `"devices must be a device id or an array of device ids"` and `"devices must be device ids"`. On a device target, a `params` name the effect does not declare still fails first with `message: "effect 'x' has no parameter 'y'"`. A static effect then takes its declared `params` over its saved look but refuses `speed` with `message: "speed is not supported for a device target on a static effect"`. An animate or custom effect shows its saved look and refuses any declared `params` with `message: "params are not supported for a device target on this effect"`; a known key that is not an animate effect returns `message: "not an animate effect"`. `{ followGlobal: true, devices }` returns those devices to the global mode and takes no `key` or `params` (`message: "followGlobal takes no key or params"`; without `devices`, `message: "followGlobal needs devices"`). Per-device hue and speed on an animate effect, and per-zone writes, are not available. A Nexus without per-device targeting ignores `devices` and `id` and changes every light, and `followGlobal` fails there with `message: "missing key"`, so an app that needs per-device targeting should check that `lighting.devices` exists first. |
| `lighting.presets` | read | none | `{ presets: [{ id, name }], activeId: string \| null }` | The saved lighting presets. |
| `lighting.applyPreset` | write | `{ id: string }` | `{ ok, message?, error?, applied? }` | Activates the preset the way the lighting page does. An unknown id returns `message: "unknown preset"`. |
| `media.nowPlaying` | read | none | `null` when nothing plays, else `{ sourceAppName, isFocused, textColor, dominantColor, colorPalette, song: { title, artist, album, artVersion }, playback: { shuffled, repeatMode, playing, stopped, positionMs, durationMs, playbackRate }, controls, albumArt }` | `albumArt` is a `data:image/...;base64,...` URL that `Image` draws directly, or `null` when the player has no art or the art is over 1 MiB. It is sample art during a Wingman render. |
| `media.transport` | write | `{ action: "play" \| "pause" \| "playpause" \| "next" \| "prev", source?: string }` | `{ ok, message?, error?, applied? }` | `source` defaults to the focused session. With no active media: `message: "no active media"`. Action names beyond these five depend on the OS provider. |
| `media.seek` | write | `{ positionMs: number, source?: string }` | `{ ok, message?, error?, applied? }` | Absolute position in milliseconds, 0 to 1000000000. `source` defaults to the focused session. Errors come back as `message`: `no active media`, `unknown source`, or the range text. A player that does not report `controls.isSeekEnabled` ignores it. |
| `media.setVolume` | write | `{ value: 0..1 }` | `{ supported, volume, muted }` | A value outside 0..1 returns `{ ok: false, message: "value must be 0..1" }`. |
| `audio.volume` | read | none | `{ supported, volume, muted }` | The default speaker: `volume` is 0..1. A topic: Nexus checks the system volume about once a second while a panel or app is subscribed, so a change from the volume keys or the system mixer arrives within about a second on every platform. |
| `audio.setMute` | write | `{ muted: boolean }` | `{ supported, volume, muted }` | `muted` must be a JSON boolean; anything else returns `{ ok: false, message: "muted must be true or false" }`. |
| `audio.mic` | read | none | `{ supported, volume, muted }` | The default microphone, same shape as `audio.volume`. `supported` is false where the platform has no capture path. Not a topic. |
| `audio.setMicMute` | write | `{ muted: boolean }` | `{ supported, volume, muted }` | Same argument check as `audio.setMute`; returns the microphone state. |
| `audio.mixer` | read | none | `{ supported: boolean, sessions: [{ id, name, volume, muted, active }] }` | The apps playing sound on the default output, one strip per app. `id` is the lowercase process name (`spotify`) or `@system` for system sounds, and is what the two write actions take; `volume` is 0..1; `active` is false while an app holds the output but plays nothing. `supported` is false on macOS and Linux, and on Windows until the user-session helper is connected. It lists the apps the user runs, so a Wingman render gets sample strips. A topic: pushed when a strip appears, goes, or changes level, mute or activity. There is no meter peak, and a mounted tile costs nothing while nothing changes. |
| `audio.setAppVolume` | write | `{ id: string, volume: number 0..1 }` | `{ ok, message?, error?, applied? }` | Sets one app's level, the same change as the Mixer page's slider (Nexus remembers it for the app's next launch as the Mixer does). Errors come back as `message`: `missing id`, `volume must be 0..1`, or `unknown app` (the id is not in `audio.mixer` now). |
| `audio.setAppMute` | write | `{ id: string, muted: boolean }` | `{ ok, message?, error?, applied? }` | Mutes or unmutes one app. `muted` must be a JSON boolean. Errors come back as `message`: `missing id`, `muted must be true or false`, or `unknown app`. |
| `audio.devices` | read | none | `{ outputs: [{ id, name, isDefault }], inputs: [{ id, name, isDefault }] }` | The sound output and input devices Nexus sees, with the current defaults marked, in the user's saved order. Device names can carry the owner's name, so a Wingman render gets sample ones. |
| `audio.setDefaultOutput` | write | `{ id: string }` | `{ ok, message?, error?, applied? }` | Makes an output from `audio.devices` the default, the same switch as the Mixer page's. Errors come back as `message`: `missing id`, `unknown output device` (an input id or an id not in the list), or `failed to set output device`. |
| `audio.setDefaultInput` | write | `{ id: string }` | `{ ok, message?, error?, applied? }` | Makes an input from `audio.devices` the default. Errors come back as `message`: `missing id`, `unknown input device`, or `failed to set input device`. |
| `cooling.state` | read | none | `{ channels: FanChannel[], sources: TemperatureSource[] }` | Fan channels and temperature sources. The writes are `cooling.setFanSpeed`, `cooling.releaseFan`, `cooling.applyProfile` and `cooling.applyPreset`. A topic: pushed on cooling changes and on the once-a-second fan reading, so `rpm` and `dutyPercent` stay current. |
| `cooling.profiles` | read | none | `{ profiles: [{ name, description }], active: string }` | The built-in fan profiles `off`, `silent`, `balanced`, `turbo`, `max` and `custom`, and the one in effect (`custom` once a fan has been set by hand). `off` hands every fan back to its own hardware control. |
| `cooling.applyProfile` | write | `{ name: string }` | `{ ok, message?, error?, applied? }` | Applies the profile the way the Cooling page and the Stream Deck do: fans move onto its curve, except pinned ones (pumps and GPU fans by default). The name is case-insensitive and `auto` means `off`. Errors come back as `message`: `missing name`, `unknown profile`, or `cooling disabled` when cooling is turned off in Settings. While the CPU thermal guard is on and overriding, it still raises fans above the profile's curve. |
| `cooling.presets` | read | none | `{ presets: [{ id, name, mode }], activeId: string \\| null }` | The user's saved cooling presets. `mode` is the built-in profile a preset restores. The names are the user's own, so a Wingman render gets sample ones. |
| `cooling.applyPreset` | write | `{ id: string }` | `{ ok, message?, error?, applied? }` | Activates the preset the way the Cooling page and the Stream Deck do. Errors come back as `message`: `missing id`, `unknown preset`, or `cooling disabled`. |
| `cooling.setFanSpeed` | write | `{ channel: string, percent: number 0..100 }` | `{ ok, message?, channel, percent, mode }` | `channel` is a channel `id` from `cooling.state`. Holds that fan at a fixed speed, like the Cooling page's manual slider: it leaves its curve until `cooling.releaseFan` or `cooling.applyProfile` gives it one back. Unlike a curve, nothing here protects a fan or pump: a low speed is written as asked, except that some coolers enforce their own pump minimum (then `message` says the device adjusted it). The CPU thermal guard, when it is on, stays in charge: while it floors or trips cooling, or the watchdog's cooling mode is driving the fans, the guard's speed is what reaches the fan, `percent` in the result is that speed and `message` says thermal protection is holding the fan; your speed is stored and comes back when the guard stops. A GPU fan the GPU guard handed back to its driver is not written at all: `percent` is its current speed and `message` says the driver is holding it; your speed applies when Nexus control resumes. Errors come back as `{ ok: false, message }`: `missing channel`, `percent must be a number from 0 to 100`, `unknown fan channel`, `this channel is read-only` (a telemetry-only channel), `this fan is not under Nexus control` (the user took it out of Nexus control), `cooling disabled`, or `the fan controller is busy, try again` (the curve engine did not free up within two seconds; nothing was written). |
| `cooling.releaseFan` | write | `{ channel: string }` | `{ ok, message?, error?, applied? }` | Hands the fan back to its own hardware (BIOS or device) control and drops its manual speed and curve, the same as the Cooling page's Auto button. To put fans back on a curve, apply a profile other than `off` with `cooling.applyProfile`. Errors come back as `message`: `missing channel`, `unknown fan channel`, `this channel is read-only`, `cooling disabled`, or `the fan controller is busy, try again`. |
| `profiles.list` | read | none | `{ profiles: [{ id, name }], activeId: string \\| null, switchError?: string }` | The user's settings profiles; the names are the user's own, so a Wingman render gets sample ones. `activeId` is what the service actually switched to. `switchError` is present only for the app whose own switch failed after it was acknowledged, and goes away at the next change of profile by anyone. A topic: it is pushed when preferences change, which includes a switch and a failed one. |
| `profiles.switch` | write | `{ id: string }` | `{ ok, message?, error?, applied? }` | Switches every per-profile setting at once: fans, lighting, layout and each app's `useAppData` document. A switch restarts every app that has `capabilities.appData`, the caller included, so the service sends the reply first and queues the switch for after the reply is written. The web host holds the restart back while this call is still outstanding, for at most five seconds. That is all it guarantees: the reply travels to the app as a message the host cannot see arrive, so code after `await dispatch(...)` can still be cut off. Keep anything you need in `useAppData` or `useLocalState`, not memory, and confirm the result from `profiles.list` or its topic (`activeId`, `switchError`). `ok: true` means the id exists and the switch is queued; requests that overlap run one at a time and the last one wins. Errors before the reply come back as `message`: `missing id` or `unknown profile`. |
| `devices.list` | read | none | `{ devices: [{ id, name, category, connected, firmwareVersion }] }` | Serials and warnings stay host-side. |
| `system.specs` | read | none | `{ manufacturer, model, family, serial, windowsProductKey, windowsActivated, pcName, osBuild, processor, motherboard, memory, storage, graphicsCard, monitor, soundCard, networkCard, nexusVersion }` | Contains the PC serial number and Windows product key. Show it only when the user asks for it. |
| `system.openUrl` | write | `{ url: string }` | `{ ok, message?, error?, applied? }` | Opens `https:` links whose host is in the app's own `net.fetch` list, or a plain `mailto:` address. Anything else returns `message: "url not permitted"`. Far tighter rate limit than the other actions: `message: "rate limit exceeded"`. |
| `app.installStatus` | read | none | `{ hasInstall, target, devicePresent, installed, installedVersion, latestVersion, updateAvailable, state }` | For apps with a `driver` block, which only bundled apps may have. Others get `hasInstall: false`. |
| `app.install` | write | none | `{ started: boolean, reason: string \| null }` | Starts the app's driver install. `reason` is `no-install-block`, `driver-exe-disabled` or `nexus-control-off` when `started` is false. |
| `diagnostics.supportBundle` | write | none | `{ saved: true }` | Handled by the web host, not the service: it saves the support bundle as a browser download. 30 second cooldown per app (`error: "cooldown"`), `error: "support bundle download failed"` on failure. Still needs listing in `capabilities.dispatch`. |
| `focus.state` | read | none | `{ activeId?: string, reason: string, modes: [{ id, name, icon, builtIn, trigger }] }` | The user's focus modes and the one in effect. `activeId` is absent while no mode is active. `reason` is `manual` for a mode picked by hand or `auto` for one a trigger started, and empty when none is active. `trigger` is `manual`, `game` or `obs`. The games that triggered a mode are not reported. The mode names are the user's, so a Wingman render gets sample modes. A topic: pushed when focus changes. Desktop only: an app running on a paired phone gets the rule 8 refusal (`null`). |
| `focus.setActive` | write | `{ id: string \\| null }` | `{ ok, message?, error?, applied? }` | Turns the mode with that `id` on, or focus off with `null`, the same switch as the top bar chip. While a mode is active Nexus applies its effects: holding notifications, holding background network traffic, turning panel displays off or freezing their backgrounds, as set up on the Focus page (a held network gate defers only background transfers that retry on their own, such as cloud syncs, never a request the user made). A mode picks itself too when its trigger fires, a game running or OBS streaming or recording; `focus.setActive` picks one by hand whatever its trigger. Turning off a mode that a trigger started keeps it off until the trigger stops firing. Errors come back as `message`: `id must be a mode id, or null to turn focus off` or `unknown mode`. `applied` is the id, or `off`. Desktop only: an app running on a paired phone gets the rule 8 refusal (`null`). |
| `lighting.devices` | read | none | `{ devices: [{ id, name, type, on, brightness, controlled }] }` | The cards of the Lighting page, with the user's renames. `id` is opaque: it is stable for this Nexus install and is what the two device writes take, and it is not the hardware id or serial (it means nothing on another install). `on` is whether the LEDs are on, `brightness` is 0..100 and `controlled` is false for a device the user handed back to its vendor software. The list is empty while Lighting is turned off. It lists the user's devices, so a Wingman render gets sample devices. |
| `lighting.setDevicePower` | write | `{ id: string, on: boolean }` | `{ ok, message?, error?, applied? }` | Turns one device's LEDs on or off, the same as the power switch on its Lighting card; the active layout preset records it as the card does. `id` is an `id` from `lighting.devices` and `on` must be a JSON boolean. Errors come back as `message`: `missing id`, `on must be true or false`, `lighting disabled`, `unknown device`, or `this device is not under Nexus control`. |
| `lighting.setDeviceBrightness` | write | `{ id: string, brightness: number 0..100 }` | `{ ok, message?, error?, applied? }` | Sets one device's brightness, the same as the slider on its Lighting card. `brightness` is rounded to a whole percent. Errors come back as `message`: `missing id`, `brightness must be a number from 0 to 100`, `brightness must be between 0 and 100`, `lighting disabled`, `unknown device`, or `this device is not under Nexus control`. |
| `fps.current` | read | none | `{ supported: boolean, active: boolean, fps?: number }` | The frame rate of the game in front, one decimal. `active` is false, and `fps` absent, while nothing is being measured. `supported` is false off Windows. A single read never starts the measurement: it runs while at least one app, page or overlay is subscribed to the topic, and stops when the last one leaves, so read it with `useTopic('fps.current')`, not by polling. While nothing else wants it, the topic is the only thing keeping the Windows frame trace on, which costs the system some CPU, so unmount tiles that do not need it. A Wingman render gets a sample reading. |
| `fps.sessions` | read | `{ from: number, to: number, limit?: number }` | `{ sessions: [{ id, name, startedUtcMs, endedUtcMs, avgFps }] }` | The game sessions Nexus recorded that overlap the range, the data behind the Monitoring page's fps overlay, plus the one in progress. `from` and `to` are whole milliseconds since 1970 with `to` not before `from`; `limit` is a whole number from 1 to 500 and defaults to 200. `avgFps` is the session's average. It lists the user's games, so a Wingman render gets sample sessions. Errors come back as `{ ok: false, message }`: `from and to must be whole numbers of milliseconds since 1970`, `to must not be before from`, or `limit must be a whole number from 1 to 500`. |
| `panel.pages` | read | none | `{ panels: [{ id, name, activePageId?, pages: [{ id, name }] }] }` | The user's display panels with their saved display presets, which an app calls pages (the presets of the panel's Presets menu, not the swipe pages inside a layout). `activePageId` is the loaded one and is absent when none is. The names are the user's, so a Wingman render gets sample panels. Desktop only: an app running on a paired phone gets the rule 8 refusal (`null`). |
| `panel.activatePage` | write | `{ panel: string, page: string }` | `{ ok, message?, error?, applied? }` | Loads a panel's page, the same as choosing it in the panel's Presets menu or a Stream Deck display-preset key: the panel's current look is saved into the preset it leaves first. `panel` and `page` are ids from `panel.pages`. Errors come back as `message`: `missing panel`, `missing page`, `unknown panel`, or `unknown page`. Desktop only: an app running on a paired phone gets the rule 8 refusal (`null`). |
| `streamdeck.pages` | read | none | `{ decks: [{ id, name, connected, page, pageCount }] }` | The Stream Decks Nexus knows, with the page each is showing (0-based) and how many pages it has. `id` is opaque and is what `streamdeck.setPage` takes; it is not the deck's serial. Desktop only: an app running on a paired phone gets the rule 8 refusal (`null`). The names are the user's, so a Wingman render gets a sample deck. |
| `streamdeck.setPage` | write | `{ deck: string, page: number }` | `{ ok, message?, error?, applied? }` | Moves a deck to the root of page `page` and repaints its keys, the same call as the Stream Deck page navigation. `page` is a whole number below the deck's `pageCount`; a page past the end is refused, not clamped. Desktop only: an app running on a paired phone gets the rule 8 refusal (`null`). Errors come back as `message`: `missing deck`, `page must be a whole number from 0`, `unknown deck`, or `page must be below the deck's page count (N)`. |
| `homeAssistant.entities` | read | none | `{ configured, connected, error, entities: HaEntity[] }` | The Home Assistant entities Nexus tracks, as its Home Assistant page lists them, over the connection the user set up there. `HaEntity` is `{ id, name, domain, state, on, reachable, brightnessPct, supportsBrightness, supportsColor, supportsColorTemp, rgb?, colorTempK, area, unit, deviceClass, positionPct, codeRequired, hidden }`. `domain` is one of the domains Nexus supports (lights, switches, scenes, scripts, buttons, covers, locks, fans, automations and sensors among them). `configured` is false until the user connects Home Assistant in Nexus, and `connected` is false while Nexus cannot reach it; `entities` is then empty or stale, and `error` is a fixed message, never the connection's own text. They are the user's home, so a Wingman render gets sample entities. A topic: pushed when Home Assistant reports a change. Desktop only: an app running on a paired phone gets the rule 8 refusal (`null`). |
| `homeAssistant.setEntity` | write | `{ id: string, on?: boolean, brightnessPct?: number 0..100, rgb?: [r, g, b], colorTempK?: number 1000..10000, action?: string }` | `{ ok, message?, entity? }` | Controls one entity the same way Nexus's Home Assistant page does. `id` is an entity `id` from `homeAssistant.entities`. Which fields apply depends on the domain: `on` for lights, switches, fans, input booleans and automations; `brightnessPct`, `rgb` (three whole numbers 0..255) and `colorTempK` with `on` for lights; `action` `run` for scenes, scripts and buttons; `open`, `close` or `stop` for covers; `lock` or `unlock` for locks that need no code. `entity` is the entity as Home Assistant reports it afterwards, or its last known state when the command went through but reading it back failed (`ok` is still true). The command goes over Home Assistant's REST interface with a 10 second limit, so it works while the live connection is down. The `id` is matched ignoring case. Out-of-range values are refused, not clamped. Errors come back as `message`: `missing id`, a message naming the argument that is wrong, `Home Assistant is not set up in Nexus`, `unknown entity`, `that command does not apply to a <domain>`, `this lock needs a code, which Nexus cannot supply`, or `Home Assistant did not accept the command`. Desktop only: an app running on a paired phone gets the rule 8 refusal (`null`). |
| `obs.status` | read | none | `{ connected: boolean, reason?: string, activeScene?: string, scenes: string[], recording: boolean, streaming: boolean }` | OBS through the WebSocket connection the user set up in Nexus. Asking connects on demand. `connected` is false, with `reason`, when OBS is not running or its WebSocket server is off (`offline`), when it needs a password Nexus does not have (`auth`), or on any other failure (`error`). `scenes` are scene names. Scene names are the user's, so a Wingman render gets sample scenes. |
| `obs.toggleRecording` | write | none | `{ ok, message?, status? }` | Starts recording if OBS is not recording, and stops it if it is, as the Stream Deck and Nexus's OBS card do. `status` is the `obs.status` shape after the change. When OBS cannot be reached, `ok` is false and `message` says why (`OBS is not running, or its WebSocket server is turned off`, or `OBS needs its WebSocket password, set in Nexus's OBS settings`). |
| `obs.toggleStreaming` | write | none | `{ ok, message?, status? }` | Starts the stream if OBS is not streaming, and stops it if it is. A toggle, so check `obs.status` first when the app must not stop a live stream by accident. Same result and errors as `obs.toggleRecording`. |
| `obs.setScene` | write | `{ name: string }` | `{ ok, message?, status? }` | Switches OBS's program scene to the scene called `name`, which must be one of `obs.status`'s `scenes` (matched exactly). Errors come back as `message`: `missing name`, `name must be at most 256 characters`, `unknown scene`, or the OBS-unreachable messages of `obs.toggleRecording`. |
| `system.power` | write | `{ action: "lock" \| "sleep" \| "shutdown" \| "restart" \| "logout" }` | `{ ok, message?, error?, applied? }` | The user confirms each call in a dialog in the Nexus window (rule 9). Runs the same call as the power keys of the Stream Deck and the `/system/power/*` routes: lock the screen, put the PC to sleep, shut it down, restart it, or sign the user out. Shutdown, restart and sign out end whatever the user has open, so the dialog says exactly which one the app asked for. `applied` is the action. Errors come back as `message`: `action must be lock, sleep, shutdown, restart or logout`, or `<action> failed` when the system refused. A paired phone cannot answer the dialog, so there the call does not run. |
| `system.shortcuts` | read | none | `{ shortcuts: [{ id, name }] }` | The programs the user can launch from Nexus (the app list the Stream Deck launch key picks from): the `id` `system.launchShortcut` takes and the name to show. The target path is not included. The apps installed on a PC say a lot about its owner, so a Wingman render gets sample ones. |
| `system.launchShortcut` | write | `{ id: string }` | `{ ok, message?, error?, applied? }` | The user confirms each call in a dialog in the Nexus window (rule 9). Launches one of the user's shortcuts, the same as a Stream Deck launch key and `POST /shortcuts/launch`. `id` is an `id` from `system.shortcuts`. `applied` is the id. Errors come back as `message`: `id must be a shortcut id from system.shortcuts` or `shortcut not found`. A paired phone cannot answer the dialog, so there the call does not run. |
| `system.launch` | write | `{ target: string }` | `{ ok, message?, error? }` | The user confirms each call in a dialog in the Nexus window (rule 9). Opens a local file, folder or program, or a web or Steam link, with the default handler on the user's PC, as a Stream Deck launch key with a direct target does. `target` is a full path on a local drive (a network path is refused), an `http` or `https` URL, or a Steam game link (`steam://rungameid/<number>`); anything else is refused. It is not tied to the app's `net.fetch` hosts: the user sees the exact target in the dialog and decides. At most 2048 characters. Write the target out in full: `%VARIABLES%`, a leading `{folder}` prefix, quotes and surrounding spaces are refused, so the dialog shows exactly what opens. Errors come back as `message`: `target must be a local path or an http, https or steam game URI`, `path is not local`, `path does not exist`, `uri scheme outside http, https and steam game ids`, or the system's own reason. Desktop only: an app running on a paired phone gets the rule 8 refusal (`null`). |
| `system.sendKeys` | write | `{ keys: string }` | `{ ok, message?, error?, applied? }` | The user confirms in a dialog in the Nexus window, once per app if they choose Always allow (rule 9). Presses one key, with optional modifiers, in whatever window has focus, the same as the Stream Deck hotkey key and `POST /system/input/keys`. `keys` is modifiers and one key joined by `+`, such as `Ctrl+Shift+K`, `Alt+F4`, `F13` or `Cmd+Space`; modifiers are `Ctrl`, `Shift`, `Alt` and `Meta` (also `Cmd`, `Win`, `Option`), case does not matter, and at most 64 characters. It only sends keys. It cannot read what the user types. A combination of more than one key, such as `Ctrl+A+B`, is refused. `applied` is the `keys` you sent. Errors come back as `message`: `keys must name one key with optional Ctrl, Shift, Alt or Meta, joined by +, such as Ctrl+Shift+K`, or the system's own reason (`no interactive user session`). Desktop only: an app running on a paired phone gets the rule 8 refusal (`null`). |
| `system.sendText` | write | `{ text: string }` | `{ ok, message?, error? }` | The user confirms in a dialog in the Nexus window, once per app if they choose Always allow (rule 9). Types text into the window that has focus, the same as the Stream Deck text key and `POST /system/input/text`: it puts the text on the clipboard and pastes it, so the clipboard holds the text afterwards. 1 to 1000 characters. The dialog shows the whole text. Control characters other than line breaks and tabs, and invisible formatting characters (zero width, direction controls, line and paragraph separators), are refused. Errors come back as `message`: `text must be 1 to 1000 characters`, `text must not hold control characters or invisible formatting characters`, `clipboard unavailable`, or the system's own reason. Desktop only: an app running on a paired phone gets the rule 8 refusal (`null`). |
| `notify.show` | write | `{ title: string, body?: string }` | `{ ok, message?, error? }` | Shows the user a notification from the app, the same toast or banner Nexus uses for its own alerts. Nexus starts the title with the word `App` and then the app's name (`App <app name>: <title>`), with the name cleaned of invisible characters and cut to 40 characters, so a notice is never mistaken for Nexus's. While a focus mode that holds notifications is on, or first-run setup is open, the notice is held and shown afterwards, in order, like Nexus's own. It does not need a confirmation, but an app gets 3 a minute: more come back with `message: "rate limit exceeded"`. `title` is 1 to 80 characters, `body` at most 300, with no control characters other than a line break in the body and no invisible formatting characters. It has no click action. Errors come back as `message`: a message naming the title or body that is wrong, or `rate limit exceeded`. Desktop only: an app running on a paired phone gets the rule 8 refusal (`null`). |
| `nexus.open` | write | `{ place: string, with?: object }` | `{ ok, place?, with?, message? }` | Opens a page of Nexus in the window the app runs in, optionally framed on what the user is looking at. `place` is `lighting`, `lighting.studio`, `cooling`, `monitoring`, `diagnostics`, `frames`, `profiles`, `screentime`, `devices`, `settings` or `settings.wingman`; anything else returns `message: "unknown place"` and opens nothing. `with` is optional and takes only these keys, each a string (a number is accepted for text): `monitoring` takes `metric` (`cpu`, `gpu`, `memory`, `storage` or `network`), `range` (`90m`, `24h`, `7d` or `2w`, up to 142 weeks, back from now), `from` and `to` (local ISO times without an offset, or with one, used when there is no `range`; `from` alone runs to now) and `app` (an app name exactly as the Monitoring process list shows it, which the page then selects); `diagnostics` takes `section` (`summary`, `thermals`, `storage`, `memory` or `system`); `cooling` takes `fan` (a fan channel `id` from `cooling.state`); `frames` takes `game` (a game key from `fps.sessions`); `screentime` takes `section` (`day`, `week`, `month` or `app`); `settings` takes `section` (`general`, `appearance`, `lighting-cooling`, `monitoring`, `hotkeys`, `privacy` or `wingman`). Other keys, bad values and values over 120 characters are dropped, never an error: the page still opens. `result.place` and `result.with` are what Nexus kept. The call must follow the user's own press, pick or change on that app (its menus, popovers and prompts included) within 5 seconds, so an app cannot open a page on its own, and a preview or an app that has closed cannot use it: those answer `error` and open nothing. Where no Nexus window is mounted to open the page (a display panel, for example) the result is `{ ok: false, message: "there is no Nexus window to open it in" }`. It does not need a confirmation, but an app gets 6 a minute: more come back with `message: "rate limit exceeded"`. It only moves the Nexus window, it changes nothing. Desktop only: an app running on a paired phone gets the rule 8 refusal (`null`). |
<!-- /gen:actions -->

## Example

```tsx
const dispatch = useDispatch();
const dim = async () => {
  const res = (await dispatch('displays.setBrightness', { id: displayId, value: Math.round(30) })) as { ok: boolean; result: unknown } | null;
  if (!res?.ok || res.result === null) console.error('brightness not set');
};
const { data } = useHostAction<{ displays: { id: string; name: string }[] }>('displays.list', { refreshMs: 10000 });
```

The manifest for this example needs `"capabilities": { "dispatch": ["displays.list", "displays.setBrightness"] }`.

---

# Sensors

`useSensor(id)` streams one sensor reading into an app, and `useSensors(glob)` returns every matching reading as a list (temperatures, loads, clocks, fan speeds, power, network and process figures).

Rules:

1. Grant sensors with `capabilities["sensors.read"]`, an array of glob patterns such as `["cpu.*", "gpu.*"]`. A reading is delivered only when its id matches a granted pattern. With no matching grant, `useSensor` stays `undefined` and no error is raised.
2. `useSensor` returns the reading object, never a number:

   ```ts
   { id, name, type, units, value, formatted, parentId, parentName, timestamp }
   ```

   Use `reading.value` for math and `reading.formatted` for display. It is `undefined` until the first reading arrives.
3. A sensor id is the monitoring sensor id normalised, prefixed with its family. The family is one of `cpu`, `gpu`, `memory`, `motherboard`, `storage`, `network` or `process`. Normalising lowercases the id, strips leading `/` and `.`, turns each run of `/`, `\`, `:` and whitespace into a dot, replaces any other character outside letters, digits, `.`, `-` and `_` with `-`, and collapses repeated dots. So a hardware path like `/intelcpu/0/temperature/0` on the CPU becomes `cpu.intelcpu.0.temperature.0`. The exact ids differ per machine and per hardware: do not hard-code one.
4. Fan speeds are ordinary readings with `type` `Fan` and `units` `RPM`, under the family of the component that reports them: usually `motherboard.*`, and `gpu.*` for a graphics card's own fan. They have no family of their own, so grant `motherboard.*` or `gpu.*` and filter on `reading.type === 'Fan'`. FPS is not a sensor; it is not available.
   - `network`: per adapter `network.<adapter>.down` and `network.<adapter>.up`, plus `network.total.down` and `network.total.up`. `<adapter>` is the adapter name lowercased with each run of other characters turned into `-`. `units` is `B/s`, `value` is bytes per second, and `formatted` is a readable rate such as `2.0 MB/s`. There is no link up or down state; an idle adapter reads `0`.
   - `process`: the 10 busiest processes by CPU, ranked, as `process.1.cpu` and `process.1.memory` through `process.10.cpu` and `process.10.memory`, plus `process.total.cpu` and `process.total.memory`. The process name is `parentName` (instances of one name are summed). The ranks move as processes change, so an id is a position, not a process. `cpu` is a percent, `memory` is MB, and the totals are percents. Process names are local machine data: grant `process.*` only when the app needs them.
5. The `id` argument is also matched as a glob (`*` matches any run of characters). `useSensor('cpu.*.temperature.*')` matches every CPU temperature and returns whichever matching reading arrived last, which can flip between sensors. To show one sensor, pin the first id that matched: keep `reading.id` in `useLocalState` and pass that exact id from then on. `hello-sensor` in [Examples](examples.md) does this.
6. `value` is `0` when a sensor reports no numeric value; read `formatted` for its text.
7. `useSensors(glob)` returns the readings matching the glob (and a `sensors.read` grant) as an array sorted by `id`, each `{ id, name, type, units, value, formatted, parentId, parentName, timestamp }`. It is `[]` until the first frame arrives or when nothing matches, and a sensor that stops reporting drops out of the list. Use it to list what is on a machine or to render a row per match:

   ```tsx
   const temps = useSensors('cpu.*.temperature.*') as SensorReading[];
   ```

8. Let the user choose the sensor with a `settings` entry of `type: "sensor"` and read it with `useSettings()`. The setting is a picker listing every reading the app's `sensors.read` globs allow, narrowed by the setting's `filter` glob (for example `cpu.*.temperature.*`). The stored value is the sensor id string. A `default` can be an id or a glob; a stored value that is not currently reported still shows as itself. When nothing is allowed the picker reads "No sensors available".

Complete example: `hello-sensor` in [Examples](examples.md).

Typing the reading:

```tsx
interface Reading { id: string; value: number; formatted: string; units: string; name: string }
const reading = useSensor('cpu.*.temperature.*') as Reading | undefined;
const text = reading ? reading.formatted : '...';
```

---

# Canvas renderers

`Canvas` shows a GPU canvas drawn by a renderer module that the app ships. Use it for visuals the component set cannot express: shaders, particle effects, 3D, game scenes.

Rules:

1. The widget owns state and layout. The renderer only draws. Nexus carries no graphics engine: bring your own WebGL code (three.js or hand-written) bundled into `renderer.mjs`.
2. Write the renderer in `renderer.ts` next to `index.tsx`, and import `defineRenderer` from `@hello-nexus/sdk/renderer`. `nexus-app build` bundles it, with everything inlined, into `renderer.mjs`.
3. List the built file in the manifest: `"renderers": ["renderer.mjs"]`. `nexus-app validate` checks it.
4. The widget passes JSON-serializable `props` to the renderer. The renderer gets them in `ctx.props` and again in `onProps` on every change.
5. WebGL only. There is no WebGPU. The renderer worker has `OffscreenCanvas`, WebGL, `createImageBitmap`, `WebAssembly` and `requestAnimationFrame`.
6. The renderer has no network, except `https` GET requests to hosts listed in `capabilities["net.fetch"]` and `blob:` or `data:` URLs.
7. Load bundle files with `ctx.readAsset(path)`. It serves only `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.ico`, `.svg`, `.nxpack` and `.key` files. A `.json`, `.glb` or `.bin` is refused: ship such data inside a `.nxpack` or an image type.
8. Call `ctx.ready()` once the first frame is drawn. The host then reveals the canvas.
9. A hidden renderer gets no frames. Redraw inside `onResize` as well as `onFrame`.
10. `onFrame` runs at most 60 times a second, and at the panel's refresh rate or a streamed panel's frame rate when lower. `dt` is in seconds, capped, and spans skipped ticks.
11. Handle WebGL context loss yourself.
12. On a worker fault the host restarts the renderer once, then shows a load error.
13. `share` lets several mounts of the same renderer (tile and immersive view) share one worker and canvas. Omit it for one renderer per mount.
14. `interactive` forwards pointer and wheel input, only while this mount holds the canvas.

The renderer context:

```ts
interface RendererContext {
  canvas: OffscreenCanvas;
  size: { width: number; height: number; pixelRatio: number };   // CSS px
  props: Record<string, unknown>;
  readAsset(path: string): Promise<ArrayBuffer>;
  post(data: unknown): void;                                      // to the widget's onMessage
  onProps(cb: (props: Record<string, unknown>) => void): void;
  onResize(cb: (size: { width: number; height: number; pixelRatio: number }) => void): void;
  onPointer(cb: (e: CanvasPointerEvent) => void): void;
  onFrame(cb: (dt: number, now: number) => void): void;
  onVisibility(cb: (visible: boolean) => void): void;
  ready(): void;
}
interface CanvasPointerEvent {
  type: 'down' | 'move' | 'up' | 'cancel' | 'wheel';
  pointerId: number; pointerType: string;
  x: number; y: number;           // canvas-relative CSS px
  buttons: number; deltaY?: number; deltaMode?: number;
}
```

A rejected or refused network request inside the renderer rejects with a `TypeError`, and an aborted request rejects with `AbortError`.

Complete example: `hello-canvas` in [Examples](examples.md).

---

# Developer mode and side-loading

Status: **coming in Nexus (the next release after the current one).** The service work is in progress. This page describes the planned behavior so apps and tools can be written against it. Until it ships, see "Today" at the end.

## Planned behavior

Rules:

1. Side-loading is off by default. Without Developer mode, Nexus loads only apps bundled with Nexus and Marketplace installs that carry a valid store receipt.
2. A **Developer mode** switch in Settings turns side-loading on. Turning it on shows one plain warning: apps from outside the Marketplace can use the permissions they declare.
3. Each source of apps has its own folder under the Nexus data folder (`%ProgramData%\Nexus` on Windows, `~/Library/Application Support/Nexus` on macOS):

   | Folder | Holds |
   | --- | --- |
   | `apps` | Marketplace installs only |
   | `apps-local` | side-loaded apps, read only while Developer mode is on |
   | `apps-wingman` | widgets written by the Wingman assistant |

4. Copying an app into `apps-local` needs administrator rights on Windows, like the other app folders. There is no install route in the service.
5. An id that collides with a bundled, Marketplace or Wingman app is refused.
6. The first load of a side-loaded app, and any later capability change, shows the same capability consent dialog the Marketplace uses.
7. Hot reload: while Developer mode is on, Nexus watches side-loaded app folders. A saved change rescans the folder and the dashboard re-mounts the app, with no version bump and no restart.
8. A widget that fails to load or throws shows its error and line on the tile. Today the tile goes blank.
9. Side-loaded and Wingman apps must not call Nexus cloud services, and Nexus will refuse them (`*.hellonexus.com` and every Nexus API or relay host) through `useFetch`, `request`, `system.openUrl` or Canvas `fetch`. Those are for first-party apps only.
10. On upgrade, each app already in `apps` is checked against the Marketplace's signed release. Matches stay and keep their data. The rest move to `apps-local` with their data, and a Settings notice says how many were moved and that Developer mode brings them back.

## Planned CLI

```sh
nexus-app install [dir]           # copy a built app into apps-local (an elevated shell on Windows)
nexus-app dev --install [dir]     # build on every save, then copy into apps-local
```

`nexus-app install` is not in the CLI yet. `nexus-app dev` (rebuild `widget.mjs` on save) exists today.

## Today (before Developer mode ships)

Side-loading works by copying the app folder into the `apps` folder of the Nexus data folder and restarting Nexus. See [Quick start](quick-start.md), step 5. The folder name must equal `manifest.id`. Apps copied there are not gated: when Developer mode ships, they are checked against the Marketplace and moved to `apps-local` as described in rule 10.

---

# Iterating and debugging

## The loop

1. Edit `index.tsx` (Path A) or `widget.mjs` (Path B).
2. Path A: `nexus-app dev .` rebuilds `widget.mjs` on every save, unminified. Or run `nexus-app build . --dev --sourcemap` once.
3. Copy the folder into the Nexus apps folder (see [Quick start](quick-start.md) and [Developer mode](developer-mode.md)).
4. Reload the panel or restart Nexus. Hot reload is coming in Nexus; today a changed `widget.mjs` needs a reload of the panel that shows it.
5. Run `nexus-app validate .` before copying. It catches manifest mistakes the host would skip silently.

## The app does not appear

Nexus skips an app folder without any message when one of these is true. Check them in order:

1. The folder has no `manifest.json`.
2. `manifest.json` does not parse, or is unreadable. The service logs `[widgets] skipping <dir>: <exception>`.
3. `manifest.id` is not a valid app id.
4. The folder name is not exactly `manifest.id`.
5. `manifest.schema` is not `nexus.app/1`.
6. `manifest.runtime` is not `sdk`.
7. The folder has no `widget.mjs`.
8. Another app with the same id exists in a higher-precedence root. The first one found wins: user apps shadow bundled apps.

## The tile is blank

| Cause | How to tell | Fix |
| --- | --- | --- |
| `mount(App)` was never called | no error anywhere, empty tile | call `mount(App)` at the top level |
| `widget.mjs` threw while loading | an error in the browser console, tagged with the app id | fix the error; a hand-written module must have no `import` |
| An element Nexus does not know | tile renders without that element | check the component name against [Components](components.md) |
| A misspelled component | `Minified React error #130` in the console | see [Gotchas](gotchas.md) |
| A render error in your code | the tile shows a small fallback and the console has an error tagged with the app id | fix the component; a render error is contained to the tile |
| The worker stopped responding | the host restarts it; repeated misses are reported | remove busy loops; the host pings the worker and restarts it when pings go unanswered |

## Where to look

- The browser console of the page that shows the app. A worker error is logged there as `[sdk:<app id>] worker error ...`.
- Messages the SDK runtime logs start with `[sdk]`. For example `[sdk] no UI port handed to the worker; cannot render` means the module ran outside the Nexus host.
- The service log lists apps it skipped: `[widgets] skipping <dir>: ...`, and `[apps] <id> declares a driver block but is not a bundled app; ignoring it.`

## Previewing without hardware

`usePreview()` is true in the catalog preview, where host I/O is stubbed. Render sample data there so the tile looks right without live sensors or network.

---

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

---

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
  "min_nexus_version": "3.1.11",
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
  "min_nexus_version": "3.1.11",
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
  "min_nexus_version": "3.1.11",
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
  "min_nexus_version": "3.1.11",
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

---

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
// No imports: a worker has no import map, so everything comes from the host runtime. No JSX.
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

---

# Authoring for AI agents

This page is the fastest correct path for an AI agent that creates a Nexus app, whether it is Wingman or an agent a user runs. It assumes nothing else has been read. Everything it points at is generated from the SDK source, so it matches the Nexus version the SDK was built from.

## The fastest correct path

1. Pick the closest recipe from the table at the end of this page, or from [Recipes](recipes.md). Do not start from an empty file.
2. Copy its folder, and set `id` and `name` in `manifest.json`. A hand-written one-file widget (Path B) is the path for an agent with no toolchain; everything else uses Path A. See [Authoring paths](authoring-paths.md).
3. Adapt the code. Take every component, prop, enum value, icon name, action and capability from [`catalog.json`](../catalog.json), never from memory.
4. Run `nexus-app validate <dir> --json` and read `diagnostics`. Each entry has a `code`, a `message`, usually a concrete `fix`, and a `file`, `line` and `column`. Apply the fixes, run it again, and stop when `ok` is `true`.
5. For Path A, run `nexus-app build <dir>` to produce `widget.mjs`. A Path B module is already the shipped file.

Validation is static. It reads literal values only: a prop set from a variable is not checked, so keep the values that matter literal.

## Read the catalog, do not guess

`sdk/docs/catalog.json` (`@hello-nexus/sdk/catalog.json` in the npm package) is one JSON document. A name that is not in it does not exist. Its top-level keys:

| Key | What it holds |
| --- | --- |
| `components` | Every component: `name`, host `element`, `category`, one-line `purpose`, `takesChildren`, `props`, `events` and one minimal `example`. Add a new component to `ui.tsx` and it appears here by itself. |
| `components[].props[]` | `name`, `type`, `kind`, `required`, and when they apply `values` (the allowed strings of an enum), `default`, `limits`, `iconName`, `item` and `fields` (the shape of array and object props) and `since`. |
| `components[].events[]` | The handler `prop` (for example `onPress`), its `payload` type and the host event it listens to. |
| `tones`, `icons` | The tone tokens and the icon names every `icon` prop takes. |
| `hooks` | Every export of `@hello-nexus/sdk` with its signature and the capability it `requires`. |
| `dispatchActions`, `topics` | Every host action with `kind` (`read` or `write`), `args`, `result` and `requiredGrant`, and the two push topics. |
| `sensors` | The sensor id families and how grants match. |
| `manifest` | Fields, capability keys, surfaces, sizes and setting types. |
| `limits` | The ranges and counts the host clamps. |
| `versioning`, `since` | The Nexus version a newer component, prop or hook first ships in. |
| `recipes[].packagePath` | Where a recipe sits in the npm package (`recipes/<name>`); `repoPath` is its place in the nexus-web repository. |
| `recipes` | The recipe folders and when to use each. |

A `kind` is one of `enum` (pick from `values`), `string`, `number`, `boolean`, `color` (a tone token or a `#rgb` or `#rrggbb` hex string), `tone` (tokens only, used by `Button`), `array`, `tuple`, `object`, `node` (children), `union` (any of `of`) or `any`.

## The mistakes agents make most

The validator catches each of these and names the fix. The `code` is what you will see in the JSON.

| Mistake | Code | Fix |
| --- | --- | --- |
| A component or prop that does not exist (`Gaug`, `onClick`) | `unknown-component`, `unknown-prop` | Use the name the message suggests. A handler is `onPress`, and `Input` uses `onValueChange`. |
| `style`, `className` or a raw `<div>` | `unknown-prop`, `raw-dom` | There is no DOM and no CSS. Use `Stack`, `Text` and the `gap`, `padding`, `align`, `tone` props. |
| A value outside an enum (`direction="sideways"`) or a named color | `bad-enum`, `bad-color` | Use one of the listed values. A color is a tone token or `#rrggbb`. |
| A string where a number or boolean goes (`gap="4"`) | `bad-type` | Write `gap={4}`. |
| A function for a prop that is data (`Slider format={fn}`) | `function-prop` | A function cannot cross to the host. Use the closed value, for example `format="percent"`. |
| An icon name that is not in the list (`Home`) | `unknown-icon` | Icon names are lowercase and come from `icons`. |
| A hook or action without its capability | `missing-capability`, `missing-grant` | Add the entry to `manifest.capabilities`, exactly as the fix writes it. |
| A URL in `net.fetch` | `bad-net-host` | `net.fetch` holds bare host names (`api.example.com`). |
| Calling a Nexus cloud host | `cloud-host` | Only first-party Marketplace apps may reach `hellonexus.com` or its subdomains; the service blocks every other app. It is an error for an id under `local.` (side-loaded and Wingman apps) and a warning otherwise. Use a third-party API with the user's own token. |
| `fetch`, `localStorage` or `document` | `sandbox-global` | They do not exist in the worker. Use `useFetch`, `useLocalState` and the components. |
| No `mount(App)` | `no-mount` | Call `mount` once at the top level. A tile with no `mount` is blank and silent. |
| `import` or `export` in a hand-written module | `no-imports`, `no-exports` | Read `React`, `UI` and `SDK` from `globalThis.__nexusRuntime`. |
| A newer component with no `min_nexus_version` | `missing-min-version`, `min-version-too-low` | Set the version the message gives (a `-0` suffix admits that release's betas). Older hosts render nothing for it. A use inside a `typeof x === 'function'` guard does not need the floor. |
| An unknown sensor family or a made-up action | `unknown-sensor-family`, `unknown-action` | Use a family and an action from the catalog. |

Two traps the validator cannot see because they are about values at run time: `useSensor` returns an object (`reading?.value`, `reading?.formatted`), not a number, and `useSettings()` is read only. See [Gotchas](gotchas.md).

## Validator reference

```sh
nexus-app validate [dir] [--json]
```

| Exit code | Meaning |
| --- | --- |
| 0 | No errors. Warnings may be present. |
| 1 | One or more errors. |
| 2 | The folder could not be read, or the command or an option was misused (an unknown command exits 2 as well). |
| 3 | The validator failed internally. The message asks you to report it; the result is not a verdict on the app. |

Plain output prints `error: <message> (<file>:<line>:<column>) [<code>]` or `warn: ...`, each followed by an indented `fix:` line. With `--json` the only thing on stdout is one document:

```json
{
  "ok": false,
  "dir": "my-app",
  "errors": 1,
  "warnings": 0,
  "sourceChecked": true,
  "diagnostics": [
    {
      "severity": "error",
      "code": "unknown-component",
      "message": "unknown component `Gaug`",
      "fix": "did you mean `Gauge`?",
      "file": "index.tsx",
      "line": 2,
      "column": 17
    }
  ]
}
```

Source checks need the `typescript` package (version 5 or 6), found next to the CLI or in the app folder. Without it the manifest is still checked, `sourceChecked` is `false` and one `source-skipped` warning says so.

## Recipes

<!-- gen:recipe-table -->
| Recipe | Path | Use it when |
| --- | --- | --- |
| `app-launcher` | A | Use it to launch the user's programs from a tile: system.shortcuts lists the programs Nexus can launch (the list the Stream Deck launch key picks from) and system.launchShortcut starts one by its id. Launching needs the user's yes in a dialog in the Nexus window each time, naming your app and the program, so the call waits for the answer and a no comes back as `{ ok: false, error: "declined by the user" }`. Check `res.ok` before assuming it ran. system.launch opens a file, folder or link by path instead, on the PC itself only. |
| `app-mixer` | A | Use it for a per-app volume mixer and output picker: audio.mixer lists the apps playing sound (the topic of the same name pushes changes), audio.setAppVolume and audio.setAppMute change one app, and audio.devices with audio.setDefaultOutput switch where sound plays. |
| `brightness-control` | A | Two sliders and a picker: the master lighting brightness, and the brightness of one display or panel chosen from `displays.list`, which lists monitors and the panels with a settable backlight (cooler LCDs, Tryx Panorama, the Q-series panel). Each slider shows the move at once (`onInput`) and commits once on release (`onChange`). The display slider also sends each drag step with `live: true`: Nexus sends the steps of one display one at a time, at most ten per second, keeps only the newest, and sends the committing call after them, so a late step never overrides the commit; only a streamed panel acts on a step (a preview), every other target waits for the commit. A level the user set shows only while the host still reports the value it had when that drag began, and is dropped once the host reports another value, so a change made elsewhere shows through and an old value cannot come back. A failed call returns a result with `ok: false` or `status: "failed"` and the reason, and the slider shows the host value again. Every action it calls is listed in `capabilities.dispatch`. |
| `calendar-widget` | A | Use it when the user picks days. `Calendar` is the always-visible month grid and `DatePicker` is the compact field that opens the same grid in a popup kept inside the tile. Both speak `YYYY-MM-DD` strings in local time, follow the user's date format and show a pick at once. Use `min` and `max` to disable days. |
| `cpu-heat-alert` | A | Use it to tell the user something happened while they are in another window: notify.show shows a native notification with a title and an optional body, the same toast or banner Nexus uses for its own alerts, with your app's name in front of the title. A focus mode that holds notifications holds it too and shows it afterwards. An app gets 3 notifications a minute, so notify on a change, not on every reading; this one fires once when the CPU temperature crosses a limit and again only after it drops back below. It needs no confirmation and is desktop only. |
| `device-lights` | A | Use it for per-device lighting controls: lighting.devices lists the cards of the Lighting page with opaque per-install ids, and lighting.setDevicePower and lighting.setDeviceBrightness change one card. The same ids target lighting.setColor and lighting.setEffect through their devices argument, for example a keyboard-only effect gallery, and lighting.setEffect with followGlobal returns those devices to the global mode. The ids are not hardware ids, so keep them out of anything you export. |
| `device-list` | A | Use it for a list of records that can run long: `Tabs` filter, `InfoRows` show label and value rows, and `Pager` pages through them (it renders nothing for a single page). The page number is clamped on every render because the data can shrink while you are on a later page. `InfoRows`, `Tabs` and `Pager` are newer components, so the manifest sets `min_nexus_version`. |
| `fan-control` | A | Use it for fan control: cooling.profiles and cooling.presets list what the user saved, cooling.applyProfile and cooling.applyPreset switch them, cooling.setFanSpeed holds one fan at a speed and cooling.releaseFan gives it back to automatic control. The speed that landed comes back in the result, because the CPU thermal guard, when it is on, still overrides a manual speed. |
| `focus-modes` | A | Use it for a focus switch: focus.state lists the user's focus modes and the active one (the topic of the same name pushes changes) and focus.setActive turns one on, or focus off with a null id. Turning a mode on applies its effects, such as holding notifications and background network traffic. |
| `fps-meter` | A | Use it for a frame rate readout: fps.current is a topic that makes Nexus measure only while it is subscribed (the Windows frame trace starts with the first subscriber and stops with the last), and fps.sessions lists recorded game sessions in a time range. Unmount the tile when you do not need it, because it is the one topic that costs the system something. |
| `hand-written-sensor` | B | Use it when you write the module by hand with no toolchain, which is the path an AI agent takes to produce a widget in one file. There are no `import` or `export` statements and no JSX: read `React`, `UI` and `SDK` from `globalThis.__nexusRuntime`, build elements with `createElement`, and call `mount(App)` once. The manifest is the same as for a built app. |
| `history-chart` | A | Use it for a metric the user wants to look back over. Samples carry their own time, so `Chart` runs in axis mode with real time on x and the host formats it by the user's clock setting. A `Brush` under the chart picks the visible window: it follows the user at once and `onChange` fires once on release, which is when the app stores the window. For a plain sparkline of recent values, use the sensor-chart recipe. |
| `home-assistant-controls` | A | Use it for Home Assistant controls over the connection the user set up in Nexus: homeAssistant.entities lists the entities (the topic of the same name pushes changes) and homeAssistant.setEntity controls one with the commands its domain takes. Show a setup message when configured is false, and a retry message when connected is false. |
| `lighting-color` | A | Use it for a control that sets the lights to one exact color: lighting.setColor takes a hex string and the lights show those exact red, green and blue values, not just the hue. Pass devices (ids from lighting.devices) to color only those devices and leave the rest on the global mode. |
| `lighting-effects` | A | Use it to start a lighting effect and tune its values, or switch saved lighting presets: lighting.effects lists every effect key with its display name and parameter ranges, lighting.setEffect starts one by key (pass devices to start it on only those devices, for example a keyboard-only effect gallery, or followGlobal to return them to the global mode), and lighting.presets with lighting.applyPreset handle presets. |
| `live-state-topics` | A | Use it when a widget should follow lighting, cooling or volume as they change instead of polling. Each topic is the read action of the same name, so the grant is the action's own. |
| `media-art-seek` | A | Use it to show the current song's album art and let the user seek: media.nowPlaying carries the art as a data URL that ui-image draws directly, and media.seek takes an absolute position in milliseconds. |
| `notes-markdown` | A | Use it for text the user writes or a feed supplies. `Markdown` renders paragraphs, lists, emphasis, code and https links in the host, with no HTML path. The title is edited through `PromptDialog`, which the user can always dismiss, and an emoji button shows `Popover` with the trigger as a prop and `EmojiPicker` as its content. Keeping the title apart from the body means a confirmed prompt can never overwrite the text. |
| `now-playing` | A | Use it for anything driven by the current media session. `useTopic('media.nowPlaying')` is the push source, and a `typeof useTopic === 'function'` guard falls back to `useHostAction` polling so the app also runs on a Nexus older than the topic. Both reads and the `media.transport` write need their names in `capabilities.dispatch`. The result is `null` when nothing plays, so render an empty state for it. Frames arrive on player events, not every second, so the app advances the position locally from the frame's arrival time while playing. |
| `obs-remote` | A | Use it for an OBS remote over the WebSocket connection the user set up in Nexus: obs.status reports the connection, scenes and what is recording or streaming, obs.toggleRecording and obs.toggleStreaming flip those (a toggle, so read the state first when a stop would be costly), and obs.setScene switches scene. When OBS is closed or needs a password, connected is false with a reason. |
| `page-switcher` | A | Use it to switch what a display or a Stream Deck shows: panel.pages lists each display panel's saved presets (its pages) and panel.activatePage loads one, and streamdeck.pages and streamdeck.setPage read and move a deck's page. All four are desktop only: on a paired phone the service refuses them and the call returns null. A page past the end is refused rather than clamped. |
| `pc-controls` | A | Use it for PC buttons: system.power locks, sleeps, shuts down, restarts or signs the user out, and system.sendKeys presses a key combination in the window that has focus (`Ctrl+Shift+M`, `F13`). Each call needs the user's yes in a dialog in the Nexus window, naming your app and the exact action, so a button can pause for as long as the user takes and a no comes back as `{ ok: false, error: "declined by the user" }`. Nexus does not ask the same app again for 30 seconds after a no. system.sendKeys only sends keys; it cannot read what the user types. It is desktop only. |
| `profile-switcher` | A | Use it to switch settings profiles: profiles.list reads them and profiles.switch changes every per-profile setting at once. The service answers first and switches after the reply, and apps that keep profile data restart; keep nothing you need only in memory. |
| `sensor-chart` | A | Use it for anything plotted over time. The app samples a sensor on a `useTick` interval, keeps a fixed-length history in `useLocalState`, and hands the numbers to `Chart` as one area series with a fixed `min` and `max` so the scale does not jump. For one bare line with no axes, use `Sparkline` instead. |
| `settings-driven` | A | Use it when the user should configure the tile. It declares one setting of every common type in the manifest (`sensor` picker with a `filter`, `select`, `number` with `min` and `max`, `color`, `boolean`), always with a `default`, and reads them live with `useSettings`. The `sensor` picker only lists readings the `sensors.read` globs allow, so grant a family wide enough for it. A `color` setting is a hex string, which the `tone` prop accepts directly. |
| `status-panel` | A | Use it for a panel of things the user can see and switch: services, devices, jobs. `StatusRow` is one monitored thing with a chip, a note and an optional `toggle` that flips at once; `SettingRow` puts a control (`Stepper`, `Select`, `Toggle`) beside its label the way native settings pages do. The app stores each change in `useLocalState`, and a switch the app refuses reverts by itself after the wait in the Limits table. |
| `system-monitor` | A | Use it for a read-only dashboard tile that shows several hardware sensors at once. It reads whole families with `useSensors('cpu.*')` and picks readings by `type` and `name`, because exact sensor ids differ per machine, and it lays out from `useSize()` so one component fits every size in the manifest. Start here for any monitoring widget, and swap the `Ring`, `Gauge` and `Stat` for what you need. |
| `volume-mixer` | A | Use it for speaker and microphone controls: audio.volume and audio.mic read level and mute, audio.setMute and audio.setMicMute switch them, and media.setVolume sets the speaker level. |
| `world-clock` | A | Use it for anything time based. `useTick(ms)` re-renders on an interval (pick the slowest interval the display needs), `Intl.DateTimeFormat` does the zone math without a library, and the list of zones is a manifest `text` setting the user edits. It also shows the two-surface form: `mount({ cell, page })` with `"page": true`, where the page hosts the native `WorldClock` map. |
<!-- /gen:recipe-table -->

---

# Publishing to the Marketplace

Not open yet. Publishing apps to the Nexus Marketplace is limited to Nexus's own apps. There is no public submission process, and this guide does not describe one.

What exists today:

- Marketplace apps are signed by Nexus and verified when installed. The signature is checked against a key built into Nexus, and an update that adds a capability waits for the user's approval.
- You can run your own apps on your own machine by side-loading. See [Developer mode](developer-mode.md) and [Quick start](quick-start.md).

When submissions open, this page will describe the review requirements and the release process.
