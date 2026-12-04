import type { SelectOption } from '../../common/Select/Select';
import type { PerfOverlaySources } from '../../../api/perfOverlay';
import { allMetricSources } from './perfOverlayMetrics';

const METRIC_PREFIX = 'm:';

export const metricValue = (id: string): string => `${METRIC_PREFIX}${id}`;

/** The metric id a picker value names, or null for an empty value. */
export function parseMetricValue(value: string): string | null {
  return value.startsWith(METRIC_PREFIX) ? value.slice(METRIC_PREFIX.length) : null;
}

interface Labels {
  /** The shown name of a metric: the web's own translation, else the service's name. */
  metricName: (id: string, serviceName: string) => string;
}

/** Every metric the overlay can show on its own, frame stats first; the add row's metric picker. */
export function metricOptions(sources: PerfOverlaySources | null, labels: Labels): SelectOption[] {
  if (!sources) return [];
  return allMetricSources(sources).map(m => ({ value: metricValue(m.metric), label: labels.metricName(m.metric, m.name) }));
}
