import { describe, it, expect } from 'vitest';
import en from '../../../locales/en.json';
import { DEVICE_SETTING_FIELD_LABELS, DEVICE_SETTING_OPTION_LABELS, deviceSettingFieldLabel, deviceSettingOptionLabel } from './deviceSettingLabels';

const translations = en as Record<string, string>;

// The registered families and fields live in the service's C# adapters, which a web test cannot read, so this
// pins the web side: every label entry names a real key, and the table covers the fields known at the time of writing.
describe('device setting labels', () => {
  it('every label key exists in en.json', () => {
    const keys = [...Object.values(DEVICE_SETTING_FIELD_LABELS), ...Object.values(DEVICE_SETTING_OPTION_LABELS)];
    expect(keys.filter(k => !(k in translations))).toEqual([]);
  });

  it('covers every field the service registers today', () => {
    const registered = [
      'cnvs.disable_connection_animation', 'cnvs.play_when_pc_off', 'display.brightness',
      'keeb.brightness', 'keeb.direction', 'keeb.effect', 'keeb.speed',
      'lighting-device.brightness', 'lighting-device.power',
      'logitech-speaker.eq', 'logitech-speaker.subwoofer', 'logitech-speaker.surround',
      'qseries.control_mode', 'qseries.turbo',
      'tryx.brightness', 'tryx.rotation', 'tryx.screen', 'tryx.sleep_when_locked',
    ];
    expect(registered.filter(f => !(f in DEVICE_SETTING_FIELD_LABELS))).toEqual([]);
    expect(Object.keys(DEVICE_SETTING_FIELD_LABELS).sort()).toEqual([...registered].sort());
  });

  it('covers every enum option the service registers today', () => {
    const options = {
      'keeb.effect': ['Static', 'Breathe', 'Rainbow', 'Wave', 'Flow', 'PingPong'],
      'keeb.speed': ['Rapid', 'Energetic', 'Standard', 'Laidback', 'Slow'],
      'keeb.direction': ['LeftToRight', 'RightToLeft', 'TopToBottom', 'BottomToTop'],
      'tryx.rotation': ['0', '90', '180', '270'],
      'qseries.control_mode': ['Software', 'Motherboard', 'Firmware', 'Mix'],
    };
    const missing = Object.entries(options).flatMap(([field, list]) => list.map(o => `${field}.${o}`)).filter(k => !(k in DEVICE_SETTING_OPTION_LABELS));
    expect(missing).toEqual([]);
  });

  it('falls back to the service name for a field or option with no key', () => {
    const t = (key: string) => key;
    expect(deviceSettingFieldLabel(t, 'newfamily', 'warp_speed')).toBe('warp_speed');
    expect(deviceSettingOptionLabel(t, 'tryx', 'rotation', '45')).toBe('45');
    // A translator that does know the key wins over the fallback.
    expect(deviceSettingFieldLabel(k => (k === 'devices.tryx.screenOn' ? 'Screen' : k), 'tryx', 'screen')).toBe('Screen');
  });
});
