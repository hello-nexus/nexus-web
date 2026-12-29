import type { BuiltInSensorKind, NewSensorAlertRule, SensorAlertRule, SensorAlertState, SensorRef } from '../../../api/diagnosticsAlerts';
import { SLIDESHOW_INTERVALS, slideshowIntervalLabel } from '../../../panel/slideshow/slideshow';
import { CATEGORY_LABEL_KEYS } from '../../../panel/widgets/monitoring/sensorPicker';
import { bareSensorLabel } from '../../../panel/widgets/monitoring/sensorNames';
import { smartSensorOptionLabel } from '../../../panel/widgets/monitoring/sensorCategories';
import type { DeviceKey } from '../../../panel/widgets/monitoring/perfSlots';
import { LOW_BATTERY_PERCENT, batterySensorNameKey, batterySensorOptionLabel, coarseAlertText } from '../../../panel/widgets/batteries/batteriesData';
import { sensorTypeLabel } from '../../../panel/widgets/monitoring/sensorTypeLabel';
import type { HardwareSensor } from '../../../hooks/useSensors';
import type { ExtrasComponent } from '../../../hooks/useSensorExtras';
import type { Language } from '../../../lib/settings';
import { pluralKey } from '../../../lib/pluralKey';
import { statusColor, statusLabelKey } from './diagnosticsHelpers';
import { convertTemperature, formatDateTime, formatNumber, hour12OptionFor, tempUnitSymbol, type DateFormat, type NumberFormat, type TempUnit, type TimeFormat } from '../../../lib/units';

export interface AlertUnitPrefs { monitoringTempUnit: TempUnit; numberFormat: NumberFormat; monitoringWholeNumbers: boolean }

/** Sensor types a threshold makes sense for, in picker order. */
export const ALERT_SENSOR_TYPES = ['Temperature', 'Current', 'Power', 'Voltage', 'Fan', 'Load', 'Clock', 'Control', 'Level', 'Data', 'Throughput'] as const;

/** Resolver categories the service can re-find a sensor in. */
export const ALERT_SENSOR_CATEGORIES = ['cpu', 'gpu', 'memory', 'motherboard', 'storage', 'smart', 'psu', 'cooler', 'battery'] as const;


export const DEFAULT_RAISE_SECONDS = 5;
export const DEFAULT_CLEAR_SECONDS = 5;
export const MAX_DELAY_SECONDS = 600;

/** The delay choices in seconds: Instantly, then the shared slideshow intervals the service accepts, plus a stored off-list value in place. */
export function delayChoices(current: number): number[] {
  const all = new Set<number>([0, ...SLIDESHOW_INTERVALS.filter(s => s <= MAX_DELAY_SECONDS), current]);
  return [...all].sort((a, b) => a - b);
}

/** A delay as a label: Instantly for zero, else the slideshow interval wording. */
export function delayLabel(
  t: (key: string, params?: Record<string, string | number>) => string,
  language: Language,
  seconds: number,
): string {
  return seconds <= 0 ? t('diagnostics.alerts.delay.instant') : slideshowIntervalLabel(t, language, seconds);
}

export interface Bounds { min: number; max: number }

interface TypeSpec {
  unit: string;
  /** Decimal places of a stored or displayed value. */
  decimals: number;
  /** Slider step in the displayed unit. */
  step: number;
  /** Upper limit seed, in the stored unit, when the sensor has no usable reading. */
  fallbackHigh: number;
  /** Stored units per displayed unit; omitted when they match. */
  scale?: number;
}

// Throughput is stored in bytes per second and shown in MB/s on the same 1024 base as formatRate.
const BYTES_PER_MB = 1024 * 1024;

const TYPE_SPECS: Record<string, TypeSpec> = {
  Temperature: { unit: '', decimals: 1, step: 1, fallbackHigh: 80 },
  Current: { unit: 'A', decimals: 1, step: 0.1, fallbackHigh: 10 },
  Power: { unit: 'W', decimals: 0, step: 1, fallbackHigh: 100 },
  Voltage: { unit: 'V', decimals: 2, step: 0.01, fallbackHigh: 13 },
  Fan: { unit: 'RPM', decimals: 0, step: 10, fallbackHigh: 3000 },
  Load: { unit: '%', decimals: 0, step: 1, fallbackHigh: 90 },
  Clock: { unit: 'MHz', decimals: 0, step: 10, fallbackHigh: 4000 },
  Control: { unit: '%', decimals: 0, step: 1, fallbackHigh: 90 },
  Level: { unit: '%', decimals: 0, step: 1, fallbackHigh: 90 },
  Data: { unit: 'GB', decimals: 1, step: 0.1, fallbackHigh: 100 },
  Throughput: { unit: 'MB/s', decimals: 1, step: 1, fallbackHigh: 500 * BYTES_PER_MB, scale: BYTES_PER_MB },
};

