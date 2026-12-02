// No build step: this file is the shipped bundle. It has no import statements,
// because a worker has no import map. Everything comes from the host runtime.
const { React, UI, SDK } = globalThis.__nexusRuntime;
const { createElement: h } = React;
const { Stack, Text } = UI;
const { mount, useTick } = SDK;

function App() {
  const now = useTick(1000);
  const d = new Date(now);
  const two = (n) => String(n).padStart(2, '0');
  return h(
    Stack,
    { direction: 'column', align: 'center', justify: 'center', gap: 4, grow: true },
    h(Text, { value: `${two(d.getHours())}:${two(d.getMinutes())}`, size: '2.6em', weight: 'black', tabular: true }),
    h(Text, { value: d.toLocaleDateString(), tone: 'text-dim', size: 12 }),
  );
}

// The only registration. Forgetting this line gives a blank tile and no error.
mount(App);
