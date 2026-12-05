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
19 actions exist.

| Action | Kind | Arguments | Result | Notes |
| --- | --- | --- | --- | --- |
| `screentime.today` | read | none | `{ focus: { name, totalMs, formatted } \| null, history: [{ name, totalMs, formatted, pctOfMax }], totalMs, totalFormatted, maxMs, hasData }` | `formatted` strings look like `3h 12m`. |
| `displays.list` | read | none | `{ displays: [{ id, name, manufacturer, model, isInternal, isDdcCapable, ddcEnabled, capabilities, brightnessControl: { supported, min, max, current, controlPath, writeMode } }], hint }` | Besides the monitors it lists panels whose backlight Nexus can set: cooler and streamed LCD panels (`id` starts with `panel:`), Tryx Panorama (`tryx`) and the Q-series panel (`qseries`). Only ones attached now are listed. Read `brightnessControl.supported` before offering a slider; `current` can be null when the level is not known yet. |
| `displays.setBrightness` | write | `{ id: string, value: integer 0..100, live?: boolean }` | `{ id, brightness, requestedBrightness, appliedBrightness, status, error }` | `id` comes from `displays.list`, monitors and panels alike. `value` must be a whole number (a whole number in a string is accepted for older widgets). A missing id or a value that is fractional or outside 0..100 returns a result with `status: "failed"` and the reason in `error`; nothing is written. Send each step of a slider drag with `live: true` and the final value without it. Nexus sends the calls for one display one at a time in the order issued, sends at most ten drag steps per second, keeps only the newest queued step, and sends the committing call after earlier steps without delay (a send that has not answered after ten seconds is abandoned and answers `{ ok: false, error }`, and the service drops a drag step that reaches it after a later commit), so a step never overrides the commit; a replaced step answers `status: "superseded"`. Only a streamed panel (`id` starts with `panel:`) acts on a live step, as a preview that is not saved; a monitor, `tryx` and `qseries` answer `status: "ignored"` and write nothing until the committing call. Commit on release (the slider's `onChange`). |
| `displays.panelVariant` | read | none | `{ variant: string }` | `variant` is `y70-gw`, `y70-ina`, or an empty string when no DDC-only HYTE panel is attached. |
| `lighting.state` | read | none | `{ sync: string, paused: boolean, studioLive: boolean }` | `sync` is the current sync mode, `none` when idle. `paused` and `studioLive` are always false today. |
| `lighting.brightness` | read | none | `{ value: integer 0..100, masterScalesDevices: boolean }` | The master brightness slider, on the same 0..100 scale as `displays.setBrightness`. The time-of-day schedule and idle dim can hold the lights lower than this value. |
| `lighting.setBrightness` | write | `{ value: number 0..100 }` | `{ ok, message?, error?, applied? }` | Sets the master brightness slider, the same change as the dashboard slider. `value` must be a JSON number (a string is refused). `applied` is the new level as a string. A missing, non-numeric or out-of-range `value` returns `ok: false` with the reason in `message`; nothing is written. |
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
