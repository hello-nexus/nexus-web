import { mount, useHostAction, useLocalState } from '@hello-nexus/sdk';
import { Stack, Tabs, InfoRows, Pager, Empty } from '@hello-nexus/sdk/ui';

interface Device { id: string; name: string; category: string; connected: boolean; firmwareVersion?: string }

const PAGE_SIZE = 6;

function App() {
  const { data } = useHostAction<{ devices: Device[] }>('devices.list', { refreshMs: 5000 });
  const [s, set] = useLocalState({ tab: 'all', page: 0 });
  const all = data?.devices ?? [];
  const shown = s.tab === 'connected' ? all.filter((d) => d.connected) : all;
  const pageCount = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const page = Math.min(s.page, pageCount - 1); // the list can shrink under the current page
  const rows = shown.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
    .map((d) => ({ label: d.name, value: d.firmwareVersion ?? d.category, tone: d.connected ? 'good' as const : 'text-dim' as const }));
  return (
    <Stack direction="column" gap={8} padding={12} grow>
      <Tabs
        value={s.tab}
        tabs={[{ key: 'all', label: `All (${all.length})` }, { key: 'connected', label: 'Connected' }]}
        onChange={(tab) => set({ tab, page: 0 })}
      />
      {rows.length ? <InfoRows rows={rows} variant="list" /> : <Empty title="No devices" icon="plug" compact />}
      <Pager page={page} pageCount={pageCount} onChange={(p) => set({ page: p })} />
    </Stack>
  );
}

mount(App);
