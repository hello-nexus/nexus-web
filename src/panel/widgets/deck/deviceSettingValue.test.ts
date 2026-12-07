import { describe, it, expect } from 'vitest';
import type { DeviceSettingField } from '../../../api/deviceSettings';
import { defaultDeviceSettingMode, deviceSettingModes, resolveDeviceSettingValue } from './deviceSettingValue';
import type { DeckNexusAction } from './types';

const act = (patch: Partial<DeckNexusAction>): DeckNexusAction => ({ op: 'deviceSetting', deviceId: 'd', settingId: 's', ...patch });
const int: DeviceSettingField = { name: 'brightness', type: 'int', value: '40', min: 10, max: 100 };
const bool: DeviceSettingField = { name: 'screen', type: 'bool', value: 'true' };
const enm: DeviceSettingField = { name: 'mode', type: 'enum', value: 'Static', options: ['Static', 'Wave', 'Pulse'] };

describe('resolveDeviceSettingValue', () => {
  it('set writes the key value by field type, and nothing when the key carries none', () => {
    expect(resolveDeviceSettingValue(int, act({ value: 70.4 }))).toBe(70);
    expect(resolveDeviceSettingValue(bool, act({ on: false }))).toBe(false);
    expect(resolveDeviceSettingValue(enm, act({ item: 'Wave' }))).toBe('Wave');
    expect(resolveDeviceSettingValue(int, act({}))).toBeNull();
    expect(resolveDeviceSettingValue(bool, act({}))).toBeNull();
    expect(resolveDeviceSettingValue(enm, act({}))).toBeNull();
  });

  it('toggle flips a bool from its current value and refuses other types', () => {
    expect(resolveDeviceSettingValue(bool, act({ mode: 'toggle' }))).toBe(false);
    expect(resolveDeviceSettingValue({ ...bool, value: 'false' }, act({ mode: 'toggle' }))).toBe(true);
    expect(resolveDeviceSettingValue(int, act({ mode: 'toggle' }))).toBeNull();
  });

  it('step moves an int and clamps to its range', () => {
    expect(resolveDeviceSettingValue(int, act({ mode: 'step', value: 15 }))).toBe(55);
    expect(resolveDeviceSettingValue(int, act({ mode: 'step', value: -15 }))).toBe(25);
    expect(resolveDeviceSettingValue(int, act({ mode: 'step', value: 500 }))).toBe(100);
    expect(resolveDeviceSettingValue(int, act({ mode: 'step', value: -500 }))).toBe(10);
  });

  it('step cycles an enum both ways and wraps', () => {
    expect(resolveDeviceSettingValue(enm, act({ mode: 'step', value: 1 }))).toBe('Wave');
    expect(resolveDeviceSettingValue(enm, act({ mode: 'step', value: -1 }))).toBe('Pulse');
    expect(resolveDeviceSettingValue({ ...enm, value: 'pulse' }, act({ mode: 'step', value: 1 }))).toBe('Static');
  });

  it('step needs a non-zero amount and a steppable field', () => {
    expect(resolveDeviceSettingValue(int, act({ mode: 'step' }))).toBeNull();
    expect(resolveDeviceSettingValue(bool, act({ mode: 'step', value: 1 }))).toBeNull();
  });
});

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
