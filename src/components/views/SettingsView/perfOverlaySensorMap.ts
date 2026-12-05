import type { PerfOverlayItem, PerfOverlaySources } from '../../../api/perfOverlay';
import type { SensorPickerSource } from '../../../panel/widgets/monitoring/picker/SensorPicker';
import { DEVICE_OPTION_KEYS, type SensorOption } from '../../../panel/widgets/monitoring/sensorPicker';
import { bareSensorLabel } from '../../../panel/widgets/monitoring/sensorNames';
import type { DeviceKey } from '../../../panel/widgets/monitoring/perfSlots';
import { allMetricSources, findSensor, sensorOf } from './perfOverlayMetrics';

export const QUICK_CATEGORY = 'quick';

/** Metric values carry a prefix so they never collide with a sensor id. */
const METRIC_PREFIX = 'm:';

export const metricValue = (id: string): string => `${METRIC_PREFIX}${id}`;

/** The metric id a picker value names, or null for a sensor id. */
export const parseMetricValue = (value: string): string | null =>
  value.startsWith(METRIC_PREFIX) ? value.slice(METRIC_PREFIX.length) : null;

/** Hardware kinds whose sensors share names across devices, so an option carries its device's name, as the monitoring picker does for drives. */
const NAMED_BY_DEVICE = new Set(['storage', 'network']);

/**
 * The overlay's one picker, built only from the service's sources: Quick lists the metrics this PC supplies, then
 * each hardware kind under the monitoring picker's category, in its order, with its option labels.
 */
export function overlayPickerSource(sources: PerfOverlaySources | null, metricName: (id: string, serviceName: string) => string): SensorPickerSource {
  const quick: SensorOption[] = sources
    ? allMetricSources(sources).filter(m => m.available).map(m => ({ value: metricValue(m.metric), label: metricName(m.metric, m.name) }))
    : [];
  const byKind = new Map<string, SensorOption[]>();
  for (const hardware of sources?.hardware ?? []) {
    const options = byKind.get(hardware.kind) ?? [];
    for (const s of hardware.sensors) {
      const name = bareSensorLabel(hardware.kind as DeviceKey, s.name) || s.name;
      options.push({ value: s.id, label: NAMED_BY_DEVICE.has(hardware.kind) ? `${hardware.name} ${name}` : `${name} (${s.type})`, type: s.type });
    }
    byKind.set(hardware.kind, options);
  }
  const optionsFor = (category: string): SensorOption[] => (category === QUICK_CATEGORY ? quick : byKind.get(category) ?? []);
  const categories = DEVICE_OPTION_KEYS.filter(c => optionsFor(c).length > 0);
  return { categories, optionsFor };
}

/** The picker category and value that describe an item: its sensor when set, else its metric under Quick. */
export function pickerStateFor(item: PerfOverlayItem, sources: PerfOverlaySources | null): { category: string; sensor: string } {
  const sensor = sensorOf(item);
  if (sensor !== null) return { category: (sources ? findSensor(sources, sensor)?.hardware.kind : undefined) ?? QUICK_CATEGORY, sensor };
  return { category: QUICK_CATEGORY, sensor: item.metric ? metricValue(item.metric) : '' };
}
