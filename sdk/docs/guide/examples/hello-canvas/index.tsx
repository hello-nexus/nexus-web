import { mount, useLocalState } from '@hello-nexus/sdk';
import { Canvas, Stack, Button } from '@hello-nexus/sdk/ui';

// The widget owns state and layout; the renderer only draws. props are sent to the
// renderer on start and on every change, so keep them small and JSON-serializable.
function App() {
  const [s, set] = useLocalState({ hue: 0.6 });
  return (
    <Stack direction="column" gap={8} padding={8} grow>
      <Canvas renderer="renderer.mjs" props={{ hue: s.hue }} />
      <Button label="Next color" onPress={() => set({ hue: (s.hue + 0.15) % 1 })} />
    </Stack>
  );
}

mount(App);
