import type { ExtrasComponent } from '../../../hooks/useSensorExtras';
import type { HardwareSensor } from '../../../hooks/useSensors';
import type { SensorAlertRule } from '../../../api/diagnosticsAlerts';
import { bareSensorLabel } from '../monitoring/sensorNames';
import { sensorTypeLabel } from '../monitoring/sensorTypeLabel';

export type BatteryState = 'connected' | 'asleep' | 'off' | 'unavailable';

/** Limit the Low battery alert preset starts at. A measured level under it reads as low; a coarse one at or under it. */
export const LOW_BATTERY_PERCENT = 20;

export interface BatteryRow {
  id: string;
  name: string;
  /** Last reported charge as a percent; null when the device has not reported one. */
  percent: number | null;
  charging: boolean;
  state: BatteryState;
  /** i18n key of an English level word from a service that does not flag coarse sensors; null otherwise. */
  levelKey: string | null;
  /** The service's own localized level word for a coarse sensor; shown as-is. */
  levelText: string | null;
  /** Id of the sensor the level was read from, to match its alert rule. */
  levelId: string | null;
  /** Unrounded reading, compared the way the service alert compares it. */
  levelValue: number | null;
}

/** The service's `/status` sensor carries the state enum as its value. */
const STATE_BY_VALUE: readonly BatteryState[] = ['connected', 'asleep', 'off', 'unavailable'];

const NAME_KEYS: Record<string, string> = {
  level: 'monitoring.battery.name.level',
  charging: 'monitoring.battery.name.charging',
  status: 'monitoring.battery.name.status',
};

const VALUE_KEYS: Record<string, string> = {
  charging: 'monitoring.battery.value.charging',
  discharging: 'monitoring.battery.value.discharging',
  asleep: 'monitoring.battery.value.asleep',
  off: 'monitoring.battery.value.off',
  unavailable: 'monitoring.battery.value.unavailable',
  connected: 'monitoring.battery.value.connected',
};

/** Coarse battery bands a controller reports instead of a percent, keyed by the service's English word. */
const LEVEL_KEYS: Record<string, string> = {
  critical: 'monitoring.battery.value.critical',
  low: 'monitoring.battery.value.low',
  medium: 'monitoring.battery.value.medium',
  full: 'monitoring.battery.value.full',
};

export const stateLabelKey = (state: Exclude<BatteryState, 'connected'>): string => VALUE_KEYS[state];
export const CHARGING_LABEL_KEY = VALUE_KEYS.charging;

const endsWithId = (s: HardwareSensor, suffix: string) => s.id.endsWith(suffix);

const PERIPHERAL_PREFIX = 'battery/peripheral/';

const NOT_CHARGE = /health|degrad|wear/i;
const CHARGE_HINT = /charge|capacity|level/i;

/** The charge reading of a battery that is not a peripheral: a Level sensor, never a health or wear one. */
function chargeSensor(sensors: readonly HardwareSensor[]): HardwareSensor | undefined {
  const levels = sensors.filter(s => s.type === 'Level' && !NOT_CHARGE.test(s.id) && !NOT_CHARGE.test(s.name));
  return levels.find(s => CHARGE_HINT.test(s.name) || CHARGE_HINT.test(s.id)) ?? levels[0];
}

/** One row per battery device: its level, charging flag and state, read from the extras sensors. */
export function batteryRows(batteries: readonly ExtrasComponent[]): BatteryRow[] {
  return batteries.map((component, index) => {
    const level = component.sensors.find(s => endsWithId(s, '/level')) ?? chargeSensor(component.sensors);
    const charging = component.sensors.find(s => endsWithId(s, '/charging'));
    const status = component.sensors.find(s => endsWithId(s, '/status'));
    const levelCharging = level?.charging === true;
    const percent = level && !levelCharging && Number.isFinite(level.value) ? Math.max(0, Math.min(100, Math.round(level.value))) : null;
    return {
      id: component.id || String(index),
      name: component.name,
      percent,
      charging: levelCharging || charging?.value === 1,
      state: (status && STATE_BY_VALUE[status.value]) || 'connected',
      levelKey: level && level.type === 'Level' && !level.coarse ? batteryValueKey(level) : null,
      levelText: level?.coarse ? level.formatted : null,
      levelId: level?.id ?? null,
      levelValue: percent === null || !level ? null : level.value,
    };
  });
}

