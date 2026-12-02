# Nexus widget SDK (sandboxed, remote-component model)

Authors write **real React** against a shared component library (`@hellonexus/ui`) and
data/control hooks (`@hellonexus/sdk`). The code runs in a **sandboxed Web Worker**; the
host renders the result as real, panel-themed components. Not declarative JSON - code -
while keeping the sandbox and visual consistency.

The developer guide, written for AI coding agents first, is in [`docs/guide/`](docs/guide/index.md)
(one-page version: [`docs/guide/llms-full.md`](docs/guide/llms-full.md)). Its reference tables are
generated from this source by `scripts/gen-reference.mjs`. This README is the architecture
overview; [`docs/CAPABILITIES.md`](docs/CAPABILITIES.md) is the long-form reference.

## How it works

```
  Worker (sandbox, react@18)                         Host (panel, react@19)
  ┌─────────────────────────────┐                    ┌──────────────────────────────┐
  │ your widget (real React)     │                    │ RemoteReceiver (tree state)   │
  │   ↓ @hellonexus/ui           │   @remote-dom +    │   ↓ RemoteTree (owned)        │
  │ react-dom → remote elements  │ ── @quilted/threads│ element name → @hellonexus/ui │
  │   (polyfilled DOM)           │   over MessagePort │   host component (themed)      │
  └─────────────────────────────┘                    └──────────────────────────────┘
```

- The worker renders your React tree into a polyfilled DOM of `RemoteElement`s; `@remote-dom`
  serializes mutations over a dedicated `MessagePort` (separate from the `nexus.*` data RPC).
- The host receives them into a `RemoteReceiver` and an owned React-19 renderer maps each
  element name to a blessed `@hellonexus/ui` component. **The host renders only blessed
  elements - anything else renders nothing.** That is the structural visual-consistency
  boundary: a widget cannot draw raw DOM/CSS.
- The worker keeps the existing hardened sandbox boot (stripped globals, `nexus.*` RPC,
  watchdog). Authoring needs no knowledge of any of this.

## Writing a widget

```tsx
import { mount, useLocalState, useTick, formatDuration } from '@hello-nexus/sdk';
import { Stack, Text, Button, Icon } from '@hello-nexus/sdk/ui';

function Stopwatch() {
  const [s, set] = useLocalState({ running: false, startedAt: 0, pausedElapsed: 0 });
  const now = useTick(s.running ? 100 : null);
  const elapsed = s.running ? now - s.startedAt + s.pausedElapsed : s.pausedElapsed;
  return (
    <Stack direction="column" padding={12} gap={10} align="center" justify="center" grow>
      <Text value={formatDuration(elapsed, 'hmsAuto')} size="2.6em" weight="black" tabular />
      <Button label="Start" tone="accent" onPress={() => set({ running: true, startedAt: Date.now() })}>
        <Icon name="play" size={16} />
      </Button>
    </Stack>
  );
}
mount(Stopwatch);
```

The same widget as declarative JSON was ~120 lines plus a binding mini-language
(`now()`, `formatDuration`, `conditional`, `localUpdate`). Here it is plain React.

- **Components** (`@hello-nexus/sdk/ui`, in-tree alias `@hellonexus/ui`): layout - `Stack`, `Grid`, `Frame`, `Spacer`, `Divider`,
  `Scroll`, `Layer`; content - `Text`, `Icon`, `Image`, `Video`, `Sprite`, `Badge`, `Empty`, `Section`, `Card`, `YouTube`; data viz -
  `Ring`, `Bar`, `Range`, `Gauge`, `Sparkline`, `Chart` (multi-series); input - `Slider` (see `trackFill` /
  `orientation` below), `Button`, `Stepper`, `Input`, `Toggle`, `Segmented`, `Select`, `ChipGroup`, `Color` (native HSV
  picker), `Curve` (draggable curve editor), `CopyButton`, `Spinner`, `Manipulable`; blessed composites - `Canvas` (a GPU canvas drawn by your own renderer module), `ClockFace`,
  `WorldClock`, `ViewHeader` (real native tab bar), `MediaImport` (host-mediated file pick +
  crop + upload), `MediaGrid`, `ConfirmDialog`, `Collapsible`, `Tooltip`. Props are semantic (`tone`/`size`/`weight`/`variant`) and theme through panel
  tokens. No `style`/`className` - that is deliberate (consistency). `Button`/`Card` also take
  `onLongPress`; `Button` takes `href` (an `https` link opened in the system browser on press);
  `Text` takes `copyable` (selectable text, for a serial number or key); `Layer` takes `gestures`
  (see `Manipulable` below). The full, generated prop tables are in `docs/guide/components.md`.
