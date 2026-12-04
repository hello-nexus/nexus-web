import { mount, useLocalState, useSettings } from '@hello-nexus/sdk';
import { Stack, Scroll, SettingRow, StatusRow, Toggle, Select, Stepper, Section } from '@hello-nexus/sdk/ui';

interface Settings { title?: string }

const SERVICES = [
  { id: 'sync', name: 'Cloud sync', note: 'Last run 4 minutes ago' },
  { id: 'backup', name: 'Backups', note: 'Next run tonight' },
  { id: 'update', name: 'Updates', note: 'Checked this morning' },
];

function App() {
  const { title = 'Status' } = useSettings<Settings>();
  // The switches and the pickers answer at once; the app stores what the user chose.
  const [s, set] = useLocalState({ enabled: { sync: true, backup: true, update: false } as Record<string, boolean>, every: 15, mode: 'balanced' });
  const running = SERVICES.filter((x) => s.enabled[x.id]).length;
  return (
    <Scroll direction="vertical" gap={8} padding={12} grow>
      <Section title={`${title}: ${running} of ${SERVICES.length} on`} />
      <Stack direction="column" gap={4}>
        {SERVICES.map((x) => (
          <StatusRow
            key={x.id}
            name={x.name}
            note={x.note}
            chip={{ label: s.enabled[x.id] ? 'On' : 'Off', tone: s.enabled[x.id] ? 'good' : 'text-dim' }}
            dimmed={!s.enabled[x.id]}
            toggle={s.enabled[x.id]}
            onToggle={(on) => set({ enabled: { ...s.enabled, [x.id]: on } })}
          />
        ))}
      </Stack>
      <SettingRow label="Check every" description="Minutes between runs" state={{ label: `${s.every} min`, tone: 'neutral' }}>
        <Stepper value={s.every} min={5} max={60} step={5} onChange={(v) => set({ every: v })} />
      </SettingRow>
      <SettingRow label="Mode" description="How hard the services work">
        <Select
          value={s.mode}
          options={[{ value: 'quiet', label: 'Quiet' }, { value: 'balanced', label: 'Balanced' }, { value: 'fast', label: 'Fast' }]}
          onChange={(v) => set({ mode: v })}
        />
      </SettingRow>
      <SettingRow label="Notify on failure">
        <Toggle value={s.enabled.sync} label="Notify on failure" onChange={(on) => set({ enabled: { ...s.enabled, sync: on } })} />
      </SettingRow>
    </Scroll>
  );
}

mount(App);
