# Dispatch actions

Host actions let an app read Nexus state or ask Nexus to do something that is not a sensor or an HTTPS call. Call them with `useDispatch()`, poll them with `useHostAction()`, or for `media.nowPlaying`, `displays.list`, `lighting.state`, `cooling.state`, `audio.volume` and `audio.mixer` receive pushes with `useTopic()`. A topic needs the same `capabilities.dispatch` entry as the action.

Rules:

1. List every action the app uses in `capabilities.dispatch`.
2. A dispatch call returns `{ ok: boolean, result?: unknown }` when the service answers with a 2xx status, and `null` for every other outcome: any non-2xx status (400, 403, 404, 429, 500) and any transport failure. The app never sees the service's error text. Always write `const res = await dispatch(...); if (!res?.ok) { /* failed */ }`. `useHostAction` unwraps a successful envelope to `result` and leaves `data` undefined otherwise.
3. A 2xx envelope can still be a failure the action reports itself, for example `{ ok: true, result: { ok: false, message: "hex must be #RRGGBB" } }` from `lighting.setColor`, or `{ ok: true, result: null }` from `displays.setBrightness` with a bad argument. Check `res.result` before reading it.
4. At most 20 calls per second per app. More is answered 429, which reaches the app as `null`.
5. Cooling writes go through the same code as the Cooling page, so Nexus's own safety stays in charge: each device's pump and fan minimums apply to what you set, and the thermal guard overrides a manual speed within about a second while it raises or trips cooling. A profile switch (`profiles.switch`) remounts the app, so the service answers first and switches about 300 ms later.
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
42 actions exist.

