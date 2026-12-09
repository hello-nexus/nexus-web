import type { MetricHistorySeries } from '../api/monitoringHistory';
import { resolvePrimaryGpu, type GpuComponent } from '../lib/gpuResolver';
import { TAB_DEFS, type MonitoringTabDef } from '../panel/widgets/monitoring/page/monitoringTabs';
import { pickGpuHistorySeries, type HistoryMetric } from '../panel/widgets/monitoring/page/metricHistoryHelpers';
import type { ReportMonitoring } from './payload';

const hasPoints = (series: readonly MetricHistorySeries[], ...ids: string[]) =>
  series.some(s => ids.includes(s.id) && s.points.length > 0);

/** The GPUs the history carries, shaped like the monitoring stream's list so the shared GPU pick applies. */
export function gpuComponentsOf(series: readonly MetricHistorySeries[]): GpuComponent[] {
  return series
    .filter(s => s.kind === 'gpu')
    .map(s => ({ id: s.id, name: s.name, adapterLuid: s.adapterLuid, sensors: [] }));
}

/** Whether a metric's own chart has anything to draw in the exported range, by the section's own series pick. */
export function metricHasData(metric: HistoryMetric, series: readonly MetricHistorySeries[], primaryGpu: string): boolean {
  switch (metric) {
    case 'cpu': return hasPoints(series, 'cpu');
    case 'memory': return hasPoints(series, 'memory');
    case 'storage': return hasPoints(series, 'disk-read', 'disk-write');
    case 'network': return hasPoints(series, 'net-in', 'net-out');
    case 'gpu': {
      const gpu = resolvePrimaryGpu(gpuComponentsOf(series), primaryGpu);
      if (!gpu) return false;
      const load = pickGpuHistorySeries(series, gpu.adapterLuid ?? '', gpu.name).load;
      return load !== null && load.points.length > 0;
    }
  }
}

export interface MonitoringViewerTab extends MonitoringTabDef {
  key: HistoryMetric;
}

/**
 * The Monitoring page's own tabs, in its order, that have data in the report's range. The live-only
 * Detailed tab is never offered.
 */
export function monitoringViewerTabs(monitoring: ReportMonitoring | null): MonitoringViewerTab[] {
  if (!monitoring) return [];
  return TAB_DEFS.filter((def): def is MonitoringViewerTab => def.key !== 'detailed')
    .filter(def => metricHasData(def.key, monitoring.tabs[def.key] ?? [], monitoring.primaryGpu));
}
