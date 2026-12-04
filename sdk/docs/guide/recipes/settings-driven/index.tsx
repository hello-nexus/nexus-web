import { useEffect } from 'react';
import { mount, useLocalState, useSensor, useSettings } from '@hello-nexus/sdk';
import { Stack, Text, Ring, Gauge, Bar } from '@hello-nexus/sdk/ui';

interface Settings { sensor: string; style: 'ring' | 'gauge' | 'bar'; max: number; tone: `#${string}`; showName: boolean }
interface Reading { id: string; value: number; formatted: string; units: string; name: string }

function App() {
  // Settings are read only: the user changes them in the Nexus settings pane.
  const { sensor, style, max, tone, showName } = useSettings<Settings>();
  // The setting can be a glob (the default is), and a glob returns whichever matching reading
  // arrived last, so pin the first id that matched and read that exact id from then on.
  const [pin, setPin] = useLocalState({ pattern: '', id: '' });
  const id = pin.pattern === sensor && pin.id ? pin.id : sensor;
  const reading = useSensor(id) as Reading | undefined;
  useEffect(() => {
    if (reading && reading.id !== pin.id) setPin({ pattern: sensor, id: reading.id });
  }, [reading, pin.id, sensor, setPin]);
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
