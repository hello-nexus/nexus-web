import { useEffect } from 'react';
import { mount, useLatest, useLocalState, useSensors, useTick } from '@hello-nexus/sdk';
import { Stack, Text, Chart, Brush } from '@hello-nexus/sdk/ui';

interface Reading { type: string; name: string; value: number; formatted: string }

const SAMPLE_MS = 2000;
const KEEP = 300;

function App() {
  const cpu = useSensors('cpu.*') as Reading[];
  const load = cpu.find((r) => r.type === 'Load' && /total/i.test(r.name)) ?? cpu.find((r) => r.type === 'Load');
  // Samples carry their own time so the chart x axis is real time, and survive a tile reload.
  const [s, set] = useLocalState({ times: [] as number[], values: [] as number[], from: 0, to: 0 });
  const tick = useTick(SAMPLE_MS);
  const latest = useLatest({ value: load?.value, s, set });
  useEffect(() => {
    const { value, s: cur, set: save } = latest.current;
    if (value === undefined) return;
    save({ times: [...cur.times, Date.now()].slice(-KEEP), values: [...cur.values, value].slice(-KEEP) });
  }, [tick, latest]);

  if (s.times.length < 2) return <Text value="Collecting samples..." tone="text-dim" size={12} />;
  const start = s.times[0];
  const end = s.times[s.times.length - 1];
  // A window of zero means nothing was picked yet: show everything.
  const from = s.to > s.from ? Math.max(s.from, start) : start;
  const to = s.to > s.from ? Math.min(s.to, end) : end;
  const shown = s.times.map((t, i) => i).filter((i) => s.times[i] >= from && s.times[i] <= to);
  return (
    <Stack direction="column" gap={6} padding={12} grow>
      <Text value="CPU load" tone="text-dim" size={12} />
      <Chart
        axes
        height={140}
        unit="%"
        decimals={0}
        yDomain={[0, 100]}
        series={[{ name: 'CPU', tone: 'accent', x: shown.map((i) => s.times[i]), values: shown.map((i) => s.values[i]) }]}
      />
      {/* onChange fires once on release; the strip follows the drag by itself in between. */}
      <Brush
        domain={[start, end]}
        range={[from, to]}
        silhouette={s.times.map((t, i) => ({ t, v: s.values[i] }))}
        edgeLabels
        onChange={([a, b]) => set({ from: a, to: b })}
      />
    </Stack>
  );
}

mount(App);
