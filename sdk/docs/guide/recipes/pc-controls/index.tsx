import { mount, useDispatch } from '@hello-nexus/sdk';
import { Stack, Button } from '@hello-nexus/sdk/ui';

function App() {
  const dispatch = useDispatch();
  // Each press opens a confirmation dialog in the Nexus window; nothing runs until the user allows that exact call.
  return (
    <Stack direction="column" justify="center" gap={8} padding={12} grow>
      <Button label="Lock" icon="lock" onPress={() => { void dispatch('system.power', { action: 'lock' }); }} />
      <Button label="Sleep" onPress={() => { void dispatch('system.power', { action: 'sleep' }); }} />
      <Button label="Mute mic" variant="ghost" onPress={() => { void dispatch('system.sendKeys', { keys: 'Ctrl+Shift+M' }); }} />
    </Stack>
  );
}

mount(App);
