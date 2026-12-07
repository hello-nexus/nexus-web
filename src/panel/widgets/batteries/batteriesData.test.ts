import { describe, expect, it } from 'vitest';
import type { ExtrasComponent } from '../../../hooks/useSensorExtras';
import type { HardwareSensor } from '../../../hooks/useSensors';
import { BATTERIES_PREVIEW } from './batteriesPreviewData';
import { batterySensorNameKey, batteryRows, batteryValueKey, localizeBatterySensors } from './batteriesData';

const parent = { id: 'battery/peripheral/k', name: 'Dev' };
const sensor = (suffix: string, type: string, value: number, formatted: string, name = suffix): HardwareSensor => ({
  id: `battery/peripheral/k/${suffix}`, name, type, value, units: type === 'Level' ? '%' : '', formatted, parent,
});
const component = (sensors: HardwareSensor[], name = 'Dev'): ExtrasComponent => ({ id: 'battery/peripheral/k', name, sensors });

describe('batteryRows', () => {
  it('reads level, charging and state from the peripheral sensors', () => {
    const [row] = batteryRows([component([
      sensor('level', 'Level', 61, '61%'),
      sensor('charging', 'Text', 1, 'Charging'),
      sensor('status', 'Text', 0, 'Connected'),
    ])]);
    expect(row).toEqual({ id: 'battery/peripheral/k', name: 'Dev', percent: 61, charging: true, state: 'connected' });
  });

  it('keeps the last level of an asleep device and never turns it into zero', () => {
    const [row] = batteryRows([component([sensor('level', 'Level', 27, '27%'), sensor('status', 'Text', 1, 'Asleep')])]);
    expect(row.percent).toBe(27);
    expect(row.state).toBe('asleep');
  });

  it('maps every state value and falls back to connected for an unknown one', () => {
    const state = (v: number) => batteryRows([component([sensor('status', 'Text', v, '')])])[0].state;
    expect([0, 1, 2, 3, 9].map(state)).toEqual(['connected', 'asleep', 'off', 'unavailable', 'connected']);
  });

  it('reports no percent when the device has not reported a level', () => {
    const [row] = batteryRows([component([sensor('status', 'Text', 3, 'Unavailable')])]);
    expect(row.percent).toBeNull();
    expect(row.state).toBe('unavailable');
  });

  it('clamps and rounds the level, and ignores a non-finite one', () => {
    const pct = (v: number) => batteryRows([component([sensor('level', 'Level', v, '')])])[0].percent;
    expect([pct(61.4), pct(140), pct(-3), pct(Number.NaN)]).toEqual([61, 100, 0, null]);
  });

  it('accepts a non-peripheral battery by its Level-typed sensor', () => {
    const laptop: HardwareSensor = { id: '/battery/0/charge', name: 'Charge Level', type: 'Level', value: 80, units: '%', formatted: '80%', parent };
    expect(batteryRows([{ id: 'b0', name: 'Laptop', sensors: [laptop] }])[0]).toMatchObject({ percent: 80, charging: false, state: 'connected' });
  });

  it('returns no rows for no batteries and one row per fixture device', () => {
    expect(batteryRows([])).toEqual([]);
    expect(batteryRows(BATTERIES_PREVIEW)).toHaveLength(BATTERIES_PREVIEW.length);
  });
});

describe('battery sensor text keys', () => {
  it('keys the service names by id suffix, then by name', () => {
    expect(batterySensorNameKey({ id: 'battery/peripheral/k/level', name: 'Level' })).toBe('monitoring.battery.name.level');
    expect(batterySensorNameKey({ id: 'battery/peripheral/k/charging', name: 'x' })).toBe('monitoring.battery.name.charging');
    expect(batterySensorNameKey({ id: 'sysfs/bat0', name: 'Status' })).toBe('monitoring.battery.name.status');
    expect(batterySensorNameKey({ id: 'battery/0/voltage', name: 'Voltage' })).toBeNull();
  });

  it('keys each status text of a Text sensor and nothing else', () => {
    const keyOf = (formatted: string, type = 'Text') => batteryValueKey({ type, formatted });
    expect(['Charging', 'Discharging', 'Asleep', 'Off', 'Unavailable', 'Connected'].map(f => keyOf(f))).toEqual([
      'monitoring.battery.value.charging', 'monitoring.battery.value.discharging', 'monitoring.battery.value.asleep',
      'monitoring.battery.value.off', 'monitoring.battery.value.unavailable', 'monitoring.battery.value.connected',
    ]);
    expect(keyOf('Full')).toBeNull();
    expect(keyOf('Charging', 'Level')).toBeNull();
  });

  it('translates names and status text and leaves other sensors untouched', () => {
    const t = (key: string) => `<${key}>`;
    const voltage = sensor('voltage', 'Voltage', 4.1, '4.1 V', 'Voltage');
    const out = localizeBatterySensors([
      sensor('level', 'Level', 61, '61%', 'Level'),
      sensor('status', 'Text', 0, 'Connected', 'Status'),
      voltage,
    ], t);
    expect(out[0]).toMatchObject({ name: '<monitoring.battery.name.level>', formatted: '61%' });
    expect(out[1]).toMatchObject({ name: '<monitoring.battery.name.status>', formatted: '<monitoring.battery.value.connected>' });
    expect(out[2]).toBe(voltage);
  });
});
