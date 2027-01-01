// Canvas probe - SDK sandbox fixture. A widget whose <Canvas> renderer runs
// HKDF + AES-GCM and draws; see fixtures/README.md.

import { useState } from 'react';
import { mount } from '@hello-nexus/sdk';
import { Stack, Text, Canvas } from '@hello-nexus/sdk/ui';

function CanvasProbe() {
  const [report, setReport] = useState('pending');
  return (
    <Stack direction="column" gap={4} grow>
      <Canvas renderer="renderer.mjs" onMessage={(data) => setReport(JSON.stringify(data))} />
      <Text value={report} />
    </Stack>
  );
}

mount(CanvasProbe);
