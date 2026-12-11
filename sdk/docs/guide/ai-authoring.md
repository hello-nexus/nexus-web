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