/** True when a live, discharging row is under its alert limit: the enabled rule's low on that level, else the preset's. */
export function isLowBattery(row: BatteryRow, rules: readonly Pick<SensorAlertRule, 'enabled' | 'low' | 'sensor'>[]): boolean {
  if (row.percent === null || row.charging || row.state !== 'connected') return false;
  const rule = row.levelId ? rules.find(r => r.enabled && r.low !== null && r.sensor.id === row.levelId) : undefined;
  const value = row.levelValue ?? row.percent;
  const limit = rule?.low ?? LOW_BATTERY_PERCENT;
  // A coarse reading is the top of its step, so a step sitting on the limit is already low.
  return row.levelText !== null ? value <= limit : value < limit;
}

/** The text a row shows beside (or instead of) its gauge: the device state, else charging, else connected when there is no level to draw. */
export function rowLabelKey(row: BatteryRow): string | null {
  if (row.state !== 'connected') return stateLabelKey(row.state);
  if (row.charging) return CHARGING_LABEL_KEY;
  return row.percent === null ? VALUE_KEYS.connected : null;
}

/** Picker label of a battery sensor. A peripheral reads "<device>: <translated name> (<type>)"; any other battery keeps the bare "<name> (<type>)". */
export function batterySensorOptionLabel(
  sensor: Pick<HardwareSensor, 'id' | 'name' | 'type'>,
  device: string | undefined,
  t?: (key: string) => string,
): string {
  if (!sensor.id.startsWith(PERIPHERAL_PREFIX)) return `${bareSensorLabel('battery', sensor.name) || sensor.name} (${sensorTypeLabel(sensor.type, t)})`;
  const key = t ? batterySensorNameKey(sensor) : null;
  const name = key && t ? t(key) : sensor.name;
  return `${device ? `${device}: ` : ''}${name} (${sensorTypeLabel(sensor.type, t)})`;
}

// Linux and peripheral ids start "battery/", Windows LHM ids "/battery/".
const BATTERY_ID = /^\/?battery\//;

export const isBatterySensor = (sensor: Pick<HardwareSensor, 'id'>): boolean => BATTERY_ID.test(sensor.id);

/** Battery charge levels show as whole percents on every surface; undefined leaves any other sensor (health, wear) to the type rule. */
export function batteryLevelDecimals(sensor: Pick<HardwareSensor, 'id' | 'type'> & Partial<Pick<HardwareSensor, 'name'>>): number | undefined {
  if (sensor.type !== 'Level' || !BATTERY_ID.test(sensor.id)) return undefined;
  return NOT_CHARGE.test(sensor.id) || NOT_CHARGE.test(sensor.name ?? '') ? undefined : 0;
}

/** Caption of a peripheral battery sensor: the device name for its level, "<device>: <translated name>" for the rest; null for any other sensor. */
export function batteryCaptionName(sensor: Pick<HardwareSensor, 'id' | 'name' | 'parent'>, t: (key: string) => string): string | null {
  if (!sensor.id.startsWith(PERIPHERAL_PREFIX)) return null;
  const device = sensor.parent?.name ?? '';
  if (sensor.id.endsWith('/level')) return device || t(NAME_KEYS.level);
  const key = batterySensorNameKey(sensor);
  const name = key ? t(key) : sensor.name;
  return device ? `${device}: ${name}` : name;
}

/** The i18n key of a service-supplied battery sensor name ("Level", "Charging", "Status"), or null for any other name. */
export function batterySensorNameKey(sensor: Pick<HardwareSensor, 'id' | 'name'>): string | null {
  const suffix = sensor.id.slice(sensor.id.lastIndexOf('/') + 1);
  return NAME_KEYS[suffix] ?? NAME_KEYS[sensor.name.trim().toLowerCase()] ?? null;
}

