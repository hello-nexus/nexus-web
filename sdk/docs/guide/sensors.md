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
