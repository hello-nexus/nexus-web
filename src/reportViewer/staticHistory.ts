import type { MetricHistorySeries } from '../api/monitoringHistory';
import type { UseMetricHistoryResult } from '../hooks/useMetricHistory';

const noop = () => {};

/**
 * The Monitoring page's history result for a window that never moves: the embedded series over the session's
 * own span, with no loading, no live edge and nothing to navigate. The shared history section reads only
 * these fields, so it draws exactly what the page would for this range.
 */
export function staticHistory(
  domain: [number, number],
  series: MetricHistorySeries[],
  stepSeconds: number | null,
): UseMetricHistoryResult {
  return {
    silhouette: [],
    series,
    domain,
    stripDomain: domain,
    rangeKey: 'custom',
    lastPresetKey: '30m',
    following: false,
    dragging: false,
    loading: false,
    error: false,
    mocked: false,
    supported: true,
    retentionDays: 0,
    retentionKnown: true,
    stepSeconds,
    viewportGeneration: 0,
    setRange: noop,
    onBrushChange: noop,
    onChartDragSelect: noop,
    onChartWheelZoom: () => false,
    detach: noop,
    backToLive: noop,
    retry: noop,
  };
}
