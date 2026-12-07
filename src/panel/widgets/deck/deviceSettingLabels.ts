type Translate = (key: string) => string;

/**
 * Display names for the service's device-settings registry, keyed by family and
 * field (and option for enums). Every key is spelled out so the locale audit
 * sees it; a field or option the service adds later falls back to its own name
 * until a key lands here.
 */
export const DEVICE_SETTING_FIELD_LABELS: Readonly<Record<string, string>> = {
  'cnvs.disable_connection_animation': 'panel.settings.deck.deviceSetting.fields.cnvs.disable_connection_animation',
  'cnvs.play_when_pc_off': 'panel.settings.deck.deviceSetting.fields.cnvs.play_when_pc_off',
  'display.brightness': 'panel.settings.deck.deviceSetting.fields.display.brightness',
  'keeb.brightness': 'panel.settings.deck.deviceSetting.fields.keeb.brightness',
  'keeb.direction': 'panel.settings.deck.deviceSetting.fields.keeb.direction',
  'keeb.effect': 'panel.settings.deck.deviceSetting.fields.keeb.effect',
  'keeb.speed': 'panel.settings.deck.deviceSetting.fields.keeb.speed',
  'lighting-device.brightness': 'panel.settings.deck.deviceSetting.fields.lighting-device.brightness',
  'lighting-device.power': 'panel.settings.deck.deviceSetting.fields.lighting-device.power',
  'logitech-speaker.eq': 'panel.settings.deck.deviceSetting.fields.logitech-speaker.eq',
  'logitech-speaker.subwoofer': 'panel.settings.deck.deviceSetting.fields.logitech-speaker.subwoofer',
  'logitech-speaker.surround': 'panel.settings.deck.deviceSetting.fields.logitech-speaker.surround',
  'qseries.control_mode': 'panel.settings.deck.deviceSetting.fields.qseries.control_mode',
  'qseries.turbo': 'panel.settings.deck.deviceSetting.fields.qseries.turbo',
  'tryx.brightness': 'panel.settings.deck.deviceSetting.fields.tryx.brightness',
  'tryx.rotation': 'panel.settings.deck.deviceSetting.fields.tryx.rotation',
  'tryx.screen': 'panel.settings.deck.deviceSetting.fields.tryx.screen',
  'tryx.sleep_when_locked': 'panel.settings.deck.deviceSetting.fields.tryx.sleep_when_locked',
};

export const DEVICE_SETTING_OPTION_LABELS: Readonly<Record<string, string>> = {
  'keeb.direction.BottomToTop': 'panel.settings.deck.deviceSetting.options.keeb.direction.BottomToTop',
  'keeb.direction.LeftToRight': 'panel.settings.deck.deviceSetting.options.keeb.direction.LeftToRight',
  'keeb.direction.RightToLeft': 'panel.settings.deck.deviceSetting.options.keeb.direction.RightToLeft',
  'keeb.direction.TopToBottom': 'panel.settings.deck.deviceSetting.options.keeb.direction.TopToBottom',
  'keeb.effect.Breathe': 'panel.settings.deck.deviceSetting.options.keeb.effect.Breathe',
  'keeb.effect.Flow': 'panel.settings.deck.deviceSetting.options.keeb.effect.Flow',
  'keeb.effect.PingPong': 'panel.settings.deck.deviceSetting.options.keeb.effect.PingPong',
  'keeb.effect.Rainbow': 'panel.settings.deck.deviceSetting.options.keeb.effect.Rainbow',
  'keeb.effect.Static': 'panel.settings.deck.deviceSetting.options.keeb.effect.Static',
  'keeb.effect.Wave': 'panel.settings.deck.deviceSetting.options.keeb.effect.Wave',
  'keeb.speed.Energetic': 'panel.settings.deck.deviceSetting.options.keeb.speed.Energetic',
  'keeb.speed.Laidback': 'panel.settings.deck.deviceSetting.options.keeb.speed.Laidback',
  'keeb.speed.Rapid': 'panel.settings.deck.deviceSetting.options.keeb.speed.Rapid',
  'keeb.speed.Slow': 'panel.settings.deck.deviceSetting.options.keeb.speed.Slow',
  'keeb.speed.Standard': 'panel.settings.deck.deviceSetting.options.keeb.speed.Standard',
  'qseries.control_mode.Firmware': 'panel.settings.deck.deviceSetting.options.qseries.control_mode.Firmware',
  'qseries.control_mode.Mix': 'panel.settings.deck.deviceSetting.options.qseries.control_mode.Mix',
  'qseries.control_mode.Motherboard': 'panel.settings.deck.deviceSetting.options.qseries.control_mode.Motherboard',
  'qseries.control_mode.Software': 'panel.settings.deck.deviceSetting.options.qseries.control_mode.Software',
  'tryx.rotation.0': 'panel.settings.deck.deviceSetting.options.tryx.rotation.0',
  'tryx.rotation.180': 'panel.settings.deck.deviceSetting.options.tryx.rotation.180',
  'tryx.rotation.270': 'panel.settings.deck.deviceSetting.options.tryx.rotation.270',
  'tryx.rotation.90': 'panel.settings.deck.deviceSetting.options.tryx.rotation.90',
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
