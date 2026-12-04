import { mount, useSettings, useTick } from '@hello-nexus/sdk';
import { Stack, Text, ViewHeader, WorldClock } from '@hello-nexus/sdk/ui';

// An unknown zone makes Intl throw, so a bad entry shows a dash instead of breaking the tile.
function timeIn(zone: string, now: number): string {
  try {
    return new Intl.DateTimeFormat(undefined, { timeZone: zone, hour: '2-digit', minute: '2-digit' }).format(now);
  } catch {
    return '--:--';
  }
}

function Cell() {
  const { zones } = useSettings<{ zones: string }>();
  const now = useTick(10000);
  const list = zones.split(',').map((z) => z.trim()).filter(Boolean).slice(0, 4);
  return (
    <Stack direction="column" justify="center" gap={6} padding={12} grow>
      {list.map((zone) => (
        <Stack key={zone} direction="row" align="baseline" justify="between">
          <Text value={zone.split('/').pop()?.replace(/_/g, ' ') ?? zone} tone="text-dim" size={12} truncate />
          <Text value={timeIn(zone, now)} weight="bold" tabular />
        </Stack>
      ))}
    </Stack>
  );
}

// The page is the same bundle rendered as a full view; "page": true in the manifest opens it.
function Page() {
  return (
    <Stack direction="column" grow>
      <ViewHeader title="World clock" />
      <WorldClock />
    </Stack>
  );
}

mount({ cell: Cell, page: Page });
