import type { WingmanWidget } from '../../../api/wingmanWidgets';

/** Dispatch actions a Wingman widget can request, as the service allows them. */
export const WINGMAN_WIDGET_ACTIONS = [
  'screentime.today', 'displays.list', 'displays.panelVariant', 'displays.setBrightness', 'devices.list',
  'cooling.state', 'cooling.profiles', 'cooling.applyProfile', 'cooling.presets', 'cooling.applyPreset', 'cooling.setFanSpeed',
  'cooling.releaseFan', 'profiles.list', 'profiles.switch', 'lighting.state', 'lighting.brightness', 'lighting.setBrightness', 'lighting.setColor', 'lighting.setMode',
  'lighting.effects', 'lighting.setEffect', 'lighting.presets', 'lighting.applyPreset', 'media.nowPlaying', 'media.transport',
  'media.seek', 'media.setVolume', 'audio.volume', 'audio.setMute', 'audio.mic', 'audio.setMicMute', 'audio.mixer', 'audio.setAppVolume',
  'audio.setAppMute', 'audio.devices', 'audio.setDefaultOutput', 'audio.setDefaultInput', 'system.specs',
  'focus.state', 'focus.setActive', 'lighting.devices', 'lighting.setDevicePower', 'lighting.setDeviceBrightness', 'fps.current', 'fps.sessions',
  'panel.pages', 'panel.activatePage', 'streamdeck.pages', 'streamdeck.setPage', 'homeAssistant.entities', 'homeAssistant.setEntity',
  'obs.status', 'obs.toggleRecording', 'obs.toggleStreaming', 'obs.setScene',
  'system.power', 'system.shortcuts', 'system.launchShortcut', 'system.launch', 'system.sendKeys', 'system.sendText', 'notify.show',
] as const;

type Translate = (key: string) => string;

/** Plain-language label for an action; an action the web does not know yet shows its own name. */
export function actionLabel(t: Translate, action: string): string {
  if (!(WINGMAN_WIDGET_ACTIONS as readonly string[]).includes(action)) return action;
  return t(`wingman.widgets.action.${action}`);
}

/** Widgets that have something waiting for the user's approval. */
export function widgetsAwaitingApproval(widgets: readonly WingmanWidget[]): WingmanWidget[] {
  return widgets.filter(w => w.pending.hosts.length > 0 || w.pending.actions.length > 0);
}
