import { mount, useSensor, useSettings } from '@hello-nexus/sdk';
import { Stack, Text, Ring } from '@hello-nexus/sdk/ui';

interface Settings { sensor: string; max: number }

// useSensor returns the reading object, not a number. It is undefined until the
// first reading arrives, and stays undefined if no sensor matches the id.
interface Reading { value: number; formatted: string; units: string; name: string }

function App() {
  const { sensor, max } = useSettings<Settings>();
  const reading = useSensor(sensor) as Reading | undefined;
  return (
    <Stack direction="column" align="center" justify="center" gap={6} padding={12} grow>
      <Ring value={reading?.value ?? 0} min={0} max={max} label={reading ? reading.formatted : '...'} sublabel={reading?.units} />
      <Text value={reading?.name ?? sensor} tone="text-dim" size={12} truncate />
    </Stack>
  );
}

mount(App);
