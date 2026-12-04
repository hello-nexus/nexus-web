# Nexus app developer guide (full text)

> **Work in progress.** This guide matches SDK `@hello-nexus/sdk` 0.8.0 (preview, SDK protocol 2). Sections marked "coming in Nexus" describe planned behavior that has not shipped yet.

This is the whole guide in one page, generated from sdk/docs/guide by sdk/scripts/gen-reference.mjs. Pages are separated by horizontal rules.

---

# Nexus app developer guide

<!-- gen:banner -->
> **Work in progress.** This guide matches SDK `@hello-nexus/sdk` 0.8.0 (preview, SDK protocol 2). Sections marked "coming in Nexus" describe planned behavior that has not shipped yet.
<!-- /gen:banner -->

This guide is written for AI coding agents first and for people second. Every rule is stated as a rule, every example is complete and was built and validated by the test suite, and every error message is quoted exactly. The same text is available as one page in `llms-full.md`.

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
nexus-app validate my-app     # check manifest.json and index.tsx against nexus.app/1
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

`build` prints `built <dir>/widget.mjs (<size> KB)`. `validate` prints `ok: <dir> validates`, plus `warn:` lines for anything suspicious, or `error:` lines and exit code 1 (see [Manifest](manifest.md) for the checks).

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

Errors exit with code 1:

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

#### `ChartSeriesInput`

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `values` | `number[]` | yes |  |
| `tone` | `UiColor` | no |  |
| `area` | `boolean` | no |  |
| `x` | `number[]` | no | Axis mode: the time of each value, in epoch milliseconds. Without it the index is the x. |
| `name` | `string` | no | Axis mode: the legend and tooltip name. |
| `mode` | `'line' \| 'bar'` | no | Axis mode: draw this series as `line` or `bar`; overrides the chart `mode`. |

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
| `Brush` `silhouette` | 200 points |
| `Chart` (axis mode) `height` | 40 to 600 pixels (160 by default) |
| `Brush` `height` | 24 to 120 pixels |
| `StatusRow` `toggle`, `Calendar` `selected` and `month`, `Brush` `range`, `ChipGroup` `multiple` | a change you do not apply reverts after 2000 milliseconds |
| `Brush` `onInput` | at most one event per 100 milliseconds while dragging |
| `Markdown` `value` | 20000 characters, 200 blocks, 300 list items |
| `Markdown` links | `https:` only, at most 2048 characters; anything else shows its label as plain text |
| `PromptDialog` `maxLength` | 1 to 200 characters |
| `Animate` `delay` | 0 to 2000 milliseconds |
| `Animate` `duration` | `fast` 150, `normal` 250, `slow` 400 milliseconds |
| `Sprite`, `Manipulable` `glide` | `fast` 80, `normal` 140, `slow` 240 milliseconds |

Components and props added in the last two rounds (`Checkbox`, `Avatar`, `Stat`, `InfoRows`, `Pager`, `Swatches`, `InfoTip`, `Notice`, `Tabs`, `SettingRow`, `StatusRow`, `Calendar`, `Brush`, `PromptDialog`, `Markdown`, `Animate`, the axis mode and bars of `Chart`, and the new props on existing components) do not exist in an older Nexus host: the runtime it loads lacks them, so they render nothing. An app that uses them should set `min_nexus_version` in its manifest to the first release that has them.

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
6. `useFetch` refreshes at most every 30 seconds. `useHostAction` polls at most every 2 seconds and defaults to 5 seconds. For `media.nowPlaying` and `displays.list`, `useTopic` pushes instead of polling.
7. `useSensor` returns the reading object, not a number. See [Sensors](sensors.md).
8. `useHostAction(action)` returns `{ data, loading }` where `data` is the action's `result`, not the `{ ok, result }` envelope. `useDispatch()` returns the envelope, or `null` when the call failed (any non-2xx status). Use `res?.ok`.
9. `useTopic(name)` returns `{ data, error, loading }`. `name` is the dispatch read action it mirrors, only `media.nowPlaying` and `displays.list`, and it needs that action in `capabilities.dispatch`. `data` is that action's `result`. Updates arrive when Nexus announces a change, at most twice a second, and an identical result is not delivered again. `media.nowPlaying` pushes on player events. `displays.list` pushes on display topology and power changes, not on brightness writes, and is otherwise refreshed at most every 30 seconds. An unknown or ungranted name sets `error`, it never leaves `data` silently empty. FPS, cooling, lighting and `/api/*` have no topic.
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
| `useDispatch(): (action: string, args?: Record<string, unknown>) => Promise<unknown>` | `dispatch` | Emit a gated host action (see the dispatch action list; apps get no cooling writes). Returns the dispatch result so callers can await it; fire-and-forget is fine too. |
| `useHostAction<T = unknown>(action: string, opts?: { args?: Record<string, unknown>; refreshMs?: number }): { data: T \| undefined; loading: boolean }` | `dispatch` | Host-action data source: poll a dispatch action on a refresh schedule and surface its `result`. Mirrors a `host` action poll - the way first-party widgets read host-internal state (e.g. screentime.today, the displays list) that isn't a sensor or a public HTTPS endpoint. The action must be in the manifest's capabilities.dispatch allowlist. |
| `useTopic<T = unknown>(name: string): { data: T \| undefined; error: string \| undefined; loading: boolean }` | `dispatch` | Push data source for the non-sensor state a dispatch read action returns. `name` is the read action it mirrors (`media.nowPlaying`, `displays.list`) and needs that same action in `capabilities.dispatch`; `data` has the action's `result` shape, delivered when Nexus announces a change. An unknown or ungranted topic leaves `error` set. |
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

