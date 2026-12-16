import { describe, it, expect } from 'vitest';
import type { DeviceSettingField } from '../../../api/deviceSettings';
import { defaultDeviceSettingMode, deviceSettingModes, seedDeviceSettingMode } from './deviceSettingModes';

const int: DeviceSettingField = { name: 'brightness', type: 'int', value: '40', min: 10, max: 100 };
const bool: DeviceSettingField = { name: 'screen', type: 'bool', value: 'true' };
const enm: DeviceSettingField = { name: 'mode', type: 'enum', value: 'wave', options: ['Static', 'Wave', 'Pulse'] };

describe('mode choices', () => {
  it('a bool starts on toggle, the rest on set, and each type offers its own modes', () => {
    expect(defaultDeviceSettingMode(bool)).toBe('toggle');
    expect(defaultDeviceSettingMode(int)).toBe('set');
    expect(defaultDeviceSettingMode(undefined)).toBe('set');
    expect(deviceSettingModes(bool)).toEqual(['set', 'toggle']);
    expect(deviceSettingModes(int)).toEqual(['set', 'step']);
    expect(deviceSettingModes(enm)).toEqual(['set', 'step']);
  });
});

describe('seedDeviceSettingMode', () => {
  it('set carries the value the device holds now, by type', () => {
    expect(seedDeviceSettingMode(int, 'set')).toEqual({ mode: 'set', value: 40 });
    expect(seedDeviceSettingMode(bool, 'set')).toEqual({ mode: 'set', on: true });
    expect(seedDeviceSettingMode({ ...bool, value: 'false' }, 'set')).toEqual({ mode: 'set', on: false });
    expect(seedDeviceSettingMode(enm, 'set')).toEqual({ mode: 'set', item: 'Wave' });
  });

  it('step carries a non-zero amount and toggle carries nothing', () => {
    expect(seedDeviceSettingMode(int, 'step')).toEqual({ mode: 'step', value: 1 });
    expect(seedDeviceSettingMode(enm, 'step')).toEqual({ mode: 'step', value: 1 });
    expect(seedDeviceSettingMode(bool, 'toggle')).toEqual({ mode: 'toggle' });
  });

  it('keeps the seeded int inside the field range', () => {
    expect(seedDeviceSettingMode({ ...int, value: '500' }, 'set')).toEqual({ mode: 'set', value: 100 });
    expect(seedDeviceSettingMode({ ...int, value: 'x' }, 'set')).toEqual({ mode: 'set', value: 10 });
  });
});
