import type { SelectOption } from '../../common/Select/Select';
import type { PerfOverlayHardwareSource, PerfOverlayItem, PerfOverlaySources } from '../../../api/perfOverlay';
import { allMetricSources, matchingSensorTypes } from './perfOverlayMetrics';

const METRIC_PREFIX = 'm:';
const SENSOR_PREFIX = 's:';
const HEADER_PREFIX = 'h:';

export const metricValue = (id: string): string => `${METRIC_PREFIX}${id}`;
export const sensorValue = (id: string): string => `${SENSOR_PREFIX}${id}`;

export type SourceChoice = { metric: string } | { sensor: string };

/** What a picker value names, or null for a header or an empty value. */
export function parseSourceValue(value: string): SourceChoice | null {
  if (value.startsWith(METRIC_PREFIX)) return { metric: value.slice(METRIC_PREFIX.length) };
  if (value.startsWith(SENSOR_PREFIX)) return { sensor: value.slice(SENSOR_PREFIX.length) };
  return null;
}

/** The picker value an item currently holds. */
export const itemSourceValue = (item: PerfOverlayItem): string =>
  item.sensor !== undefined ? sensorValue(item.sensor) : metricValue(item.metric ?? '');

interface Labels {
  /** "Auto (name)" for a metric the service resolves, or plain "Auto" with no name yet. */
  auto: (resolvedName: string | null) => string;
  /** The shown name of a metric: the web's own translation, else the service's name. */
  metricName: (id: string, serviceName: string) => string;
  metricsHeader: string;
}

/** Sensors grouped under their hardware with header rows; `types` (lowercase) keeps only the fitting sensors, and a piece of hardware with none left is dropped. */
function hardwareOptions(hardware: readonly PerfOverlayHardwareSource[], types: readonly string[] | null): SelectOption[] {
  const out: SelectOption[] = [];
  for (const hw of hardware) {
    const sensors = types ? hw.sensors.filter(s => types.includes(s.type.toLowerCase())) : hw.sensors;
    if (sensors.length === 0) continue;
    out.push({ value: `${HEADER_PREFIX}${hw.id}`, label: hw.name, header: true });
    for (const s of sensors) out.push({ value: sensorValue(s.id), label: s.name });
  }
  return out;
}

/**
 * The picker's options. A metric item gets "Auto (what it resolves to)" first, then the sensors of its kind.
 * A sensor item and a new row get every sensor grouped by hardware; a new row also gets the metrics at the top.
 */
export function sourceOptions(item: PerfOverlayItem | null, sources: PerfOverlaySources | null, labels: Labels): SelectOption[] {
  if (!sources) return [];
  if (item && item.sensor === undefined) {
    const metric = allMetricSources(sources).find(m => m.metric === item.metric);
    const types = matchingSensorTypes(item.metric ?? '');
    return [{ value: metricValue(item.metric ?? ''), label: labels.auto(metric?.resolvedName ?? null) }, ...hardwareOptions(sources.hardware, types)];
  }
  if (item) return hardwareOptions(sources.hardware, null);
  return [
    { value: `${HEADER_PREFIX}metrics`, label: labels.metricsHeader, header: true },
    ...allMetricSources(sources).map(m => ({ value: metricValue(m.metric), label: labels.metricName(m.metric, m.name) })),
    ...hardwareOptions(sources.hardware, null),
  ];
}
