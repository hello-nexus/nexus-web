import type { DeviceSettingField } from '../../../api/deviceSettings';
import type { DeckDeviceSettingMode, DeckNexusAction } from './types';

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** The mode a freshly picked field starts in: a bool flips, everything else sets. */
export function defaultDeviceSettingMode(field: DeviceSettingField | undefined): DeckDeviceSettingMode {
  return field?.type === 'bool' ? 'toggle' : 'set';
}

/** The modes a field offers: bool can set or toggle, int and enum can set or step. */
export function deviceSettingModes(field: DeviceSettingField | undefined): DeckDeviceSettingMode[] {
  return field?.type === 'bool' ? ['set', 'toggle'] : ['set', 'step'];
}

/**
 * The action fields a key needs to be executable in `mode`: set carries the value the device holds now, step
 * a non-zero amount, toggle nothing. The editor shows exactly these, so what it displays is what is saved.
 */
export function seedDeviceSettingMode(field: DeviceSettingField | undefined, mode: DeckDeviceSettingMode): Pick<DeckNexusAction, 'mode' | 'value' | 'on' | 'item'> {
  if (!field || mode === 'toggle') return { mode };
  if (mode === 'step') return { mode, value: 1 };
  if (field.type === 'int') {
    const current = Number.parseInt(field.value, 10);
    const value = Number.isNaN(current) ? field.min ?? 0 : current;
    return { mode, value: clamp(value, field.min ?? -Infinity, field.max ?? Infinity) };
  }
  if (field.type === 'bool') return { mode, on: field.value === 'true' };
  return { mode, item: field.options?.find(o => o.toLowerCase() === field.value.toLowerCase()) ?? field.options?.[0] };
}
