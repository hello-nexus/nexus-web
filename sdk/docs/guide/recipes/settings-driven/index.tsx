import { mount, useSensor, useSettings } from '@hello-nexus/sdk';
import { Stack, Text, Ring, Gauge, Bar } from '@hello-nexus/sdk/ui';

interface Settings { sensor: string; style: 'ring' | 'gauge' | 'bar'; max: number; tone: `#${string}`; showName: boolean }
interface Reading { value: number; formatted: string; units: string; name: string }

function App() {
  // Settings are read only: the user changes them in the Nexus settings pane.
  const { sensor, style, max, tone, showName } = useSettings<Settings>();
  // The picker stores an exact id. Until the user picks, the default glob resolves to
  // whichever matching reading arrived last.
  const reading = useSensor(sensor) as Reading | undefined;
  const value = reading?.value ?? 0;
  const label = reading ? reading.formatted : '...';
  return (
    <Stack direction="column" align="center" justify="center" gap={6} padding={12} grow>
      {style === 'gauge' ? <Gauge value={value} min={0} max={max} label={label} tone={tone} /> : null}
      {style === 'bar' ? <Bar value={value} min={0} max={max} label={label} tone={tone} /> : null}
      {style === 'ring' ? <Ring value={value} min={0} max={max} label={label} tone={tone} /> : null}
      {showName ? <Text value={reading?.name ?? sensor} tone="text-dim" size={12} truncate /> : null}
    </Stack>
  );
}

mount(App);
