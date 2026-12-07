import type { DeviceSettingField } from '../../../api/deviceSettings';
import type { DeckNexusAction } from './types';

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/**
 * The value a device-setting key writes, by the same rules as the service's
 * executor: set writes the key's value, toggle flips a bool, step moves an int
 * (clamped to its range) or cycles an enum. Null means the key writes nothing.
 */
export function resolveDeviceSettingValue(field: DeviceSettingField, a: DeckNexusAction): number | boolean | string | null {
  const mode = a.mode ?? 'set';
  if (mode === 'toggle') return field.type === 'bool' ? field.value !== 'true' : null;
  if (mode === 'step') {
    const step = a.value ?? 0;
    if (!Number.isFinite(step) || step === 0) return null;
    if (field.type === 'int') {
      const current = Number.parseInt(field.value, 10);
      if (Number.isNaN(current)) return null;
      return clamp(current + Math.round(step), field.min ?? -Infinity, field.max ?? Infinity);
    }
    const options = field.type === 'enum' ? field.options ?? [] : [];
    if (options.length === 0) return null;
    const index = options.findIndex(o => o.toLowerCase() === field.value.toLowerCase());
    const next = index < 0 ? 0 : (((index + (step > 0 ? 1 : -1)) % options.length) + options.length) % options.length;
    return options[next];
  }
  if (field.type === 'int') return a.value === undefined ? null : Math.round(a.value);
  if (field.type === 'bool') return a.on ?? null;
  return a.item ?? null;
}

/** The mode a freshly picked field starts in: a bool flips, everything else sets. */
export function defaultDeviceSettingMode(field: DeviceSettingField | undefined): 'set' | 'toggle' {
  return field?.type === 'bool' ? 'toggle' : 'set';
}

/** The modes a field offers: bool can set or toggle, int and enum can set or step. */
export function deviceSettingModes(field: DeviceSettingField | undefined): ('set' | 'toggle' | 'step')[] {
  return field?.type === 'bool' ? ['set', 'toggle'] : ['set', 'step'];
}
