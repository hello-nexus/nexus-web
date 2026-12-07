import type { ExtrasComponent } from '../../../hooks/useSensorExtras';
import type { HardwareSensor } from '../../../hooks/useSensors';
import { bareSensorLabel } from '../monitoring/sensorNames';
import { sensorTypeLabel } from '../monitoring/sensorTypeLabel';

export type BatteryState = 'connected' | 'asleep' | 'off' | 'unavailable';

export interface BatteryRow {
  id: string;
  name: string;
  /** Last reported charge as a percent; null when the device has not reported one. */
  percent: number | null;
  charging: boolean;
  state: BatteryState;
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
    const percent = level && Number.isFinite(level.value) ? Math.max(0, Math.min(100, Math.round(level.value))) : null;
    return {
      id: component.id || String(index),
      name: component.name,
      percent,
      charging: charging?.value === 1,
      state: (status && STATE_BY_VALUE[status.value]) || 'connected',
    };
  });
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

/** The i18n key of a service-supplied battery sensor name ("Level", "Charging", "Status"), or null for any other name. */
export function batterySensorNameKey(sensor: Pick<HardwareSensor, 'id' | 'name'>): string | null {
  const suffix = sensor.id.slice(sensor.id.lastIndexOf('/') + 1);
  return NAME_KEYS[suffix] ?? NAME_KEYS[sensor.name.trim().toLowerCase()] ?? null;
}

/** The i18n key of a service-supplied battery status text ("Discharging", "Connected", ...), or null for any other text. */
export function batteryValueKey(sensor: Pick<HardwareSensor, 'type' | 'formatted'>): string | null {
  if (sensor.type !== 'Text') return null;
  return VALUE_KEYS[sensor.formatted.trim().toLowerCase()] ?? null;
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
