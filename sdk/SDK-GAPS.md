# What the SDK does not do yet

A current list of gaps, checked against nexus-web `origin/main` (commit 90c96aff4, 2026-12-02) and the service action registry. Earlier versions of this file were a history of fixes; that history is in git. Each item here is something an app author can run into today. The developer guide in [`docs/guide/`](docs/guide/index.md) documents what exists.

Items marked **planned** are part of the SDK-open work (Developer mode, SDK expansion). Planned does not mean shipped.

## Data an app cannot reach

- **Sensors cover seven families**: `cpu`, `gpu`, `memory`, `motherboard`, `storage`, `network` (per adapter `down` and `up` rates, plus totals) and `process` (the 10 busiest by CPU, ranked, plus totals). Fan RPM is already there, as `type` `Fan` readings under `motherboard.*` and `gpu.*`. **FPS is not a sensor**: it lives on its own topic whose subscription starts capture, so it is not exposed. Network has no link up or down state. `useSensors(glob)` lists matching readings and the `sensor` setting is a picker; the `rgb-profile` setting is still a plain text box.
- **Push topics cover `media.nowPlaying`, `displays.list`, `lighting.state`, `cooling.state`, `audio.volume`, `audio.mixer` and `profiles.list`** (grant: the same `capabilities.dispatch` entry). Every other non-sensor read is polled: `useHostAction` at 2 seconds at the fastest, `useFetch` at 30 seconds. FPS stays unexposed.
- **Only 42 dispatch actions exist** (see `docs/guide/dispatch-actions.md`). Nothing else in Nexus is reachable: no `/api/*` route, no websocket topic. The `net.fetch` proxy refuses loopback and private addresses by design.
- **Apps must not call Nexus cloud services.** Today nothing technically blocks a listed host; enforcement for side-loaded and Wingman apps is coming in Nexus.
- **No per-user secret storage and no OAuth.** An app that needs a third-party token takes it as a setting.

## Control an app cannot do

- **Cooling writes are the Cooling page's, not more.** `cooling.setFanSpeed`, `cooling.releaseFan`, `cooling.applyProfile` and `cooling.applyPreset` run the code the page and the Stream Deck run, so the CPU thermal guard stays in charge while it is on. Nothing else limits a speed, apart from the pump minimum some coolers enforce themselves. There are no writes for curves, the guard's settings, fan pins, roles or calibration.
- **There is no per-zone lighting write, and no per-device hue or speed on animate effects.** `lighting.setColor` and `lighting.setEffect` take `devices` (ids from `lighting.devices`) to change only those devices, and `followGlobal` on `lighting.setEffect` returns them to the global mode. Without `devices` they act on every light that follows the global mode. Planned: `lighting.setZone`.
- **`rgb.read` and `rgb.write` grants do nothing.** No action consumes them. Planned: make them real.
- No macros or deck control, app launching, or power actions.

## UI

