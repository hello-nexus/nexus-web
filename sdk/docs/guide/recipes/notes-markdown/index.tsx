import { mount, useLocalState } from '@hello-nexus/sdk';
import { Stack, Scroll, Text, Markdown, Button, PromptDialog, Popover, EmojiPicker } from '@hello-nexus/sdk/ui';

function App() {
  // The title is its own field, so confirming the prompt never touches the body.
  const [s, set] = useLocalState({
    title: 'Notes',
    body: 'Tap **Edit** to rename this note.\n\n- Markdown renders in the host\n- Links open only when they are https',
    editing: false,
    picking: false,
  });
  return (
    <Stack direction="column" gap={8} padding={12} grow>
      <Scroll direction="vertical" grow>
        <Markdown value={`# ${s.title}\n\n${s.body}`} size={13} />
      </Scroll>
      <Stack direction="row" gap={8} justify="end">
        {/* The trigger is a prop and the card content its children; set open false in onClose. */}
        <Popover
          open={s.picking}
          placement="top-end"
          ariaLabel="Add an emoji"
          onClose={() => set({ picking: false })}
          trigger={<Button label="Emoji" size="sm" variant="ghost" onPress={() => set({ picking: !s.picking })} />}
        >
          <EmojiPicker searchable onSelect={(emoji) => set({ body: `${s.body} ${emoji}`, picking: false })} />
        </Popover>
        <Button label="Rename" size="sm" onPress={() => set({ editing: true })} />
      </Stack>
      {/* The user can always cancel; the dialog opens again when editing goes false then true. */}
      <PromptDialog
        open={s.editing}
        title="Rename note"
        initialValue={s.title}
        onConfirm={(v) => set({ title: v, editing: false })}
        onCancel={() => set({ editing: false })}
      />
      <Text value={`${s.body.length} characters`} tone="text-dim" size={11} />
    </Stack>
  );
}

mount(App);
