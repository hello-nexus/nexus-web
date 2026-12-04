import { mount, useHostAction, useLocalState } from '@hello-nexus/sdk';
import { Stack, Text, Badge, ViewHeader, Scroll, Spinner, Empty } from '@hello-nexus/sdk/ui';

interface DeviceList { devices: { id: string; name: string; connected: boolean }[] }
interface DisplayList { displays: { id: string; name: string }[] }

// The tile: shown in the panel grid. Pressing it opens the page (the host does that
// because the manifest sets "page": true).
function Cell() {
  const { data } = useHostAction<DeviceList>('devices.list', { refreshMs: 10000 });
  const count = data?.devices.filter((d) => d.connected).length ?? 0;
  return (
    <Stack direction="column" align="center" justify="center" gap={4} grow>
      <Text value={String(count)} size="2.4em" weight="black" tabular />
      <Text value="devices connected" tone="text-dim" size={12} />
    </Stack>
  );
}

// The page: the same bundle, rendered a second time as an expanded view.
function Page() {
  const [state, set] = useLocalState({ tab: 'devices' });
  const devices = useHostAction<DeviceList>('devices.list', { refreshMs: 5000 });
  const displays = useHostAction<DisplayList>('displays.list', { refreshMs: 5000 });
  const active = state.tab === 'devices' ? devices : displays;
  const rows: { id: string; name: string; connected?: boolean }[] =
    (state.tab === 'devices' ? devices.data?.devices : displays.data?.displays) ?? [];
  return (
    <Stack direction="column" grow>
      <ViewHeader
        title="Hello Page"
        tabs={[{ key: 'devices', label: 'Devices' }, { key: 'displays', label: 'Displays' }]}
        activeTab={state.tab}
        onChange={(tab) => set({ tab })}
      />
      <Scroll grow padding={16} gap={8}>
        {active.loading ? <Spinner /> : null}
        {!active.loading && rows.length === 0 ? <Empty title="Nothing found" hint="Nothing was reported by Nexus." icon="search" /> : null}
        {rows.map((row) => (
          <Stack key={row.id} direction="row" align="center" justify="between">
            <Text value={row.name} />
            {row.connected !== undefined ? <Badge label={row.connected ? 'Connected' : 'Offline'} tone={row.connected ? 'good' : 'text-dim'} /> : null}
          </Stack>
        ))}
      </Scroll>
    </Stack>
  );
}

mount({ cell: Cell, page: Page });