const GENERIC_SPEC: TypeSpec = { unit: '', decimals: 1, step: 1, fallbackHigh: 100 };

const specOf = (type: string): TypeSpec => TYPE_SPECS[type] ?? GENERIC_SPEC;

const roundTo = (v: number, decimals: number): number => {
  const f = 10 ** decimals;
  return Math.round(v * f) / f;
};

/** Unit suffix for a sensor type, in the user's temperature unit. */
export function unitSuffix(type: string, tempUnit: TempUnit): string {
  return type === 'Temperature' ? tempUnitSymbol(tempUnit) : specOf(type).unit;
}

/** Slider step in the displayed unit. */
export function stepFor(type: string): number {
  return specOf(type).step;
}

/** A stored (native) value as the user sees it: Fahrenheit for a temperature when the user prefers it. */
export function toDisplay(value: number, type: string, tempUnit: TempUnit): number {
  if (type === 'Temperature') return roundTo(convertTemperature(value, tempUnit), 1);
  const scale = specOf(type).scale;
  return scale ? roundTo(value / scale, 2) : value;
}

/** A value the user typed or dragged to, back in the stored unit; temperatures go to Celsius rounded to one decimal. */
export function fromDisplay(value: number, type: string, tempUnit: TempUnit): number {
  if (type === 'Temperature') return roundTo(tempUnit === 'f' ? (value - 32) * 5 / 9 : value, 1);
  const spec = specOf(type);
  return roundTo(value * (spec.scale ?? 1), spec.decimals + 1);
}

/** A displayed value snapped to the slider step, so a converted Fahrenheit value sits on the grid. */
export function snapDisplay(value: number, type: string): number {
  const step = stepFor(type);
  return roundTo(Math.round(value / step) * step, step < 1 ? 2 : 0);
}

// Types the whole-numbers monitoring setting rounds to an integer.
const WHOLE_NUMBER_TYPES = new Set(['Temperature', 'Power', 'Load', 'Control', 'Level']);

/** A value with its unit, in the user's temperature unit and number format; whole-number types drop decimals when asked. */
export function formatAlertValue(value: number, type: string, tempUnit: TempUnit, numberFormat: NumberFormat, wholeNumbers = false): string {
  return formatDisplayValue(toDisplay(value, type, tempUnit), type, tempUnit, numberFormat, wholeNumbers);
}

/** Formats a value already in the display unit, with its unit suffix. */
export function formatDisplayValue(shown: number, type: string, tempUnit: TempUnit, numberFormat: NumberFormat, wholeNumbers = false): string {
  const spec = specOf(type);
  const decimals = wholeNumbers && WHOLE_NUMBER_TYPES.has(type) ? 0 : spec.decimals;
  const text = formatNumber(shown, numberFormat, { maximumFractionDigits: decimals });
  const unit = unitSuffix(type, tempUnit);
  if (!unit) return text;
  return type === 'Temperature' || unit === '%' ? `${text}${unit}` : `${text} ${unit}`;
}

/** Native slider bounds for a sensor type given its observed reading, widened to include the set limits. */
export function baseBounds(type: string, observed: number | null, low: number | null, high: number | null): Bounds {
  const seen = observed !== null && Number.isFinite(observed) ? observed : null;
  let bounds: Bounds;
  switch (type) {
    case 'Temperature': bounds = { min: 20, max: 100 }; break;
    case 'Load': case 'Control': case 'Level': bounds = { min: 0, max: 100 }; break;
    case 'Current': bounds = { min: 0, max: Math.max(15, 2 * (seen ?? 0)) }; break;
    case 'Power': bounds = { min: 0, max: Math.max(100, 1.5 * (seen ?? 0)) }; break;
    case 'Fan': bounds = { min: 0, max: Math.max(5000, 1.2 * (seen ?? 0)) }; break;
    case 'Clock': bounds = { min: 0, max: Math.max(5000, 1.2 * (seen ?? 0)) }; break;
    case 'Throughput': bounds = { min: 0, max: Math.max(1024 * BYTES_PER_MB, 1.2 * (seen ?? 0)) }; break;
    case 'Voltage': {
      const set = [low, high].filter((v): v is number => v !== null);
      const center = seen ?? (set.length ? set.reduce((a, b) => a + b, 0) / set.length : 12);
      const spread = Math.max(Math.abs(center) * 0.25, 0.5);
      bounds = { min: center - spread, max: center + spread };
      break;
    }
    default: {
      const top = Math.max(100, 1.2 * (seen ?? 0));
      bounds = { min: 0, max: top };
    }
  }
  return widenBounds(bounds, [low, high]);
}

