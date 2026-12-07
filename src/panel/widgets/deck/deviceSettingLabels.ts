type Translate = (key: string) => string;

/**
 * Display names for the service's device-settings registry, keyed by family and
 * field (and option for enums). Every key is spelled out so the locale audit
 * sees it; a field or option the service adds later falls back to its own name
 * until a key lands here.
 */
export const DEVICE_SETTING_FIELD_LABELS: Readonly<Record<string, string>> = {
  'cnvs.disable_connection_animation': 'devices.cnvs.disableConnectionAnimation',
  'cnvs.play_when_pc_off': 'devices.cnvs.keepLedsOnWhenPcOff',
  'display.brightness': 'panel.controlCenter.brightness',
  'keeb.brightness': 'keeb.settings.brightness',
  'keeb.direction': 'keeb.settings.direction',
  'keeb.effect': 'keeb.settings.effect',
  'keeb.speed': 'keeb.settings.speed',
  'lighting-device.brightness': 'lighting.devices.brightness',
  'lighting-device.power': 'lighting.controls.param.power',
  'logitech-speaker.eq': 'devices.logitechSpeaker.equalizer',
  'logitech-speaker.subwoofer': 'devices.logitechSpeaker.subwoofer',
  'logitech-speaker.surround': 'devices.logitechSpeaker.surround',
  'qseries.control_mode': 'panel.settings.deck.deviceSetting.fields.qseries.control_mode',
  'qseries.turbo': 'devices.q60.turbo',
  'tryx.brightness': 'devices.tryx.brightness',
  'tryx.rotation': 'devices.tryx.rotation',
  'tryx.screen': 'devices.tryx.screenOn',
  'tryx.sleep_when_locked': 'devices.lcd.sleepWhenLocked',
};

export const DEVICE_SETTING_OPTION_LABELS: Readonly<Record<string, string>> = {
  'keeb.direction.BottomToTop': 'keeb.dir.BottomToTop',
  'keeb.direction.LeftToRight': 'keeb.dir.LeftToRight',
  'keeb.direction.RightToLeft': 'keeb.dir.RightToLeft',
  'keeb.direction.TopToBottom': 'keeb.dir.TopToBottom',
  'keeb.effect.Breathe': 'keeb.fx.Breathe',
  'keeb.effect.Flow': 'keeb.fx.Flow',
  'keeb.effect.PingPong': 'keeb.fx.PingPong',
  'keeb.effect.Rainbow': 'keeb.fx.Rainbow',
  'keeb.effect.Static': 'keeb.fx.Static',
  'keeb.effect.Wave': 'keeb.fx.Wave',
  'keeb.speed.Energetic': 'keeb.speed.Energetic',
  'keeb.speed.Laidback': 'keeb.speed.LaidBack',
  'keeb.speed.Rapid': 'keeb.speed.Rapid',
  'keeb.speed.Slow': 'keeb.speed.Slow',
  'keeb.speed.Standard': 'keeb.speed.Standard',
  'qseries.control_mode.Firmware': 'panel.settings.deck.deviceSetting.options.qseries.control_mode.Firmware',
  'qseries.control_mode.Mix': 'panel.settings.deck.deviceSetting.options.qseries.control_mode.Mix',
  'qseries.control_mode.Motherboard': 'panel.settings.deck.deviceSetting.options.qseries.control_mode.Motherboard',
  'qseries.control_mode.Software': 'panel.settings.deck.deviceSetting.options.qseries.control_mode.Software',
  'tryx.rotation.0': 'devices.tryx.rotation0',
  'tryx.rotation.180': 'devices.tryx.rotation180',
  'tryx.rotation.270': 'devices.tryx.rotation270',
  'tryx.rotation.90': 'devices.tryx.rotation90',
};

export function deviceSettingFieldLabel(t: Translate, family: string, field: string): string {
  const key = DEVICE_SETTING_FIELD_LABELS[`${family}.${field}`];
  return translated(t, key, field);
}

export function deviceSettingOptionLabel(t: Translate, family: string, field: string, option: string): string {
  const key = DEVICE_SETTING_OPTION_LABELS[`${family}.${field}.${option}`];
  return translated(t, key, option);
}

// The translator returns the key itself for one it does not know, so that reads as missing.
function translated(t: Translate, key: string | undefined, fallback: string): string {
  if (!key) return fallback;
  const text = t(key);
  return text === key ? fallback : text;
}