- **Hooks** (`@hello-nexus/sdk`, in-tree alias `@hellonexus/sdk`): `useLocalState`, `useSettings` (read-only), `useSize`, `useTick`
  (minimum interval 16 ms), `useSensor` (returns the reading object `{ value, formatted, units, ... }`, not a number),
  `useFetch`, `useDispatch`, `useHostAction`, `useSurface`, `usePreview`, `useImmersive`,
  `useDisplay`, `useOpaque`, `useLocale`, `useAppData`, `useAudio`, `useDevTools`, `useLatest`, `request`, `track`. Plus `formatDuration`/`clamp`/`pct`.
- **Manifest surfaces**: the page surface (`mount({ cell, page })`) is switched on by `"page": true`.
  `surfaces` lists the panels the app may be placed on (`desktop`, `phone`, `y70`, `q60`, `monitor`,
  `lcd-round`, `lcd-square`, `lcd-wide`; legacy `dashboard` and `kraken` still validate), not `["cell", "page"]`.
  `sizes` takes `1x1`, `2x2`, `2x4`, `4x2`, `4x4` and `2x2round`.
- **Dispatch actions**: 17 exist (16 in the service plus `diagnostics.supportBundle`, handled by the web host);
  the list with arguments and results is generated into `docs/guide/dispatch-actions.md`.
- **`Slider` additions**: `trackFill` controls the accent fill (auto from value, or pass a
  `number` 0..100 to pin the fill end; bipolar ranges auto-fill centre-out). `orientation`
  selects `'inline'` (label+track+value on one row, default), `'stacked'` (label above,
  full-width track), or `'bare'` (track only, for custom label layouts). `tone` colors the fill, and
  `thumbIcon` (an icon name) replaces the knob with that icon; a slider with either keeps full
  opacity while `disabled`. `marks` (`{ value, label, detail?, tone?, side?, large? }[]`) draws labelled points on the track,
  positioned with the knob's travel and kept inside it, each pointing at its value. A host that
  predates these props ignores them: accent fill, the round knob and no marks.
