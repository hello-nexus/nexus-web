import { useEffect, useRef } from 'react';
import { mount, useDispatch, useSensors } from '@hello-nexus/sdk';
import { Stack, Stat } from '@hello-nexus/sdk/ui';

interface Reading { type: string; name: string; value: number; formatted: string }

const LIMIT_C = 90;

function App() {
  const cpu = useSensors('cpu.*') as Reading[];
  const temp = cpu.find((r) => r.type === 'Temperature' && /package|average|total/i.test(r.name)) ?? cpu.find((r) => r.type === 'Temperature');
  const dispatch = useDispatch();
  const hot = useRef(false);
  const value = temp?.value;
  useEffect(() => {
    if (value === undefined) return;
    const over = value >= LIMIT_C;
    // Only the step across the limit notifies, and the alert re-arms once the CPU has cooled back below it.
    if (over && !hot.current) void dispatch('notify.show', { title: 'CPU is hot', body: `The CPU reached ${value.toFixed(0)} degrees.` });
    hot.current = over;
  }, [value, dispatch]);
  return (
    <Stack direction="column" align="center" justify="center" padding={12} grow>
      <Stat label="CPU temp" value={temp?.formatted ?? '...'} />
    </Stack>
  );
}

mount(App);