/** Bounds grown (never shrunk) to include every given value. */
export function widenBounds(bounds: Bounds, values: ReadonlyArray<number | null | undefined>): Bounds {
  let { min, max } = bounds;
  for (const v of values) {
    if (v === null || v === undefined || !Number.isFinite(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return { min, max };
}

/** The slider track: the real range plus one step past each end. The knob parked on a pad stop means no limit on that side, so every real value, the range's own min and max included, stays selectable. */
export function padBounds(bounds: Bounds, step: number): Bounds {
  const decimals = step < 1 ? 2 : 0;
  return { min: roundTo(bounds.min - step, decimals), max: roundTo(bounds.max + step, decimals) };
}

/** Bounds in the displayed unit, snapped outward to the slider step so both ends sit on the grid. */
export function displayBounds(bounds: Bounds, type: string, tempUnit: TempUnit): Bounds {
  const step = stepFor(type);
  const lo = toDisplay(bounds.min, type, tempUnit);
  const hi = toDisplay(bounds.max, type, tempUnit);
  const decimals = step < 1 ? 2 : 0;
  return {
    min: roundTo(Math.floor(lo / step + 1e-9) * step, decimals),
    max: roundTo(Math.ceil(hi / step - 1e-9) * step, decimals),
  };
}

/** The upper limit a new rule starts with: a fifth above the reading, rounded to the sensor's precision. */
export function defaultHigh(type: string, observed: number | null): number {
  const spec = specOf(type);
  if (observed === null || !Number.isFinite(observed) || observed <= 0) return spec.fallbackHigh;
  const scale = spec.scale ?? 1;
  const decimals = type === 'Temperature' ? 0 : spec.decimals;
  // Rounded in the displayed unit; a scaled type never seeds below one display step, so an idle reading does not seed a limit that any burst trips.
  const shown = observed / scale;
  const next = scale === 1 ? roundTo(shown * 1.2, decimals) : Math.max(roundTo(Math.round(shown * 1.2 / spec.step) * spec.step, decimals), spec.step);
  return next > shown ? roundTo(next * scale, spec.decimals + 1) : spec.fallbackHigh;
}

export function sensorRefOf(category: string, sensor: { id: string; name: string; type: string; parent: { name: string } }): SensorRef {
  return { category, id: sensor.id, name: sensor.name, type: sensor.type, parentName: sensor.parent.name };
}

/** A new rule: upper limit on a fifth above the reading, lower limit off. */
export function defaultRule(sensor: SensorRef, observed: number | null): NewSensorAlertRule {
  return {
    enabled: true,
    sensor,
    low: null,
    high: defaultHigh(sensor.type, observed),
    raiseAfterSeconds: DEFAULT_RAISE_SECONDS,
    clearAfterSeconds: DEFAULT_CLEAR_SECONDS,
    severity: 'watch',
    notifyDesktop: true,
    notifyMobile: false,
    showInHealth: true,
    repeatMinutes: 0,
  };
}

/** Charge percent the Low battery preset alerts below. */
export { LOW_BATTERY_PERCENT };

/** The Low battery preset: a lower limit on the first battery level sensor no rule tracks yet; null when none is left. */
export function lowBatteryPreset(batteries: readonly ExtrasComponent[], rules: readonly SensorAlertRule[]): NewSensorAlertRule | null {
  for (const component of batteries) {
    const level: HardwareSensor | undefined = component.sensors.find(s => s.type === 'Level' && s.id.endsWith('/level'));
    if (!level) continue;
    const ref = sensorRefOf('battery', level);
    if (findTrackedRule(rules, ref)) continue;
    return { ...defaultRule(ref, level.value), low: LOW_BATTERY_PERCENT, high: null };
  }
  return null;
}

/** The limit a freshly enabled side starts at: a fifth beyond the reading, kept a gap clear of the other limit. Not clamped to the bounds, since the track widens to it. */
export function seedBound(
  side: 'low' | 'high',
  type: string,
  observed: number | null,
  bounds: Bounds,
  other: number | null,
): number {
  const spec = specOf(type);
  const scale = spec.scale ?? 1;
  // Worked in the displayed unit, so the gap and rounding mean display steps and decimals.
  const gap = Math.max(spec.step, (bounds.max - bounds.min) / scale / 40);
  const around = (observed !== null && Number.isFinite(observed) ? observed : (bounds.min + bounds.max) / 2) / scale;
  let v = side === 'high' ? around * 1.2 : around * 0.8;
  if (other !== null) v = side === 'high' ? Math.max(v, other / scale + gap) : Math.min(v, other / scale - gap);
  return roundTo(roundTo(v, spec.decimals + 1) * scale, spec.decimals + 1);
}

export type AlertChipState = 'ok' | 'pending' | 'active' | 'unavailable';

/** The state a rule's header chip shows; a disabled rule (or the service's off state) shows none. */
export function chipState(rule: SensorAlertRule, state: SensorAlertState | undefined): AlertChipState | null {
  const kind = state?.state;
  if (!rule.enabled || kind === 'off') return null;
  return kind ?? 'ok';
}

/** The service judged the sensor unreported; true whether or not the alert is switched on, so a switched-off entry keeps its chip. */
export function isNotReported(state: SensorAlertState | undefined): boolean {
  return state?.state === 'unavailable';
}

export type AlertRowState = AlertChipState | 'disabled';

/** The state a Summary row shows: the chip state, or disabled for a rule that is switched off. */
export function rowState(rule: SensorAlertRule, state: SensorAlertState | undefined): AlertRowState {
  return chipState(rule, state) ?? 'disabled';
}

/** Locale key of a state's chip. A sensor the PC does not report reads "Not reported", not as a fault; an active alert shows its level. */
export function stateLabelKey(kind: Exclude<AlertRowState, 'disabled'>, rule: SensorAlertRule): string {
  switch (kind) {
    case 'unavailable': return 'diagnostics.sensors.notReported';
    case 'pending': return 'diagnostics.status.pending';
    case 'active': return statusLabelKey(rule.severity);
    default: return statusLabelKey('ok');
  }
}

/** Badge color of a state: ok good, pending warn, active in the rule's level color, lost or disabled muted. */
export function stateColor(kind: AlertRowState, rule: SensorAlertRule): string {
  switch (kind) {
    case 'ok': return statusColor('ok');
    case 'pending': return statusColor('watch');
    case 'active': return statusColor(rule.severity);
    default: return statusColor('unknown');
  }
}

/** A sensor's card and row label: the parent device unless the name already carries it. */
export function sensorLabel(sensor: SensorRef, t?: (key: string) => string): string {
  const key = t && sensor.category === 'battery' ? batterySensorNameKey(sensor) : null;
  const name = key && t ? t(key) : sensor.name;
  const { parentName } = sensor;
  if (!parentName || name.toLowerCase().includes(parentName.toLowerCase())) return name;
  return `${parentName} ${name}`;
}

/** Native bounds (Celsius) the service clamps a built-in's upper limit to. */
const BUILT_IN_LIMIT_BOUNDS: Partial<Record<BuiltInSensorKind, Bounds>> = {
  cpuTemp: { min: 20, max: 100 },
  gpuTemp: { min: 20, max: 100 },
  storageTemp: { min: 20, max: 100 },
  ramTemp: { min: 20, max: 100 },
};

/** A built-in component temperature rule: always present, can be turned off but not deleted. */
export function isBuiltIn(rule: SensorAlertRule): boolean {
  return Boolean(rule.builtIn);
}

/** The slider bounds of a built-in's limit, or null for a user rule. */
export function builtInLimitBounds(rule: SensorAlertRule): Bounds | null {
  return rule.builtIn ? (BUILT_IN_LIMIT_BOUNDS[rule.builtIn] ?? null) : null;
}

/** A rule's name: the device name a built-in carries, else the sensor's own label. */
export function ruleLabel(rule: SensorAlertRule, t?: (key: string) => string): string {
  return rule.builtIn ? rule.sensor.name : sensorLabel(rule.sensor, t);
}

/** A finished alert still waiting for the user to dismiss it. */
export function hasEndedAlert(state: SensorAlertState | undefined): state is SensorAlertState {
  return Boolean(state?.endedAt);
}

/** The one-line text of an active alert: the sensor, its limit and the current reading, in the user's units. */
export function alertLine(
  t: (key: string, params?: Record<string, string | number>) => string,
  rule: SensorAlertRule,
  state: SensorAlertState,
  prefs: AlertUnitPrefs,
  sensor?: HardwareSensor,
): string {
  const type = rule.sensor.type;
  const ended = state.state !== 'active' && hasEndedAlert(state);
  const below = (ended ? state.endedDirection : state.direction) === 'below';
  const fmt = (v: number | null | undefined) => (v == null ? '-' : formatAlertValue(v, type, prefs.monitoringTempUnit, prefs.numberFormat, prefs.monitoringWholeNumbers));
  const reading = (v: number | null | undefined, current: boolean) => (v == null ? '-' : coarseAlertText(sensor, v, t, current) ?? fmt(v));
  if (ended) {
    return t(below ? 'diagnostics.alerts.banner.ended.below' : 'diagnostics.alerts.banner.ended.above', {
      name: ruleLabel(rule, t), limit: fmt(state.endedThreshold ?? (below ? rule.low : rule.high)), peak: reading(state.endedPeak, false),
    });
  }
  return t(below ? 'diagnostics.alerts.notice.below' : 'diagnostics.alerts.notice.above', {
    name: ruleLabel(rule, t), limit: fmt(below ? rule.low : rule.high), value: reading(state.value ?? state.extreme, true),
  });
}

export interface AlertBannerPrefs extends AlertUnitPrefs { timeFormat: TimeFormat; dateFormat: DateFormat }

/** An alert still waiting to be dismissed: the rule is on and either active and not acknowledged, or finished and not dismissed. */
export function isBannerAlert(rule: SensorAlertRule, state: SensorAlertState | undefined): state is SensorAlertState {
  if (!rule.enabled || !state) return false;
  return state.state === 'active' ? !state.acknowledged : hasEndedAlert(state);
}

/** When the alert began, in local time: the clock time for today, with the date for an earlier day. */
function sinceLabel(since: string | null | undefined, nowMs: number, prefs: AlertBannerPrefs, language: Language): string {
  const date = since ? new Date(since) : null;
  if (!date || Number.isNaN(date.getTime())) return '-';
  const sameDay = date.toDateString() === new Date(nowMs).toDateString();
  return formatDateTime(
    date,
    prefs.dateFormat,
    { ...(sameDay ? {} : { month: 'short', day: 'numeric' }), hour: 'numeric', minute: '2-digit', hour12: hour12OptionFor(prefs.timeFormat) },
    { locale: language },
  );
}

/** The two lines of an alert's banner, in the user's units. Active: sensor, limit, start time and extreme, then the current reading. Finished: sensor, limit and extreme, then when it came back in range. */
export function alertBannerText(
  t: (key: string, params?: Record<string, string | number>) => string,
  rule: SensorAlertRule,
  state: SensorAlertState,
  prefs: AlertBannerPrefs,
  language: Language,
  nowMs: number,
  sensor?: HardwareSensor,
): { title: string; detail: string } {
  const type = rule.sensor.type;
  const fmt = (v: number | null | undefined) => (v == null ? '-' : formatAlertValue(v, type, prefs.monitoringTempUnit, prefs.numberFormat, prefs.monitoringWholeNumbers));
  const reading = (v: number | null | undefined, current: boolean) => (v == null ? '-' : coarseAlertText(sensor, v, t, current) ?? fmt(v));
  if (state.state !== 'active' && hasEndedAlert(state)) {
    return {
      title: alertLine(t, rule, state, prefs, sensor),
      detail: t('diagnostics.alerts.banner.ended.detail', { time: sinceLabel(state.endedAt, nowMs, prefs, language) }),
    };
  }
  const below = state.direction === 'below';
  return {
    title: t(below ? 'diagnostics.alerts.banner.below' : 'diagnostics.alerts.banner.above', {
      name: ruleLabel(rule, t),
      limit: fmt(below ? rule.low : rule.high),
      time: sinceLabel(state.since, nowMs, prefs, language),
      peak: reading(state.extreme ?? state.value, false),
    }),
    detail: t('diagnostics.alerts.banner.detail', { value: reading(state.value, true) }),
  };
}

/** The sensor an entry tracks, as the picker names it: a user rule's own, a built-in's current source (none for a drive or a memory mean). */
function trackedSensor(rule: SensorAlertRule): SensorRef | null {
  return rule.builtIn ? (rule.source?.sensor ?? null) : rule.sensor;
}

/** The entry already tracking `sensor` (same category, type and id), other than `exceptId`, or undefined. */
export function findTrackedRule(rules: readonly SensorAlertRule[], sensor: SensorRef, exceptId?: string): SensorAlertRule | undefined {
  return rules.find(r => {
    if (r.id === exceptId) return false;
    const tracked = trackedSensor(r);
    return tracked !== null && tracked.category === sensor.category && tracked.type === sensor.type && tracked.id === sensor.id;
  });
}

/** A built-in's subtitle: the exact reading behind it. */
function sourceSubtitle(source: SensorAlertRule['source'], t: (key: string, vars?: Record<string, string | number>) => string, language: Language): string | undefined {
  if (!source) return undefined;
  if (source.kind === 'drive') return t('diagnostics.sensors.source.drive');
  if (source.kind === 'channel') return t('diagnostics.sensors.source.channel');
  if (source.kind === 'average') return source.sensors.length > 0 ? t(pluralKey('diagnostics.sensors.source.average', language, source.sensors.length), { count: source.sensors.length }) : undefined;
  return source.sensor?.name || undefined;
}

/** The sensor dropdown label the picker shows for a stored sensor, rebuilt from its own fields (the picker's per-category label rules). */
function pickerSensorLabel(sensor: SensorRef, t?: (key: string) => string): string {
  const device = sensor.category as DeviceKey;
  switch (device) {
    case 'quick':
    case 'fan':
    case 'fps':
    case 'storage':
      return sensor.name;
    case 'network':
      return bareSensorLabel(device, sensor.name) || sensor.name;
    case 'smart':
      return smartSensorOptionLabel(sensor.parentName, bareSensorLabel(device, sensor.name) || sensor.name, sensor.type, t);
    case 'battery':
      return batterySensorOptionLabel(sensor, sensor.parentName, t);
    default:
      return `${bareSensorLabel(device, sensor.name) || sensor.name} (${sensorTypeLabel(sensor.type, t)})`;
  }
}

/** Categories that group sensors from distinct hardware devices, so parentName identifies the device instead of the generic category label. */
const PARENT_TITLED_CATEGORIES: ReadonlySet<string> = new Set(['cooler', 'fanSensors', 'psu']);

/**
 * A row's title and subtitle. A built-in reads device name then source; a custom sensor reads as the
 * editor's picker did (the picker's device label, or parentName for multi-device hub/cooler/PSU categories,
 * then its sensor label). `pickerLabel` supplies the live option label where the picker's text needs live
 * data (a drive's name), else it is rebuilt from the stored sensor.
 */
export function rowTitles(
  rule: SensorAlertRule,
  t: (key: string, vars?: Record<string, string | number>) => string,
  pickerLabel?: (sensor: SensorRef) => string | undefined,
  language: Language = 'en',
): { title: string; subtitle: string | undefined } {
  if (isBuiltIn(rule)) {
    // A fan reads like a temperature: the device it belongs to, then the fan's own name.
    const fan = rule.sensor.type === 'Fan' ? rule.source?.sensor : null;
    const device = fan ? (fan.parentName || rule.source?.hardwareName) : undefined;
    if (fan && device && device !== fan.name) return { title: device, subtitle: fan.name };
    const subtitle = sourceSubtitle(rule.source, t, language);
    return { title: rule.sensor.name, subtitle: subtitle === rule.sensor.name ? undefined : subtitle };
  }
  const { category, name, parentName } = rule.sensor;
  const deviceKey = CATEGORY_LABEL_KEYS[category as DeviceKey];
  if (!deviceKey) return parentName ? { title: parentName, subtitle: name } : { title: name, subtitle: undefined };
  const title = parentName && PARENT_TITLED_CATEGORIES.has(category) ? parentName : t(deviceKey);
  return { title, subtitle: pickerLabel?.(rule.sensor) ?? pickerSensorLabel(rule.sensor, t) };
}