- **`Manipulable`** inside a `Layer` with `gestures`: a host-driven drag / pinch / twist on a
  placed child (any blessed content), reported back as a normalized transform. **`YouTube`**:
  an embed player by video id. **`useImmersive()`**: whether the render is the fullscreen
  immersive view, plus its exit, plus `enter` (undefined when the host can't open one) to open
  it from the tile.
- **`Layer` + `Sprite`**: the one escape from the closed layout set. `Layer` is a clipped,
  positioned stage whose `Sprite` children carry `x`/`y`/`z`/`scale`/`flip` and may overlap;
  `Layer`'s `onPress` reports a layer-local `{ x, y }`, the only coordinate an author can
  read. A `Sprite` draws one cell of an atlas shipped once as a `data:` URL, so animating is
  a `frame` index rather than an image per frame, and `pixelated` (default on) keeps pixel
  art crisp. Built for sprite-animated widgets - the aquarium app runs 92 frames of artwork
  in a 6 KB gzipped bundle this way.
- **`ViewHeader`**: a blessed composite that renders the real native page header (title in the
  top bar + a tab strip). Pass `tabs` (`[{ key, label, disabled? }]`), `activeTab`, and
  `onChange` to get a first-class tabbed page identical to a native one.
- **`MediaImport`**: a blessed composite for host-mediated file pick + crop + upload.
  Requires listing the target service path in `capabilities.mediaImport`. The host opens a
  native file picker, optionally runs the crop dialog, and POSTs multipart to the route. Works
  LAN/desktop only (fails closed over the relay tunnel). Props: `uploadPath`, `accept`,
  `aspectRatio`, `minWidth`/`minHeight`/`maxWidth`/`maxHeight`, `targetWidth`/`targetHeight`,
  `label`, `onProgress`, `onComplete`, `onError`.
- **`useAppData(key, initial)`**: a persistent per-app JSON document per key, shared by
  every running instance of the app on the install (the save-file primitive), synced into
  profile export/import and the cloud account. Requires `capabilities.appData`. Returns
  `{ value, ready, revision, update, put }` - `update(fn)` retries through the lower-level
  `put(baseRevision, data)` compare-and-swap on a conflict from another instance.
- **`useAudio()`**: a generic PCM sampler for a worker that has no `AudioContext` - synthesize
  instrument/sfx samples as `Float32Array` PCM, `load` them once, then `play`/`clock`/`solo`/
  `stop`/`reverb`/`volume` through the host's WebAudio document. Requires `capabilities.audio`;
  `available` is `false` (every method a no-op) in preview, on a streamed/headless panel
  render, or without WebAudio support.
- **`track(event, properties?)`**: records an anonymous app usage event (fire-and-forget, not a
  hook). Requires `capabilities.telemetry`; event and property names are lowercase slugs, at
  most 10 properties, values are booleans, finite numbers or short tokens. Dropped when the
  user has opted out, and recorded by dev-tools Nexus builds only for now. Page opens and link
  presses are counted without any code. A host older than `track()` has no such export, so guard
  the call: `if (typeof track === 'function') track('level_done', { level: 3 })`. See `track()`
  in `sdk/docs/CAPABILITIES.md`.
- **`useDisplay()`**: `{ shape, input }` - the tile's actual shape (`'round'` only on round
  glass) and the panel surface's input method (`'touch'` / `'pointer'` / `'none'`).
- **`useOpaque(opaque)`**: tells the host the tile paints every pixel of its box, so a
  single-widget panel it fills stops drawing the background hidden under it.
- **`category:"device"`** manifest field: marks the app as a device app. It appears under
  DEVICES in the sidebar nav and its page renders inside device-page chrome (the same chrome
  as Cooling, Lighting, etc.) rather than the standard widget section route.
- **Full capabilities reference**: `sdk/docs/CAPABILITIES.md` - the manifest schema,
  surfaces, all hooks, all components with props, the dispatch action table, and a
  short device-app example. The developer guide in `sdk/docs/guide/` is the maintained,
  generated reference.
- **Build**: `node build.mjs` bundles each `widgets/<id>/index.tsx` to a worker ESM module
  (`dist/<id>/widget.mjs`).

### Author CLI (`sdk/cli/nexus-app.mjs`)

The build an outside author runs once they `npm install @hello-nexus/sdk`. It externalises
`react` / `react/jsx-runtime` / `@hello-nexus/sdk` / `@hello-nexus/sdk/ui` to thin shims over
the host-provided `globalThis.__nexusRuntime`, so the shipped `widget.mjs` is only the author's
code (a starter app builds to ~1.3 KB).

```sh
node sdk/cli/nexus-app.mjs new my-app     # scaffold nexus.app/1: index.tsx + manifest.json + assets + config
node sdk/cli/nexus-app.mjs build my-app   # -> my-app/widget.mjs  (--dev, --sourcemap)
node sdk/cli/nexus-app.mjs dev my-app     # rebuild widget.mjs on change (esbuild watch, unminified)
node sdk/cli/nexus-app.mjs validate my-app # check manifest + entry against the nexus.app/1 schema
#   build also bundles renderer.ts -> renderer.mjs when present (see `Canvas`)
```