/**
 * The i18n key of a service-supplied battery value: status text ("Discharging", "Connected", ...) on a Text
 * sensor, or an English level word on a peripheral Level sensor (a service that does not flag coarse sensors).
 * A level is keyed only by the word in `formatted`, never inferred from the reading. Null for any other sensor.
 */
export function batteryValueKey(sensor: Pick<HardwareSensor, 'type' | 'formatted'> & Partial<Pick<HardwareSensor, 'id' | 'coarse' | 'charging'>>): string | null {
  if (sensor.charging && sensor.id?.startsWith(PERIPHERAL_PREFIX)) return VALUE_KEYS.charging;
  if (sensor.type === 'Text') return VALUE_KEYS[sensor.formatted.trim().toLowerCase()] ?? null;
  if (sensor.coarse || sensor.type !== 'Level' || !sensor.id?.startsWith(PERIPHERAL_PREFIX)) return null;
  return LEVEL_KEYS[sensor.formatted.trim().toLowerCase()] ?? null;
}

type ValueSensor = Pick<HardwareSensor, 'id' | 'type' | 'formatted'> & Partial<Pick<HardwareSensor, 'coarse' | 'charging' | 'value' | 'name'>>;

/** The word a peripheral level shows instead of a number (charging, else its coarse level), or null when the sensor shows an exact reading. */
export function peripheralLevelText(sensor: ValueSensor, t: (key: string) => string): string | null {
  if (!sensor.id.startsWith(PERIPHERAL_PREFIX)) return null;
  if (sensor.charging) return t(CHARGING_LABEL_KEY);
  if (sensor.coarse) return sensor.formatted;
  const key = sensor.type === 'Level' ? batteryValueKey(sensor) : null;
  return key ? t(key) : null;
}

// Upper bounds of the controller's steps, as the service alert engine buckets a value into its word.
const COARSE_STEPS: readonly [number, string][] = [[20, 'critical'], [55, 'low'], [85, 'medium']];

/**
 * The word for an alert reading of a coarse sensor, or null when the sensor is not coarse. The current reading
 * matches what the sensor shows; any other value (a peak, an earlier reading) is named by its step.
 */
export function coarseAlertText(sensor: ValueSensor | undefined, value: number, t: (key: string) => string, current: boolean): string | null {
  if (!sensor?.coarse || !sensor.id.startsWith(PERIPHERAL_PREFIX)) return null;
  if (current && value === sensor.value) return peripheralLevelText(sensor, t);
  const step = COARSE_STEPS.find(([top]) => Math.round(value) <= top)?.[1] ?? 'full';
  return t(LEVEL_KEYS[step]);
}

/** The text to show for a peripheral battery sensor: its level word or translated status, else the service string unchanged. */
export function localizeBatteryValue(sensor: ValueSensor, t: (key: string) => string): string {
  if (!sensor.id.startsWith(PERIPHERAL_PREFIX)) return wholeBatteryLevel(sensor);
  const level = peripheralLevelText(sensor, t);
  if (level !== null) return level;
  const key = batteryValueKey(sensor);
  return key ? t(key) : wholeBatteryLevel(sensor);
}

// A battery charge level's service string with its number rounded to a whole percent; any other string unchanged.
function wholeBatteryLevel(sensor: ValueSensor & Partial<Pick<HardwareSensor, 'value' | 'name'>>): string {
  if (batteryLevelDecimals(sensor) !== 0 || sensor.value === undefined || !Number.isFinite(sensor.value)) return sensor.formatted;
  return sensor.formatted.replace(/-?\d+(?:[.,]\d+)?/, String(Math.round(sensor.value)));
}

/** Battery sensors with their name and status text translated; every other sensor is returned unchanged. */
export function localizeBatterySensors(sensors: HardwareSensor[], t: (key: string) => string): HardwareSensor[] {
  return sensors.map(s => {
    const nameKey = batterySensorNameKey(s);
    const valueKey = batteryValueKey(s);
    if (!nameKey && !valueKey) return s;
    return { ...s, name: nameKey ? t(nameKey) : s.name, formatted: valueKey ? t(valueKey) : s.formatted };
  });
}
