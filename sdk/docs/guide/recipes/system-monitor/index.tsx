import { mount, useSensors, useSize } from '@hello-nexus/sdk';
import { Stack, Grid, Ring, Gauge, Stat } from '@hello-nexus/sdk/ui';

interface Reading { id: string; name: string; type: string; value: number; formatted: string; units: string }

// A sensor id differs per machine, so match by family glob and pick readings by type and name.
const pick = (rows: Reading[], type: string, name?: RegExp) =>
  rows.find((r) => r.type === type && (!name || name.test(r.name))) ?? rows.find((r) => r.type === type);

function App() {
  const { width, height } = useSize();
  const cpu = useSensors('cpu.*') as Reading[];
  const gpu = useSensors('gpu.*') as Reading[];
  const mem = useSensors('memory.*') as Reading[];
  const load = pick(cpu, 'Load', /total/i);
  const cpuTemp = pick(cpu, 'Temperature', /package|average|total/i);
  const gpuTemp = pick(gpu, 'Temperature', /core|gpu/i);
  const used = pick(mem, 'Load', /memory/i);
  // Lay out from the real tile size: the same component renders at every size in the manifest.
  return (
    <Stack direction={width >= height * 1.4 ? 'row' : 'column'} align="center" justify="center" gap={12} padding={12} grow>
      <Ring value={load?.value ?? 0} min={0} max={100} label={load?.formatted ?? '...'} sublabel="CPU" />
      <Gauge value={gpuTemp?.value ?? 0} min={20} max={100} label={gpuTemp?.formatted ?? '...'} sublabel="GPU" tone="warn" />
      <Grid columns={1} gap={6}>
        <Stat label="CPU temp" value={cpuTemp?.formatted ?? '...'} />
        <Stat label="Memory" value={used?.formatted ?? '...'} />
      </Grid>
    </Stack>
  );
}

mount(App);