- **Raw color is `#rgb` / `#rrggbb` on `tone`, not on `Button`.** `Button` maps tone to native variants, so it takes the 12 tokens only. No named colors, `rgb()`, gradients or alpha.
- **Markdown is small.** `Markdown` renders paragraphs, three heading levels, flat lists, bold, italic, code spans and `https:` links. No tables, blockquotes, fenced code, nested lists, images or raw HTML (they show as plain text). Mixed styles in a line otherwise come from nested `Text` runs and an `href` link run. `fit` works with `value` only (not children) and is ignored with `maxLines` above one, and `maxLines` makes the run a block, so use it on the outer run.
- **Icons are a curated set**, not the whole Lucide catalogue (the names are listed in `docs/guide/components.md`). An unknown name logs a console warning and draws a visible placeholder in a developer build only. Weather glyphs come from `weatherCode`.
- **`Chart` axis mode has no events lane and no wheel zoom.** `axes` gives axes, a hover tooltip, a legend, thresholds, bands, bars and candles (declarative formats only: `unit`, `decimals`, `xFormat`).
- **Motion is opt-in and small.** `Ring`, `Gauge`, `Range` and `Bar` ease to a new value (`smooth`); `Animate` plays fade, slide and scale enter and exit animations; `glide` eases `Sprite` and `Manipulable` position updates. All of it is off under reduced motion. No spin or pulse loops and no per-property transitions; other motion is driven from `useTick`.
- **No SVG or custom drawing in the component set**, by design. `Canvas` with an app-supplied renderer is the answer for custom visuals.
- **Canvas limits.** WebGL only (no WebGPU). The renderer has no network except `https` GET to `net.fetch` hosts, reads bundle files only through `readAsset` and only of an allowed type, and must handle context loss itself. The renderer is app code, so a bundle over the relay body cap cannot load for a remote panel.
- **Popups stay inside the tile.** `Select`, `Tooltip`, `InfoTip`, `Popover` and `DatePicker` shift, flip or shrink to the tile box, so a popup bigger than a small tile shrinks to it and scrolls. Modals are `ConfirmDialog` and `PromptDialog`.
- **Small native components only.** `Checkbox`, `Avatar`, `Stat`, `InfoRows`, `Pager`, `Swatches`, `InfoTip`, `Notice`, `Tabs`, `SettingRow`, `StatusRow`, `Calendar`, `Brush`, `PromptDialog`, `Popover`, `DatePicker`, `EmojiPicker` and `TimezonePicker` exist. `Calendar` has no day marks. Not exposed yet: sortable list, event timeline.

## Interaction

- Every event crosses the worker boundary asynchronously. Continuous gestures (drag, scroll) are laggy compared with native, worst on the Q60 (Chromium 83). Drag-style components (`Slider`, `Curve`, `Manipulable`) report preview and commit events so an app can stay optimistic.
- No hover, focus management, context menu or general keyboard handling for an app.

## Lifecycle and state

- **No teardown callback.** A tile's worker is terminated shortly after unmount.
- **No background work, schedules or notifications** while a tile is not shown.
- **No system events** (sleep, resume, device hot-plug, profile change). A profile switch remounts the app.
- **No cross-app channel.**
- State: `useLocalState` is per instance and host-persisted; `useAppData` is shared by every instance, synced into profile export and the cloud account, and needs `capabilities.appData`.

## Trust and install

- **Marketplace installs are signed and consented**; the service verifies the store signature and an update that adds a capability waits for approval.
- **Side-loaded apps are not gated yet.** Any folder in the Nexus apps folder loads, and its manifest declares its own capabilities with no consent dialog. Planned: Developer mode off by default, `apps-local` folder, consent on first load and on capability change.
- `driver` blocks are honored for bundled apps only.

## Authoring experience

- **The package is a 0.x preview** (`@hello-nexus/sdk`). Version 0.8.0 is set up for public npmjs.com but is not published yet.
- `nexus-app dev` rebuilds `widget.mjs` on save, but **no hot reload** in Nexus: a change needs a panel reload or restart. Planned for Developer mode.
- **A widget that fails to load shows a blank tile**; a render error shows a small fallback and logs to the console. Planned: an error overlay in Developer mode.
- **`SDK_PROTOCOL_VERSION` is not checked at boot.** An app built against a different protocol is not refused with a clear message. Planned.
- React 18 runs in the worker while the host is React 19. Apps never see the host React; only the exports listed in `docs/guide/authoring-paths.md` exist.
- No font or CSS bundling. Images ship as app assets or `data:` URLs.
- `nexus-app new` scaffolds a TypeScript project only. There is no JSX-free scaffold for the hand-written module path.

## Performance

- A starter app builds to about 1.6 KB because the runtime is host-shared; the runtime itself loads once per panel.
- One worker per tile instance. Many tiles mean many React instances. Large lists have not been measured; prefer `Scroll` with a bounded number of rows.
