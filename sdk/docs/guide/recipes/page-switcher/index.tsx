import { mount, useDispatch, useHostAction } from '@hello-nexus/sdk';
import { Stack, Text, ChipGroup, Button, Empty } from '@hello-nexus/sdk/ui';

interface Panels { panels: { id: string; name: string; activePageId?: string; pages: { id: string; name: string }[] }[] }
interface Decks { decks: { id: string; name: string; connected: boolean; page: number; pageCount: number }[] }

function App() {
  const panels = useHostAction<Panels>('panel.pages', { refreshMs: 5000 }).data;
  // All four actions are desktop only: on a paired phone the service refuses them, the call returns null and neither list loads.
  const decks = useHostAction<Decks>('streamdeck.pages', { refreshMs: 3000 }).data;
  const dispatch = useDispatch();
  if (!panels) return <Empty title="Reading pages" icon="monitor" compact />;
  return (
    <Stack direction="column" gap={8} padding={12} grow>
      {panels.panels.map((p) => (
        <Stack key={p.id} direction="column" gap={4}>
          <Text value={p.name} size={12} />
          <ChipGroup
            value={p.activePageId}
            options={p.pages.map((g) => ({ key: g.id, label: g.name }))}
            onChange={(page) => { void dispatch('panel.activatePage', { panel: p.id, page }); }}
            wrap
          />
        </Stack>
      ))}
      {(decks?.decks ?? []).filter((d) => d.connected).map((d) => (
        <Stack key={d.id} direction="row" align="center" gap={8}>
          <Text value={`${d.name}: ${d.page + 1} of ${d.pageCount}`} size={12} />
          <Button icon="chevron-left" variant="ghost" onPress={() => { void dispatch('streamdeck.setPage', { deck: d.id, page: Math.max(d.page - 1, 0) }); }} />
          <Button icon="chevron-right" variant="ghost" onPress={() => { void dispatch('streamdeck.setPage', { deck: d.id, page: Math.min(d.page + 1, d.pageCount - 1) }); }} />
        </Stack>
      ))}
    </Stack>
  );
}

mount(App);