Host actions let an app read Nexus state or ask Nexus to do something that is not a sensor or an HTTPS call. Call them with `useDispatch()`, poll them with `useHostAction()`, or for `media.nowPlaying` and `displays.list` receive pushes with `useTopic()`. A topic needs the same `capabilities.dispatch` entry as the action.

Rules:

1. List every action the app uses in `capabilities.dispatch`.
2. A dispatch call returns `{ ok: boolean, result?: unknown }` when the service answers with a 2xx status, and `null` for every other outcome: any non-2xx status (400, 403, 404, 429, 500) and any transport failure. The app never sees the service's error text. Always write `const res = await dispatch(...); if (!res?.ok) { /* failed */ }`. `useHostAction` unwraps a successful envelope to `result` and leaves `data` undefined otherwise.
3. A 2xx envelope can still be a failure the action reports itself, for example `{ ok: true, result: { ok: false, message: "hex must be #RRGGBB" } }` from `lighting.setColor`, or `{ ok: true, result: null }` from `displays.setBrightness` with a bad argument. Check `res.result` before reading it.
4. At most 20 calls per second per app. More is answered 429, which reaches the app as `null`.
5. Apps get no cooling writes. `cooling.state` is read-only.
6. `diagnostics.supportBundle` is handled by the Nexus web host instead of the service and answers with `{ ok: false, error }` itself. `app.install` and `app.installStatus` only work for apps that declare a `driver` block, which only bundled apps may do.
7. A preview render (catalog) answers every call with `{ ok: false }`.

What the service answers, for reference when reading the service log (the app only ever sees `null` for these):

| Message | Status | Meaning |
| --- | --- | --- |
| `invalid widget id` | 400 | the app id is malformed |
| `widget not installed` | 404 | the service does not know this app id |
| `action '<name>' not in manifest allowlist` | 403 | add the action to `capabilities.dispatch` |
| `action '<name>' is not registered` | 404 | the service has no such action |
| `rate limit exceeded` | 429 | over 20 calls a second |
| the handler's exception message | 500 | the action threw, for example a non-integer `displays.setBrightness` value |

When a call returns `null`, check in this order: the action is listed in `capabilities.dispatch`, the name is spelled as in the table below, the arguments have the right types, and the app is not calling faster than 20 a second.

## Action list

<!-- gen:actions -->
17 actions exist.