| Action | Kind | Arguments | Result | Notes |
| --- | --- | --- | --- | --- |
| `screentime.today` | read | none | `{ focus: { name, totalMs, formatted } \| null, history: [{ name, totalMs, formatted, pctOfMax }], totalMs, totalFormatted, maxMs, hasData }` | `formatted` strings look like `3h 12m`. |
| `displays.list` | read | none | `{ displays: [{ id, name, manufacturer, model, isInternal, isDdcCapable, ddcEnabled, capabilities, brightnessControl: { supported, min, max, current, controlPath, writeMode } }], hint }` | Besides the monitors it lists panels whose backlight Nexus can set: cooler and streamed LCD panels (`id` starts with `panel:`), Tryx Panorama (`tryx`) and the Q-series panel (`qseries`). Only ones attached now are listed. Read `brightnessControl.supported` before offering a slider; `current` can be null when the level is not known yet. |
| `displays.setBrightness` | write | `{ id: string, value: integer 0..100, live?: boolean }` | `{ id, brightness, requestedBrightness, appliedBrightness, status, error }` | `id` comes from `displays.list`, monitors and panels alike. `value` must be a whole number (a numeric string is accepted). A missing id or a value that is fractional or outside 0..100 returns a result with `status: "failed"` and the reason in `error`; nothing is written. Set `live: true` on each step of a slider drag and send the final value without it: a streamed panel then previews the level on its backlight without saving it, and the last call commits. Monitors ignore `live` (Nexus already coalesces their writes to the newest value). Commit on release (the slider's `onChange`) rather than on every `onInput`. |
| `displays.panelVariant` | read | none | `{ variant: string }` | `variant` is `y70-gw`, `y70-ina`, or an empty string when no DDC-only HYTE panel is attached. |
| `lighting.state` | read | none | `{ sync: string, paused: boolean, studioLive: boolean }` | `sync` is the current sync mode, `none` when idle. `paused` and `studioLive` are always false today. A topic: it is pushed when lighting changes. |
| `lighting.brightness` | read | none | `{ value: integer 0..100, masterScalesDevices: boolean }` | The master brightness slider, on the same 0..100 scale as `displays.setBrightness`. The time-of-day schedule and idle dim can hold the lights lower than this value. |
| `lighting.setBrightness` | write | `{ value: number 0..100 }` | `{ ok, message?, error?, applied? }` | Sets the master brightness slider, the same change as the dashboard slider. `applied` is the new level as a string. A missing, non-numeric or out-of-range `value` returns `ok: false` with the reason in `message`; nothing is written. |
| `lighting.setMode` | write | `{ mode: string }` (alias `sync`) | `{ ok, message?, error?, applied? }` | `none` and `off` stop all lighting. Without `mode` it returns `{ ok: false, message: "missing mode" }`. |
| `lighting.setColor` | write | `{ hex: "#RRGGBB" }` (alias `color`) | `{ ok, message?, error?, applied? }` | The lights show exactly this color, as the Static look with the picked color (the same start the MCP `set_static_color` tool uses). The `#` is optional. A bad value returns `message: "hex must be #RRGGBB"`; with lighting turned off in Settings, `message: "lighting disabled"`. It is saved into the active lighting look like the lighting page and the MCP tool do, so it survives a restart and the active preset keeps it. |
| `lighting.effects` | read | `{ key?: string }` | `{ effects: [{ key, name, kind, audio, params: [{ name, min, max, step, default }] }] }` | Every effect `lighting.setEffect` takes, including the user's custom ones. `kind` is `static`, `animate` or `custom`; `name` is an English display name; `params` lists the values the effect declares (`speed`, `hue`, `colorize`, `saturation`, `contrast` plus effect-specific ones). `key` returns just that effect; an unknown key returns `{ ok: false, message: "unknown effect" }`. The full list is large, so read it once. |
| `lighting.setEffect` | write | `{ key: string, params?: { [name]: number } }` | `{ ok, message?, error?, applied? }` | Starts the effect with its saved look, with `params` laid over it. Names are the `params[].name` of `lighting.effects`; `speed` is 1 for normal and negative runs backwards. A value outside the range is clamped. Keys match case-insensitively; an unknown key returns `message: "unknown effect"` and a name the effect does not declare returns `message: "effect 'x' has no parameter 'y'"`. |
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
| `audio.mixer` | read | none | `{ supported: boolean, sessions: [{ id, name, volume, muted, active }] }` | The apps playing sound on the default output, one strip per app. `id` is the lowercase process name (`spotify`) or `@system` for system sounds, and is what the two write actions take; `volume` is 0..1; `active` is false while an app holds the output but plays nothing. `supported` is false on macOS and Linux, and on Windows until the user-session helper is connected. It lists the apps the user runs, so a Wingman render gets sample strips. A topic: pushed when strips change (meter peaks are left out), and while a widget subscribes the service samples at meter rate. |
| `audio.setAppVolume` | write | `{ id: string, volume: number 0..1 }` | `{ ok, message?, error?, applied? }` | Sets one app's level, the same change as the Mixer page's slider (Nexus remembers it for the app's next launch as the Mixer does). Errors come back as `message`: `missing id`, `volume must be 0..1`, or `unknown app` (the id is not in `audio.mixer` now). |
| `audio.setAppMute` | write | `{ id: string, muted: boolean }` | `{ ok, message?, error?, applied? }` | Mutes or unmutes one app. `muted` must be a JSON boolean. Errors come back as `message`: `missing id`, `muted must be true or false`, or `unknown app`. |
| `audio.devices` | read | none | `{ outputs: [{ id, name, isDefault }], inputs: [{ id, name, isDefault }] }` | The sound output and input devices Nexus sees, with the current defaults marked, in the user's saved order. |
| `audio.setDefaultOutput` | write | `{ id: string }` | `{ ok, message?, error?, applied? }` | Makes an output from `audio.devices` the default, the same switch as the Mixer page's. Errors come back as `message`: `missing id`, `unknown output device` (an input id or an id not in the list), or `failed to set output device`. |
| `audio.setDefaultInput` | write | `{ id: string }` | `{ ok, message?, error?, applied? }` | Makes an input from `audio.devices` the default. Errors come back as `message`: `missing id`, `unknown input device`, or `failed to set input device`. |
| `cooling.state` | read | none | `{ channels: FanChannel[], sources: TemperatureSource[] }` | Fan channels and temperature sources. The writes are `cooling.setFanSpeed`, `cooling.releaseFan`, `cooling.applyProfile` and `cooling.applyPreset`. A topic: pushed on cooling changes and on the once-a-second fan reading, so `rpm` and `dutyPercent` stay current. |
| `cooling.profiles` | read | none | `{ profiles: [{ name, description }], active: string }` | The built-in fan profiles `off`, `silent`, `balanced`, `turbo`, `max` and `custom`, and the one in effect (`custom` once a fan has been set by hand). `off` hands every fan back to its own hardware control. |
| `cooling.applyProfile` | write | `{ name: string }` | `{ ok, message?, error?, applied? }` | Applies the profile the way the Cooling page and the Stream Deck do: fans move onto its curve, except pinned ones (pumps and GPU fans by default). The name is case-insensitive and `auto` means `off`. Errors come back as `message`: `missing name`, `unknown profile`, or `cooling disabled` when cooling is turned off in Settings. Nexus's thermal guard and every device's own minimums still apply. |
| `cooling.presets` | read | none | `{ presets: [{ id, name, mode }], activeId: string \\| null }` | The user's saved cooling presets. `mode` is the built-in profile a preset restores. |
| `cooling.applyPreset` | write | `{ id: string }` | `{ ok, message?, error?, applied? }` | Activates the preset the way the Cooling page and the Stream Deck do. Errors come back as `message`: `missing id`, `unknown preset`, or `cooling disabled`. |
| `cooling.setFanSpeed` | write | `{ channel: string, percent: number 0..100 }` | `{ ok, message?, channel, percent, mode }` | `channel` is a channel `id` from `cooling.state`. Holds that fan at a fixed speed, like the Cooling page's manual slider: it leaves its curve until `cooling.releaseFan` or `cooling.applyProfile` gives it one back. `percent` in the result is the speed that landed, not the speed asked for: a pump or fan with a device minimum is held at it (and `message` says so). Nexus's thermal guard stays in charge: while it raises or trips cooling it overrides any manual speed within one engine tick (about a second) and the fan returns to the stored speed when it ends. Errors come back as `{ ok: false, message }`: `missing channel`, `percent must be a number from 0 to 100`, `unknown fan channel`, `this channel is read-only` (a telemetry-only channel), `this fan is not under Nexus control` (the user took it out of Nexus control), or `cooling disabled`. |
| `cooling.releaseFan` | write | `{ channel: string }` | `{ ok, message?, error?, applied? }` | Hands the fan back to its own hardware (BIOS or device) control and drops its manual speed and curve, the same as the Cooling page's Auto button. To put fans back on a curve, apply a profile other than `off` with `cooling.applyProfile`. Errors come back as `message`: `missing channel`, `unknown fan channel`, or `cooling disabled`. |
| `profiles.list` | read | none | `{ profiles: [{ id, name }], activeId: string \\| null }` | The user's settings profiles. |
| `profiles.switch` | write | `{ id: string }` | `{ ok, message?, error?, applied? }` | Switches every per-profile setting at once: fans, lighting, layout and each app's `useAppData` document. A switch remounts every app against the new profile, so the service answers first and switches about 300 ms later; code after `await dispatch(...)` may never run, and anything you still need belongs in `useAppData` or `useLocalState`, not memory. `ok: true` means the id exists and the switch is scheduled. Errors come back as `message`: `missing id` or `unknown profile`. |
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
