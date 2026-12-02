# Sensors

`useSensor(id)` streams hardware sensor readings (temperatures, loads, clocks, power) into an app.

Rules:

1. Grant sensors with `capabilities["sensors.read"]`, an array of glob patterns such as `["cpu.*", "gpu.*"]`. A reading is delivered only when its id matches a granted pattern. With no matching grant, `useSensor` stays `undefined` and no error is raised.
2. `useSensor` returns the reading object, never a number:

   ```ts
   { id, name, type, units, value, formatted, parentId, parentName, timestamp }
   ```

   Use `reading.value` for math and `reading.formatted` for display. It is `undefined` until the first reading arrives.
3. Sensor ids are lowercase, dot-separated and start with a family. The families are `cpu`, `gpu`, `memory`, `motherboard` and `storage`. Fan speeds, network and per-process sensors are not available yet.
4. The `id` argument is also matched as a glob. `useSensor('cpu.*')` returns whichever matching reading arrived last, so use a full id for a single value.
5. `value` is `0` when a sensor reports no numeric value; read `formatted` for its text.
6. Let the user choose the sensor with a `settings` entry of `type: "sensor"` and read it with `useSettings()`. This avoids hard-coding an id that differs between machines.

Complete example: `hello-sensor` in [Examples](examples.md).

Typing the reading:

```tsx
interface Reading { value: number; formatted: string; units: string; name: string }
const reading = useSensor('cpu.package.temperature') as Reading | undefined;
const text = reading ? reading.formatted : '...';
```

The id `cpu.package.temperature` is the id used by the SDK's own starter docs; the exact ids on a given machine come from its hardware, so prefer the sensor setting.