| Action | Kind | Arguments | Result | Notes |
| --- | --- | --- | --- | --- |
| `screentime.today` | read | none | `{ focus: { name, totalMs, formatted } \| null, history: [{ name, totalMs, formatted, pctOfMax }], totalMs, totalFormatted, maxMs, hasData }` | `formatted` strings look like `3h 12m`. |
| `displays.list` | read | none | `{ displays: [{ id, name, manufacturer, model, isInternal, isDdcCapable, ddcEnabled, capabilities, brightnessControl }], hint }` |  |
| `displays.setBrightness` | write | `{ id: string, value: integer 0..100 }` | `{ id, brightness, requestedBrightness, appliedBrightness, status, error }` | The brightness argument is named `value` and must be a whole number: a fractional value makes the call fail, and a missing id or a value outside 0..100 returns `result: null`. |
| `displays.panelVariant` | read | none | `{ variant: string }` | `variant` is `y70-gw`, `y70-ina`, or an empty string when no DDC-only HYTE panel is attached. |
| `lighting.state` | read | none | `{ sync: string, paused: boolean, studioLive: boolean }` | `sync` is the current sync mode, `none` when idle. `paused` and `studioLive` are always false today. |
| `lighting.setMode` | write | `{ mode: string }` (alias `sync`) | `{ ok, message?, error?, applied? }` | `none` and `off` stop all lighting. Without `mode` it returns `{ ok: false, message: "missing mode" }`. |
| `lighting.setColor` | write | `{ hex: "#RRGGBB" }` (alias `color`) | `{ ok, message?, error?, applied? }` | Only the hue of the color reaches the lights, at full saturation and brightness. It is not an exact RGB write. A bad value returns `message: "hex must be #RRGGBB"`. |
| `media.nowPlaying` | read | none | `null` when nothing plays, else `{ sourceAppName, isFocused, textColor, dominantColor, colorPalette, song: { title, artist, album, artVersion }, playback: { shuffled, repeatMode, playing, stopped, positionMs, durationMs, playbackRate }, controls }` | There is no album art URL in the result yet. |
| `media.transport` | write | `{ action: "play" \| "pause" \| "playpause" \| "next" \| "prev", source?: string }` | `{ ok, message?, error?, applied? }` | `source` defaults to the focused session. With no active media: `message: "no active media"`. Action names beyond these five depend on the OS provider. |
| `media.setVolume` | write | `{ value: 0..1 }` | `{ supported, volume, muted }` | A value outside 0..1 returns `{ ok: false, message: "value must be 0..1" }`. |
| `cooling.state` | read | none | `{ channels: FanChannel[], sources: TemperatureSource[] }` | Read only. Apps get no cooling writes. |
| `devices.list` | read | none | `{ devices: [{ id, name, category, connected, firmwareVersion }] }` | Serials and warnings stay host-side. |
| `system.specs` | read | none | `{ manufacturer, model, family, serial, windowsProductKey, windowsActivated, pcName, osBuild, processor, motherboard, memory, storage, graphicsCard, monitor, soundCard, networkCard, nexusVersion }` | Contains the PC serial number and Windows product key. Show it only when the user asks for it. |
| `system.openUrl` | write | `{ url: string }` | `{ ok, message?, error?, applied? }` | Opens `https:` links whose host is in the app's own `net.fetch` list, or a plain `mailto:` address. Anything else returns `message: "url not permitted"`. Far tighter rate limit than the other actions: `message: "rate limit exceeded"`. |
| `app.installStatus` | read | none | `{ hasInstall, target, devicePresent, installed, installedVersion, latestVersion, updateAvailable, state }` | For apps with a `driver` block, which only bundled apps may have. Others get `hasInstall: false`. |
| `app.install` | write | none | `{ started: boolean, reason: string \| null }` | Starts the app's driver install. `reason` is `no-install-block`, `driver-exe-disabled` or `nexus-control-off` when `started` is false. |
| `diagnostics.supportBundle` | write | none | `{ saved: true }` | Handled by the web host, not the service: it saves the support bundle as a browser download. 30 second cooldown per app (`error: "cooldown"`), `error: "support bundle download failed"` on failure. Still needs listing in `capabilities.dispatch`. |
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

Symptom: the call returns `{ ok: true, result: null }`, or `null` when `value` is not a whole number.

Rule: pass `{ id, value }` with `value` an integer from 0 to 100 (`Math.round` it). See [Dispatch actions](dispatch-actions.md).

## 12. No raw DOM, `fetch`, storage or timers beyond the hooks

Symptom: the call fails, because the sandbox strips these globals from the worker.

Rule: use `useFetch` or `request` for HTTPS, `useLocalState` or `useAppData` for persistence, `useTick` for repeating work. A worker `setInterval` runs, but the worker is terminated shortly after the tile unmounts, with no teardown callback, so do not rely on it for background work.

## 13. Hooks outside `mount()` fail

Rule: call hooks only inside components that `mount()` renders. React reports an invalid hook call otherwise.

## 14. `lighting.setColor` sets hue only

Rule: do not promise an exact RGB. Only the hue of the color reaches the lights.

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

# Publishing to the Marketplace

Not open yet. Publishing apps to the Nexus Marketplace is limited to Nexus's own apps. There is no public submission process, and this guide does not describe one.

What exists today:

- Marketplace apps are signed by Nexus and verified when installed. The signature is checked against a key built into Nexus, and an update that adds a capability waits for the user's approval.
- You can run your own apps on your own machine by side-loading. See [Developer mode](developer-mode.md) and [Quick start](quick-start.md).

When submissions open, this page will describe the review requirements and the release process.