The shim re-exports exactly what the runtime exports (probed). Runtime source: the installed
`@hello-nexus/sdk` if resolvable, else this repo's `sdk/runtime` (dev), overridable via
`NEXUS_SDK_RUNTIME`. The manifest vocabulary `validate` checks (surfaces, sizes, capability keys)
lives in `sdk/cli/schema.mjs`, shared with the guide generator. The package is a private preview on
GitHub Packages (see `publish/README.md`).

## Native widget vs sandboxed SDK widget - the exact difference

| | Native built-in widget | Sandboxed SDK widget |
|---|---|---|
| Language | React/TSX in the app bundle | React/TSX in a worker bundle |
| Runs on | Main thread, app's React 19 | Web Worker, bundled React 18 |
| Elements it can render | Anything (any HTML/SVG, any `components/common`) | Only `@hellonexus/ui` (host renders nothing else) |
| Styling | Any CSS / scss modules / inline | Semantic props → panel tokens only |
| Data access | Imports app stores/hooks directly (`useMonitoringFrame`, context) | `@hellonexus/sdk` hooks over brokered `nexus.*` RPC |
| Host writes (cooling/lighting/system) | Calls services directly | `useDispatch` → triple-gated `WidgetActionRegistry` |
| DOM / browser APIs | Full | None (no DOM, no `fetch`/`WebSocket`/storage) - brokered only |
| Event handlers | Synchronous | Async RPC (host → worker); sub-frame latency |
| Local state | Component state / localStorage | `useLocalState`, persisted by the host per instance |
| Crash blast radius | Can break the panel | Isolated; the worker dies alone, watchdog'd |
| Trust needed | First-party only | Any signed third party (cert grants gate capability) |

Porting a native widget to the SDK is mechanical: swap raw `<div>`+scss for `@hellonexus/ui`
primitives, and move store/DOM access to SDK hooks. The author mental model is unchanged.

## Performance (measured, Chromium, this machine)

- **Boot** (worker spawn + bundle fetch + render + first paint): **~140 ms** for one widget.
- **Bundle size** (self-contained, everything inlined): **~186 KB raw / ~60 KB gzip** per
  widget - react-dom + @remote-dom + threads dominate; the author code is a few KB.
- **Multi-widget** (12 tiles): main-thread heap grows gently (~4 MB → ~8 MB for 1 → 12);
  one worker per widget. The real cost is N worker React instances - see Packaging.

## Packaging

A self-contained widget bundle is ~60 KB gz. The **host-provided shared runtime** removes that: ship react/react-dom/@remote-dom/@quilted/threads + the SDK runtime once
(host-served, cached), and have author bundles externalize them.

| Build | raw | gzip |
|---|---|---|
| self-contained (not shipped) | 186 KB | **60 KB** |
| framework externalized (shared runtime, shipped) | 5.4 KB | **2.2 KB** |

A ~27× reduction in per-widget download. The host already serves widget code per
code-session, so the runtime is one extra cached module. (Wired: `build.mjs` builds it and
`nexus-app build` externalizes against it.)

## Convergence: one SDK, two execution modes (how built-ins eventually convert)

The per-worker React cost and the async-event latency are prices of *isolation*, which only
third-party code needs. Because `@hellonexus/ui` host components and author components share
one prop contract, the **same widget source can run two ways**:

1. **Sandboxed** (third-party): worker + @remote-dom (this tranche).
2. **Inline/trusted** (first-party built-ins): render the same component code directly on the
   main thread against the host `@hellonexus/ui` components - no worker, no serialization,
   zero overhead, identical to native.

This is the path to "convert all built-ins to the SDK without divergence": built-ins author
against the SDK and run inline; third-party widgets run the identical code sandboxed. Inline
mode is not built yet; it is the recommended next milestone after the shared runtime.

## Status

- Apps live in their own repositories and build with `nexus-app`; none ships inside this repo.
- Packaging: the host-provided shared runtime is wired (`build.mjs` -> `public/sdk-runtime.mjs`);
  an app bundle is only the author's code.
- Remaining gaps are listed in [`SDK-GAPS.md`](SDK-GAPS.md).
