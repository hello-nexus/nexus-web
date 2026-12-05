import { useState } from 'react';
import { mount, useHostAction, useTopic } from '@hello-nexus/sdk';
import { Stack, Stat, Text, Empty } from '@hello-nexus/sdk/ui';

interface Fps { supported: boolean; active: boolean; fps?: number }
interface Sessions { sessions: { id: string; name: string; startedUtcMs: number; endedUtcMs: number; avgFps: number }[] }

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function App() {
  // Subscribing to fps.current is what makes Nexus measure: the trace runs while a tile uses it and stops after.
  const live = useTopic<Fps>('fps.current').data;
  // Read once, so the arguments stay the same between renders; the range reaches far enough ahead to include the session in progress.
  const [from] = useState(() => Math.floor(Date.now() / HOUR_MS) * HOUR_MS - DAY_MS);
  const recent = useHostAction<Sessions>('fps.sessions', { args: { from, to: from + 3 * DAY_MS, limit: 5 }, refreshMs: 60000 }).data;
  if (!live) return <Empty title="Reading frame rate" icon="gauge" compact />;
  if (!live.supported) return <Empty title="Frame rate is not available here" icon="gauge" compact />;
  const last = recent?.sessions[recent.sessions.length - 1];
  return (
    <Stack direction="column" justify="center" gap={4} padding={12} grow>
      <Stat label="FPS" value={live.active && live.fps !== undefined ? Math.round(live.fps) : '--'} />
      {last ? <Text value={`${last.name}: ${Math.round(last.avgFps)} avg`} size={12} /> : null}
    </Stack>
  );
}

mount(App);
