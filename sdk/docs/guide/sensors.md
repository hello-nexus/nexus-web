# Sensors

`useSensor(id)` streams hardware sensor readings (temperatures, loads, clocks, power) into an app.

Rules:

1. Grant sensors with `capabilities["sensors.read"]`, an array of glob patterns such as `["cpu.*", "gpu.*"]`. A reading is delivered only when its id matches a granted pattern. With no matching grant, `useSensor` stays `undefined` and no error is raised.
2. `useSensor` returns the reading object, never a number:

   ```ts
   { id, name, type, units, value, formatted, parentId, parentName, timestamp }
   ```

   Use `reading.value` for math and `reading.formatted` for display. It is `undefined` until the first reading arrives.
3. A sensor id is the monitoring sensor id normalised, prefixed with its family. The family is one of `cpu`, `gpu`, `memory`, `motherboard` or `storage`. Normalising lowercases the id, strips leading `/` and `.`, turns each run of `/`, `\`, `:` and whitespace into a dot, replaces any other character outside letters, digits, `.`, `-` and `_` with `-`, and collapses repeated dots. So a hardware path like `/intelcpu/0/temperature/0` on the CPU becomes `cpu.intelcpu.0.temperature.0`. The exact ids differ per machine and per hardware: do not hard-code one.
4. Fan speeds, network and per-process sensors are not available yet.
5. The `id` argument is also matched as a glob (`*` matches any run of characters). `useSensor('cpu.*.temperature.*')` matches every CPU temperature and returns whichever matching reading arrived last, which can flip between sensors. To show one sensor, pin the first id that matched: keep `reading.id` in `useLocalState` and pass that exact id from then on. `hello-sensor` in [Examples](examples.md) does this.
6. `value` is `0` when a sensor reports no numeric value; read `formatted` for its text.
7. There is no list-sensors call. To find the ids on a machine, render `reading.id` and `reading.name` from a broad glob such as `cpu.*` (with `["cpu.*"]` granted) in a scratch app and read them off the tile.
8. Let the user choose the sensor with a `settings` entry of `type: "sensor"` and read it with `useSettings()`. Today that setting is a plain text box, not a picker: the user types an id or a glob, and `filter` is only the box's placeholder. Give it a `default` glob such as `cpu.*.temperature.*`.

Complete example: `hello-sensor` in [Examples](examples.md).

Typing the reading:

```tsx
interface Reading { id: string; value: number; formatted: string; units: string; name: string }
const reading = useSensor('cpu.*.temperature.*') as Reading | undefined;
const text = reading ? reading.formatted : '...';
```
