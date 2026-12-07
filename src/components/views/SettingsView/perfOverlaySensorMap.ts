import type { PerfOverlayItem, PerfOverlaySensorSource, PerfOverlaySources } from '../../../api/perfOverlay';
import type { SensorPickerSource } from '../../../panel/widgets/monitoring/picker/SensorPicker';
import { DEVICE_OPTION_KEYS, type SensorOption } from '../../../panel/widgets/monitoring/sensorPicker';
import { batterySensorOptionLabel } from '../../../panel/widgets/batteries/batteriesData';
import { driveSensorLabel } from '../../../panel/widgets/monitoring/sensorCategories';
import { bareSensorLabel } from '../../../panel/widgets/monitoring/sensorNames';
import { sensorTypeLabel } from '../../../panel/widgets/monitoring/sensorTypeLabel';
import type { DeviceKey } from '../../../panel/widgets/monitoring/perfSlots';
import { allMetricSources, findSensor, sensorOf } from './perfOverlayMetrics';

export const QUICK_CATEGORY = 'quick';

/** Metric values carry a prefix so they never collide with a sensor id. */
const METRIC_PREFIX = 'm:';

export const metricValue = (id: string): string => `${METRIC_PREFIX}${id}`;

/** The metric id a picker value names, or null for a sensor id. */
export const parseMetricValue = (value: string): string | null =>
  value.startsWith(METRIC_PREFIX) ? value.slice(METRIC_PREFIX.length) : null;

const KNOWN_KINDS: ReadonlySet<string> = new Set(DEVICE_OPTION_KEYS);

/** The monitoring picker's option label: drives by name and mount, the network totals bare (Total, In, Out), the rest bare name and type. */
function optionLabel(kind: string, hardwareName: string, sensor: PerfOverlaySensorSource, t?: (key: string) => string): string {
  if (kind === 'battery') return batterySensorOptionLabel(sensor, hardwareName, t);
  if (kind === 'storage') return driveSensorLabel(hardwareName, sensor.parent ?? '', sensor.name);
  const name = bareSensorLabel(kind as DeviceKey, sensor.name) || sensor.name;
  return kind === 'network' ? name : `${name} (${sensorTypeLabel(sensor.type, t)})`;
}

/**
 * The overlay's one picker, built only from the service's sources: Quick lists the metrics this PC supplies, then
 * each hardware kind under the monitoring picker's category, in its order, with its option labels.
 */
export function overlayPickerSource(sources: PerfOverlaySources | null, metricName: (id: string, serviceName: string) => string, t?: (key: string) => string): SensorPickerSource {
  const quick: SensorOption[] = sources
    ? allMetricSources(sources).filter(m => m.available).map(m => ({ value: metricValue(m.metric), label: metricName(m.metric, m.name) }))
    : [];
  const byKind = new Map<string, SensorOption[]>();
  for (const hardware of sources?.hardware ?? []) {
    // A kind this build has no category for is not offered, as the monitoring picker offers only its own categories.
    if (!KNOWN_KINDS.has(hardware.kind)) continue;
    const options = byKind.get(hardware.kind) ?? [];
    for (const s of hardware.sensors) options.push({ value: s.id, label: optionLabel(hardware.kind, hardware.name, s, t), type: s.type });
    byKind.set(hardware.kind, options);
  }
  const optionsFor = (category: string): SensorOption[] => (category === QUICK_CATEGORY ? quick : byKind.get(category) ?? []);
  const categories = DEVICE_OPTION_KEYS.filter(c => optionsFor(c).length > 0);
  return { categories, optionsFor };
}

/** A sensor's label as the picker lists it, for the collapsed row; null when the service does not list it under a known kind. */
export function sensorOptionLabel(sources: PerfOverlaySources | null, sensorId: string, t?: (key: string) => string): string | null {
  const found = sources ? findSensor(sources, sensorId) : null;
  return found && KNOWN_KINDS.has(found.hardware.kind) ? optionLabel(found.hardware.kind, found.hardware.name, found.sensor, t) : null;
}

/** The picker category and value that describe an item: its sensor when set, else its metric under Quick. */
export function pickerStateFor(item: PerfOverlayItem, sources: PerfOverlaySources | null): { category: string; sensor: string } {
  const sensor = sensorOf(item);
  if (sensor !== null) {
    const kind = sources ? findSensor(sources, sensor)?.hardware.kind : undefined;
    return { category: kind && KNOWN_KINDS.has(kind) ? kind : QUICK_CATEGORY, sensor };
  }
  return { category: QUICK_CATEGORY, sensor: item.metric ? metricValue(item.metric) : '' };
}
