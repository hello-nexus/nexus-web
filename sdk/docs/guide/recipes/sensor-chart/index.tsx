import { useEffect } from 'react';
import { mount, useLatest, useLocalState, useSensors, useTick } from '@hello-nexus/sdk';
import { Stack, Text, Chart } from '@hello-nexus/sdk/ui';

interface Reading { type: string; name: string; value: number; formatted: string }

const SAMPLES = 60;

function App() {
  const cpu = useSensors('cpu.*') as Reading[];
  const load = cpu.find((r) => r.type === 'Load' && /total/i.test(r.name)) ?? cpu.find((r) => r.type === 'Load');
  // History lives in useLocalState, which the host keeps across reloads of the tile.
  const [s, set] = useLocalState({ history: [] as number[] });
  const tick = useTick(2000);
  // The effect runs once per tick and reads the newest values through a stable ref.
  const latest = useLatest({ value: load?.value, history: s.history, save: set });
  useEffect(() => {
    const { value, history, save } = latest.current;
    if (value !== undefined) save({ history: [...history, value].slice(-SAMPLES) });
  }, [tick, latest]);
  return (
    <Stack direction="column" gap={6} padding={12} grow>
      <Stack direction="row" align="baseline" justify="between">
        <Text value="CPU load" tone="text-dim" size={12} />
        <Text value={load?.formatted ?? '...'} weight="bold" tabular />
      </Stack>
      <Chart series={[{ values: s.history, tone: 'accent', area: true }]} min={0} max={100} gridlines />
    </Stack>
  );
}

mount(App);
