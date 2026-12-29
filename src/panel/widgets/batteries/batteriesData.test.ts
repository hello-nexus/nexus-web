import { describe, expect, it } from 'vitest';
import type { ExtrasComponent } from '../../../hooks/useSensorExtras';
import type { HardwareSensor } from '../../../hooks/useSensors';
import { BATTERIES_PREVIEW } from './batteriesPreviewData';
import { batteryCaptionName, batteryLevelDecimals, isLowBattery, batterySensorNameKey, batterySensorOptionLabel, batteryRows, rowLabelKey, batteryValueKey, localizeBatterySensors, localizeBatteryValue, peripheralLevelText } from './batteriesData';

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
    expect(row).toEqual({ id: 'battery/peripheral/k', name: 'Dev', percent: 61, charging: true, state: 'connected', levelKey: null, levelText: null, levelId: 'battery/peripheral/k/level', levelValue: 61 });
  });

  it('shows charging instead of a percent while the level is flagged charging, and the percent again once unplugged', () => {
    const level = { ...sensor('level', 'Level', 1, 'Charging'), charging: true };
    const [row] = batteryRows([component([level, sensor('charging', 'Text', 1, 'Charging')])]);
    expect(row).toMatchObject({ percent: null, charging: true });
    expect(rowLabelKey(row)).toBe('monitoring.battery.value.charging');
    const t = (k: string) => `<${k}>`;
    expect(localizeBatteryValue(level, t)).toBe('<monitoring.battery.value.charging>');
    expect(localizeBatterySensors([level], t)[0].formatted).toBe('<monitoring.battery.value.charging>');
    const [unplugged] = batteryRows([component([sensor('level', 'Level', 99, '99%'), sensor('charging', 'Text', 0, 'Discharging')])]);
    expect(unplugged).toMatchObject({ percent: 99, charging: false });
    expect(localizeBatteryValue(sensor('level', 'Level', 99, '99%'), t)).toBe('99%');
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

  describe('coarse level words', () => {
    const xbox = (formatted: string, value: number, id = 'battery/peripheral/xbox-0a1b2c3d/level'): HardwareSensor => ({
      id, name: 'Level', type: 'Level', value, units: '%', formatted, parent,
    });
    const t = (key: string) => `<${key}>`;

    it('keys each level word of a peripheral Level sensor', () => {
      expect(['Critical', 'Low', 'Medium', 'Full'].map(w => batteryValueKey(xbox(w, 0)))).toEqual([
        'monitoring.battery.value.critical', 'monitoring.battery.value.low',
        'monitoring.battery.value.medium', 'monitoring.battery.value.full',
      ]);
    });

    it('shows the service text of a coarse sensor as-is and keeps the value for the bar', () => {
      const coarse = { ...xbox('Médio', 85), coarse: true };
      expect(batteryValueKey(coarse)).toBeNull();
      expect(peripheralLevelText(coarse, t)).toBe('Médio');
      expect(localizeBatteryValue(coarse, t)).toBe('Médio');
      const [row] = batteryRows([{ id: 'battery/peripheral/xbox-0a1b2c3d', name: 'Xbox', sensors: [coarse] }]);
      expect(row).toMatchObject({ percent: 85, levelText: 'Médio', levelKey: null });
    });

    it('never infers a word from the reading: an exact percent on a controller id stays a percent', () => {
      expect(batteryValueKey(xbox('57%', 57))).toBeNull();
      expect(batteryValueKey(xbox('', 40))).toBeNull();
      expect(localizeBatteryValue(xbox('57%', 57), t)).toBe('57%');
      const [row] = batteryRows([{ id: 'battery/peripheral/xbox-0a1b2c3d', name: 'Xbox', sensors: [xbox('57%', 57)] }]);
      expect(row).toMatchObject({ percent: 57, levelKey: null, levelText: null });
      expect(peripheralLevelText(xbox('57%', 57), t)).toBeNull();
    });

    it('leaves exact percents, other peripherals and non-peripheral sensors alone', () => {
      expect(batteryValueKey(xbox('63%', 63, 'battery/peripheral/k/level'))).toBeNull();
      expect(batteryValueKey(xbox('Low', 40, 'battery/internal/level'))).toBeNull();
      expect(batteryValueKey({ type: 'Level', formatted: 'Low' })).toBeNull();
    });

    it('localizes the shown value of peripheral sensors only', () => {
      expect(localizeBatteryValue(xbox('Medium', 70), t)).toBe('<monitoring.battery.value.medium>');
      expect(localizeBatteryValue(xbox('63%', 63, 'battery/peripheral/k/level'), t)).toBe('63%');
      expect(localizeBatteryValue(sensor('charging', 'Text', 1, 'Charging'), t)).toBe('<monitoring.battery.value.charging>');
      const other: HardwareSensor = { id: 'cpu/fan', name: 'Mode', type: 'Text', value: 0, units: '', formatted: 'Off', parent };
      expect(localizeBatteryValue(other, t)).toBe('Off');
    });

    it('gives the row a level key and keeps the nominal percent for the gauge', () => {
      const [row] = batteryRows([{ id: 'battery/peripheral/xbox-0a1b2c3d', name: 'Xbox', sensors: [xbox('Medium', 70)] }]);
      expect(row).toMatchObject({ percent: 70, levelKey: 'monitoring.battery.value.medium', levelText: null });
      const [plain] = batteryRows([component([sensor('level', 'Level', 61, '61%')])]);
      expect(plain.levelKey).toBeNull();
    });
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

describe('charge sensor choice', () => {
  const lvl = (id: string, name: string, value: number): HardwareSensor => ({ id, name, type: 'Level', value, units: '%', formatted: `${value}%`, parent });

  it('never reads a health or degradation level as charge', () => {
    const rows = batteryRows([{ id: 'battery/0', name: 'Laptop', sensors: [lvl('battery/0/health', 'Capacity Health', 92), lvl('b/degr', 'Degradation Level', 8), lvl('b/charge', 'Charge Level', 55)] }]);
    expect(rows[0].percent).toBe(55);
    const only = batteryRows([{ id: 'battery/0', name: 'Laptop', sensors: [lvl('battery/0/health', 'Capacity Health', 92), lvl('b/degr', 'Degradation Level', 8)] }]);
    expect(only[0].percent).toBeNull();
  });
});

describe('rowLabelKey', () => {
  const row = (over: Partial<ReturnType<typeof batteryRows>[number]>) => ({ id: 'x', name: 'X', percent: 50, charging: false, state: 'connected' as const, ...over });

  it('prefers the state, then charging, and says connected when there is no level to draw', () => {
    expect(rowLabelKey(row({ state: 'asleep' }))).toBe('monitoring.battery.value.asleep');
    expect(rowLabelKey(row({ charging: true }))).toBe('monitoring.battery.value.charging');
    expect(rowLabelKey(row({ percent: null }))).toBe('monitoring.battery.value.connected');
    expect(rowLabelKey(row({}))).toBeNull();
  });
});

describe('batterySensorOptionLabel', () => {
  const s = { id: 'battery/peripheral/k/level', name: 'Level', type: 'Level' };

  it('names the device and translates the sensor name for a peripheral', () => {
    expect(batterySensorOptionLabel(s, 'Dev')).toBe('Dev: Level (Level)');
    expect(batterySensorOptionLabel(s, 'Dev', key => `<${key}>`)).toBe('Dev: <monitoring.battery.name.level> (<monitoring.sensorType.level>)');
  });

  it('keeps the bare label for a laptop battery', () => {
    const laptop = { id: '/battery/0/charge', name: 'Charge Level', type: 'Level' };
    expect(batterySensorOptionLabel(laptop, 'Laptop', key => `<${key}>`)).toBe('Charge Level (<monitoring.sensorType.level>)');
  });
});

describe('peripheral sensor names read apart from their type', () => {
  const locales = import.meta.glob('../../../locales/*.json', { eager: true, import: 'default' }) as Record<string, Record<string, string>>;

  it('keys a service name on its id suffix, so the old and the new service name both resolve', () => {
    expect(batterySensorNameKey({ id: 'battery/peripheral/k/level', name: 'Charge Level' })).toBe('monitoring.battery.name.level');
    expect(batterySensorNameKey({ id: 'battery/peripheral/k/level', name: 'Level' })).toBe('monitoring.battery.name.level');
    expect(batterySensorNameKey({ id: 'battery/peripheral/k/charging', name: 'Charge State' })).toBe('monitoring.battery.name.charging');
    expect(batterySensorNameKey({ id: 'battery/peripheral/k/charging', name: 'Charging' })).toBe('monitoring.battery.name.charging');
  });

  it('never repeats the translated type word as the translated level name, in any locale', () => {
    expect(Object.keys(locales)).toHaveLength(17);
    for (const [file, dict] of Object.entries(locales)) {
      expect(dict['monitoring.battery.name.level'], file).not.toBe(dict['monitoring.sensorType.level']);
      expect(dict['monitoring.battery.name.charging'], file).not.toBe(dict['monitoring.battery.name.status']);
      expect(dict['monitoring.battery.name.charging'], file).not.toBe(dict['monitoring.battery.value.charging']);
    }
  });

  it('shows "Charge Level" once in the English picker label', () => {
    const level = { id: 'battery/peripheral/k/level', name: 'Charge Level', type: 'Level' };
    expect(batterySensorOptionLabel(level, 'Xbox Wireless Controller')).toBe('Xbox Wireless Controller: Charge Level (Level)');
  });
});

describe('battery captions, decimals and low rows', () => {
  const t = (k: string) => `<${k}>`;

  it('names the device for a level and pairs it with the translated name otherwise', () => {
    expect(batteryCaptionName(sensor('level', 'Level', 61, '61%'), t)).toBe('Dev');
    expect(batteryCaptionName(sensor('charging', 'Text', 1, 'Charging', 'Charge State'), t)).toBe('Dev: <monitoring.battery.name.charging>');
    const other: HardwareSensor = { id: 'cpu/load', name: 'CPU Total', type: 'Load', value: 1, units: '%', formatted: '1%', parent };
    expect(batteryCaptionName(other, t)).toBeNull();
  });

  it('gives every battery level whole numbers and leaves other sensors to the type rule', () => {
    expect(batteryLevelDecimals({ id: 'battery/peripheral/k/level', type: 'Level' })).toBe(0);
    expect(batteryLevelDecimals({ id: 'battery/internal/level', type: 'Level' })).toBe(0);
    expect(batteryLevelDecimals({ id: '/battery/0/level/0', type: 'Level', name: 'Charge Level' })).toBe(0);
    expect(batteryLevelDecimals({ id: '/battery/0/level/1', type: 'Level', name: 'Degradation Level' })).toBeUndefined();
    expect(batteryLevelDecimals({ id: 'battery/0/health', type: 'Level', name: 'Capacity Health' })).toBeUndefined();
    expect(batteryLevelDecimals({ id: 'gpu/level', type: 'Level' })).toBeUndefined();
    const t = (k: string) => k;
    expect(localizeBatteryValue({ id: '/battery/0/level/0', type: 'Level', name: 'Charge Level', value: 87.4, formatted: '87.4 %' }, t)).toBe('87 %');
    expect(localizeBatteryValue({ id: 'battery/peripheral/k/level', type: 'Level', value: 61.5, formatted: '61.5%' }, t)).toBe('62%');
  });

  it('reads low under the rule limit, else the preset, and never while charging or asleep', () => {
    const [row] = batteryRows([component([sensor('level', 'Level', 15, '15%')])]);
    expect(isLowBattery(row, [])).toBe(true);
    expect(isLowBattery({ ...row, percent: 20, levelValue: 20 }, [])).toBe(false);
    expect(isLowBattery({ ...row, percent: 20, levelValue: 19.6 }, [])).toBe(true);
    expect(isLowBattery(row, [{ enabled: true, low: 10, sensor: { id: 'battery/peripheral/k/level' } as never }])).toBe(false);
    expect(isLowBattery(row, [{ enabled: false, low: 10, sensor: { id: 'battery/peripheral/k/level' } as never }])).toBe(true);
    expect(isLowBattery({ ...row, charging: true }, [])).toBe(false);
    expect(isLowBattery({ ...row, state: 'asleep' }, [])).toBe(false);
  });

  it('includes the limit for a coarse level, whose reading is the top of its step', () => {
    const coarse = (value: number) => batteryRows([component([{ ...sensor('level', 'Level', value, 'Word'), coarse: true }])])[0];
    expect(isLowBattery(coarse(20), [])).toBe(true);
    expect(isLowBattery(coarse(55), [])).toBe(false);
    expect(isLowBattery(coarse(55), [{ enabled: true, low: 55, sensor: { id: 'battery/peripheral/k/level' } as never }])).toBe(true);
    const [exact] = batteryRows([component([sensor('level', 'Level', 20, '20%')])]);
    expect(isLowBattery(exact, [])).toBe(false);
  });
});
