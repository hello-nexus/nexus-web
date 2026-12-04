import { useEffect } from 'react';
import { mount, useLocalState, useSensor, useSettings } from '@hello-nexus/sdk';
import { Stack, Text, Ring } from '@hello-nexus/sdk/ui';

interface Settings { sensor: string; max: number }

// useSensor returns the reading object, not a number. It is undefined until the
// first reading arrives, and stays undefined if no sensor matches the id.
interface Reading { id: string; value: number; formatted: string; units: string; name: string }

function App() {
  // The setting is an id or a glob such as "cpu.*.temperature.*". A glob matches several
  // sensors and useSensor returns whichever reading arrived last, so the tile pins the
  // first id that matches and keeps showing that one sensor.
  const { sensor, max } = useSettings<Settings>();
  const [pin, setPin] = useLocalState({ pattern: '', id: '' });
  const id = pin.pattern === sensor && pin.id ? pin.id : sensor;
  const reading = useSensor(id) as Reading | undefined;
  useEffect(() => {
    if (reading && reading.id !== pin.id) setPin({ pattern: sensor, id: reading.id });
  }, [reading, pin.id, sensor, setPin]);
  return (
    <Stack direction="column" align="center" justify="center" gap={6} padding={12} grow>
      <Ring value={reading?.value ?? 0} min={0} max={max} label={reading ? reading.formatted : '...'} sublabel={reading?.units} />
      <Text value={reading?.name ?? sensor} tone="text-dim" size={12} truncate />
    </Stack>
  );
}

mount(App);
