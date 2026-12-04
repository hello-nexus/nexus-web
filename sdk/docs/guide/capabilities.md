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
