import type { SelectOption } from '../../common/Select/Select';
import type { PerfOverlayItem, PerfOverlaySensorSource, PerfOverlaySources } from '../../../api/perfOverlay';
import { matchingSensorTypes } from './perfOverlayMetrics';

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
  metricName: (id: string) => string;
  metricsHeader: string;
}

function sensorOptions(sensors: readonly PerfOverlaySensorSource[]): SelectOption[] {
  const byHardware = new Map<string, PerfOverlaySensorSource[]>();
  for (const s of sensors) byHardware.set(s.hardware, [...(byHardware.get(s.hardware) ?? []), s]);
  const out: SelectOption[] = [];
  for (const [hardware, list] of byHardware) {
    out.push({ value: `${HEADER_PREFIX}${hardware}`, label: hardware, header: true });
    for (const s of list) out.push({ value: sensorValue(s.id), label: s.name });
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
    const metric = sources.metrics.find(m => m.id === item.metric);
    const types = matchingSensorTypes(item.metric ?? '');
    const fitting = types ? sources.sensors.filter(s => types.includes(s.type.toLowerCase())) : sources.sensors;
    return [{ value: metricValue(item.metric ?? ''), label: labels.auto(metric?.resolvedName ?? null) }, ...sensorOptions(fitting)];
  }
  if (item) return sensorOptions(sources.sensors);
  return [
    { value: `${HEADER_PREFIX}metrics`, label: labels.metricsHeader, header: true },
    ...sources.metrics.map(m => ({ value: metricValue(m.id), label: labels.metricName(m.id) })),
    ...sensorOptions(sources.sensors),
  ];
}
