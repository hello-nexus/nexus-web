import type { GameReport } from '../api/fps';
import { chartSpecs, pointsOf, type ChartSpec } from '../panel/widgets/frames/reportCharts';

export type ViewerTabKey = 'overview' | 'cpu' | 'gpu' | 'memory';

export interface ViewerTab {
  key: ViewerTabKey;
  labelKey: string;
  /** A chart with a `height` is drawn full width; the rest share a two-column grid. */
  charts: ChartSpec[];
}

const TAB_LABEL_KEYS: Record<ViewerTabKey, string> = {
  overview: 'reportViewer.tab.overview',
  cpu: 'monitoring.tab.cpu',
  gpu: 'monitoring.tab.gpu',
  memory: 'monitoring.tab.memory',
};

const WIDE_CHART_HEIGHT = 200;

const hasData = (report: GameReport, spec: ChartSpec) => spec.series.some(s => pointsOf(report, s.id, spec.convert).length > 0);

/**
 * The report's tabs, built from the same combined chart specs the app draws: Overview (frame rate and
 * frametime, full width), then CPU, GPU and Memory, each carrying its own device's series. A chart with no
 * readings is dropped, and a tab left with no chart is dropped with it.
 */
export function viewerTabs(report: GameReport, specs: ChartSpec[] = chartSpecs('system', 'c')): ViewerTab[] {
  const spec = (titleKey: string) => specs.find(s => s.titleKey === titleKey);
  const onlySeries = (s: ChartSpec | undefined, prefix: string): ChartSpec | null => {
    if (!s) return null;
    const series = s.series.filter(x => x.id.startsWith(`${prefix}.`));
    return series.length > 0 ? { ...s, series } : null;
  };
  const wide = (s: ChartSpec | undefined): ChartSpec | null => (s ? { ...s, height: s.height ?? WIDE_CHART_HEIGHT } : null);

  const deviceCharts = (prefix: string) => ['load', 'temp', 'clock', 'power'].map(k => onlySeries(spec(`frames.reports.chart.${k}`), prefix));
  const tabs: { key: ViewerTabKey; charts: (ChartSpec | null)[] }[] = [
    { key: 'overview', charts: [wide(spec('frames.reports.chart.fps')), wide(spec('settings.perfOverlay.item.frametime'))] },
    { key: 'cpu', charts: deviceCharts('cpu') },
    { key: 'gpu', charts: [...deviceCharts('gpu'), onlySeries(spec('frames.reports.chart.memory'), 'gpu')] },
    { key: 'memory', charts: [wide(spec('frames.reports.chart.memory'))] },
  ];
  return tabs
    .map(tab => ({ key: tab.key, labelKey: TAB_LABEL_KEYS[tab.key], charts: tab.charts.filter((c): c is ChartSpec => c !== null && hasData(report, c)) }))
    .filter(tab => tab.charts.length > 0);
}
