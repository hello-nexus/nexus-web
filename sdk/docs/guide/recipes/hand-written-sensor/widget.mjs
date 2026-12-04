// No build step and no import statements: a worker has no import map, so everything
// comes from the host runtime. Elements are React.createElement calls, not JSX.
const { React, UI, SDK } = globalThis.__nexusRuntime;
const { createElement: h } = React;
const { Stack, Text, Ring } = UI;
const { mount, useSensor, useSettings } = SDK;

function App() {
  const { sensor } = useSettings();
  // The reading is an object, not a number, and undefined until the first one arrives.
  const reading = useSensor(sensor);
  return h(
    Stack,
    { direction: 'column', align: 'center', justify: 'center', gap: 6, padding: 12, grow: true },
    h(Ring, { value: reading ? reading.value : 0, min: 0, max: 100, label: reading ? reading.formatted : '...' }),
    h(Text, { value: reading ? reading.name : sensor, tone: 'text-dim', size: 12, truncate: true }),
  );
}

// The only registration. Forgetting it gives a blank tile and no error.
mount(App);
