# Dispatch actions

Host actions let an app read Nexus state or ask Nexus to do something that is not a sensor or an HTTPS call. Call them with `useDispatch()` or poll them with `useHostAction()`.

Rules:

1. List every action the app uses in `capabilities.dispatch`.
2. A dispatch call returns an envelope `{ ok: boolean, result?: unknown, error?: string }`. `useHostAction` unwraps it to `result`.
3. At most 20 calls per second per app. More returns `rate limit exceeded`.
4. Apps get no cooling writes. `cooling.state` is read-only.
5. `diagnostics.supportBundle` is handled by the Nexus web host instead of the service, and `app.install` and `app.installStatus` only work for apps that declare a `driver` block, which only bundled apps may do.

Service errors (HTTP status in parentheses):

| Message | Meaning |
| --- | --- |
| `invalid widget id` (400) | the app id is malformed |
| `widget not installed` (404) | the service does not know this app id |
| `action '<name>' not in manifest allowlist` (403) | add the action to `capabilities.dispatch` |
| `action '<name>' is not registered` (404) | the service has no such action |
| `rate limit exceeded` (429) | over 20 calls a second |
| the handler's exception message (500) | the action threw |

How an HTTP error status reaches your code is not verified: wrap dispatch calls in `try`/`catch` and check `res?.ok` before using `res.result`. An action can also return `result: null` for a bad argument (for example `displays.setBrightness` with a value outside 0..100) instead of an error. Always check the result before reading it.

## Action list

<!-- gen:actions -->
17 actions exist.

| Action | Kind | Arguments | Result | Notes |
| --- | --- | --- | --- | --- |
| `screentime.today` | read | none | `{ focus: { name, totalMs, formatted } \| null, history: [{ name, totalMs, formatted, pctOfMax }], totalMs, totalFormatted, maxMs, hasData }` | `formatted` strings look like `3h 12m`. |
| `displays.list` | read | none | `{ displays: [{ id, name, manufacturer, model, isInternal, isDdcCapable, ddcEnabled, capabilities, brightnessControl }], hint }` |  |
| `displays.setBrightness` | write | `{ id: string, value: 0..100 }` | `{ id, brightness, requestedBrightness, appliedBrightness, status, error }` | The brightness argument is named `value`. A missing id, or a value outside 0..100, returns `result: null`. |
| `displays.panelVariant` | read | none | `{ variant: string }` | `variant` is `y70-gw`, `y70-ina`, or an empty string when no DDC-only HYTE panel is attached. |
| `lighting.state` | read | none | `{ sync: string, paused: boolean, studioLive: boolean }` | `sync` is the current sync mode, `none` when idle. |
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
const dim = () => dispatch('displays.setBrightness', { id: displayId, value: 30 });
const { data } = useHostAction<{ displays: { id: string; name: string }[] }>('displays.list', { refreshMs: 10000 });
```

The manifest for this example needs `"capabilities": { "dispatch": ["displays.list", "displays.setBrightness"] }`.
