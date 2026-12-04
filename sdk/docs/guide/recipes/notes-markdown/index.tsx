import { mount, useLocalState } from '@hello-nexus/sdk';
import { Stack, Scroll, Text, Markdown, Button, PromptDialog, Popover, EmojiPicker } from '@hello-nexus/sdk/ui';

function App() {
  const [s, set] = useLocalState({ note: '# Notes\n\nTap **Edit** to change this text.\n\n- Markdown renders in the host\n- Links open only when they are https', editing: false, picking: false });
  return (
    <Stack direction="column" gap={8} padding={12} grow>
      <Scroll direction="vertical" grow>
        <Markdown value={s.note} size={13} />
      </Scroll>
      <Stack direction="row" gap={8} justify="end">
        {/* Popover takes the trigger first, then the content; set open false in onClose. */}
        <Popover open={s.picking} placement="top-end" ariaLabel="Add an emoji" onClose={() => set({ picking: false })}>
          <Button label="Emoji" size="sm" variant="ghost" onPress={() => set({ picking: !s.picking })} />
          <EmojiPicker searchable onSelect={(emoji) => set({ note: `${s.note} ${emoji}`, picking: false })} />
        </Popover>
        <Button label="Edit" size="sm" onPress={() => set({ editing: true })} />
      </Stack>
      {/* The user can always cancel; the dialog opens again when editing goes false then true. */}
      <PromptDialog
        open={s.editing}
        title="Edit note"
        message="One line of text or markdown."
        initialValue={s.note.split('\n')[0]}
        required={false}
        onConfirm={(v) => set({ note: v, editing: false })}
        onCancel={() => set({ editing: false })}
      />
      <Text value={`${s.note.length} characters`} tone="text-dim" size={11} />
    </Stack>
  );
}

mount(App);
