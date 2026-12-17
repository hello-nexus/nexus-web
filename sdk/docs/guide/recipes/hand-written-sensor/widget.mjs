// No build step and no import statements: a worker has no import map, so everything
// comes from the host runtime. Elements are React.createElement calls, not JSX.
const { React, UI, SDK } = globalThis.__nexusRuntime;
const { createElement: h, useEffect } = React;
const { Stack, Text, Ring } = UI;
const { mount, useLocalState, useSensor, useSettings, usePreview } = SDK;

function App() {
  const { sensor } = useSettings();
  // A glob returns whichever matching reading arrived last, so pin the first id that matched.
  const [pin, setPin] = useLocalState({ pattern: '', id: '' });
  const id = pin.pattern === sensor && pin.id ? pin.id : sensor;
  // The reading is an object, not a number, and undefined until the first one arrives.
  const live = useSensor(id);
  // The catalog preview has its data stubbed: draw sample values there.
  const reading = usePreview() ? { id: 'sample', name: 'CPU', value: 62, formatted: '62 C' } : live;
  useEffect(() => {
    if (reading && reading.id !== pin.id) setPin({ pattern: sensor, id: reading.id });
  }, [reading, pin.id, sensor]);
  return h(
    Stack,
    { direction: 'column', align: 'center', justify: 'center', gap: 6, padding: 12, grow: true },
    h(Ring, { value: reading ? reading.value : 0, min: 0, max: 100, label: reading ? reading.formatted : '...' }),
    h(Text, { value: reading ? reading.name : sensor, tone: 'text-dim', size: 12, truncate: true }),
  );
}

// The only registration. Forgetting it gives a blank tile and no error.
mount(App);
