import { mount, useLocalState } from '@hello-nexus/sdk';
import { Stack, Text, Calendar, DatePicker, Button } from '@hello-nexus/sdk/ui';

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function App() {
  // Days are YYYY-MM-DD strings in the user's local time, so the app never handles time zones.
  const [s, set] = useLocalState({ day: today(), deadline: '' });
  const deadline = s.deadline || s.day;
  return (
    <Stack direction="column" gap={8} padding={12} grow>
      <Calendar selected={s.day} min="2020-01-01" onPick={(day) => set({ day })} />
      <Stack direction="row" gap={8} align="center" justify="between">
        <Text value="Deadline" tone="text-dim" size={12} />
        {/* The popup stays inside the tile, so a small tile shows a short, scrollable month. */}
        <DatePicker value={deadline} min={s.day} ariaLabel="Deadline" onChange={(day) => set({ deadline: day })} />
      </Stack>
      <Stack direction="row" gap={8} align="center" justify="between">
        <Text value={`Picked ${s.day}`} size={12} tabular />
        <Button label="Today" size="sm" onPress={() => set({ day: today() })} />
      </Stack>
    </Stack>
  );
}

mount(App);
