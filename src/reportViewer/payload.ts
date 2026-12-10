import type { FpsRangeSession, GameReport } from '../api/fps';
import type { MetricHistoryPoint, MetricHistorySeries } from '../api/monitoringHistory';
import type { AppWindowSeries } from '../api/monitoringHistoryApps';
import type { HistoryMetric } from '../panel/widgets/monitoring/page/metricHistoryHelpers';
import type { DateFormat, NumberFormat, TempUnit, TimeFormat } from '../lib/units';

// The JSON a report file embeds. Pure data and types only: the app's export module builds it and the
// standalone viewer reads it, and neither side may pull the other's runtime in.

/** The PC's parts as shown on the report. Display strings only; the exporter scrubs anything identifying. */
export interface ReportSpecs {
  cpu: string;
  gpus: string[];
  memory: string;
  motherboard: string;
  drives: string[];
  os: string;
}

export interface ReportSession {
  startedUtcMs: number;
  endedUtcMs: number;
  focusedSec: number;
  avgFps: number;
  p1Fps: number;
  dispW: number;
  dispH: number;
  refreshHz: number;
  fullscreen: boolean;
  capped: boolean;
}

export interface FpsPoint {
  t: number;
  avg: number;
  max: number;
}

/**
 * What the Monitoring page's history view needs to be redrawn for the session's own span: the same
 * `/monitoring/history` series each tab requests (the FPS series held apart, since every tab overlays the
 * same one), the sessions that mask the FPS overlay, and the per-app windows behind the hover tooltip.
 */
export interface AppInfo {
  version?: string;
  description?: string;
  publisher?: string;
}

export interface ReportMonitoring {
  /** Point spacing of the history responses, as the service reported it. */
  stepSeconds: number | null;
  /** The series each metric tab queries, FPS and fans excluded. A tab that was not fetched or came back empty is absent. */
  tabs: Partial<Record<HistoryMetric, MetricHistorySeries[]>>;
  /** The fan series the CPU and GPU tabs both query, held once and handed to both. */
  fans: MetricHistorySeries[];
  fps: MetricHistoryPoint[];
  fpsSessions: FpsRangeSession[];
  /** `/monitoring/history/apps` for each tab, as the page asks for it. */
  apps: Partial<Record<HistoryMetric, AppWindowSeries[]>>;
  /** True when each tab's apps are exactly those the hover tooltip can list at some instant (older reports kept the game plus the top 5). */
  appsUnion?: boolean;
  /** Version, description and publisher of each listed app, by name. Never a path or hash. Absent in older reports. */
  appInfo?: Record<string, AppInfo>;
  /** Fans marked for the CPU or the GPU in Cooling, which decide the fan-speed ribbon; `id` is the history series id. */
  fanRoles: { id: string; role: 'cpu' | 'gpu'; name: string }[];
  /** The GPU the Monitoring GPU tab shows; empty lets the viewer take the first GPU the history carries. */
  primaryGpu: string;
}

/** A series as columns: `t0`, then `dt` steps of `step` ms from the previous point, and the quantized values. */
export interface PackedPoints {
  t0: number;
  step: number;
  dt: number[];
  avg: number[];
  /** The per-app packs write `dt` and `avg` as runs (see historyPack.packRuns). */
  runs?: boolean;
  /** Absent when the series has no separate peak (the per-app windows). */
  max?: number[];
}

export type PackedSeries = Omit<MetricHistorySeries, 'points'> & { p: PackedPoints };
export type PackedApp = Omit<AppWindowSeries, 'points'> & { p: PackedPoints };

/** `ReportMonitoring` as embedded in the file; `historyPack` converts both ways. */
export type PackedMonitoring = Omit<ReportMonitoring, 'tabs' | 'fans' | 'fps' | 'apps'> & {
  tabs: Partial<Record<HistoryMetric, PackedSeries[]>>;
  fans: PackedSeries[];
  fps: PackedPoints;
  apps: Partial<Record<HistoryMetric, PackedApp[]>>;
};

export interface ReportPayload {
  /** Bumped when the shape changes incompatibly. */
  version: 1;
  /** Language code of `strings`. */
  language: string;
  strings: Record<string, string>;
  prefs: { timeFormat: TimeFormat; dateFormat: DateFormat; numberFormat: NumberFormat; tempUnit: TempUnit };
  gameName: string;
  /** The Nexus version that made the export, from the running service. */
  nexusVersion: string;
  exportedUtcMs: number;
  session: ReportSession;
  /** The full report, or null for a recording that only has its FPS timeline. */
  report: GameReport | null;
  /** The FPS timeline of a recording with no report. */
  fpsPoints: FpsPoint[] | null;
  /** The PC's specs at export time; null when the service could not provide them. */
  specs: ReportSpecs | null;
  /** The Monitoring history for the session's span; null when the service holds none for it. */
  monitoring: PackedMonitoring | null;
}

/**
 * Every translation key the viewer reads. The exporter resolves these in the user's language and embeds
 * them, so the viewer carries no locale files. Keys read by the shared chart and tab components are
 * listed here too; a test keeps that list in step with their source.
 */
export const VIEWER_STRING_KEYS: readonly string[] = [
  'app.window.close',
  'chart.addEvent',
  'chart.waiting',
  'common.clearSearch',
  'common.tabs.scrollLeft',
  'common.tabs.scrollRight',
  'devices.specs.row.graphicsCard',
  'devices.specs.row.memory',
  'devices.specs.row.monitor',
  'devices.specs.row.motherboard',
  'devices.specs.row.osBuild',
  'devices.specs.row.processor',
  'devices.specs.row.storage',
  'diagnostics.summary.more',
  'diagnostics.duration.seconds',
  'frames.reports.away',
  'frames.reports.chart.clock',
  'frames.reports.chart.fps',
  'frames.reports.chart.load',
  'frames.reports.chart.memory',
  'frames.reports.chart.power',
  'frames.reports.chart.temp',
  'frames.reports.series.average',
  'frames.reports.series.cpu',
  'frames.reports.series.fps',
  'frames.reports.series.gpu',
  'frames.reports.series.ram',
  'frames.reports.series.vram',
  'frames.reports.series.worstFrame',
  'frames.reports.stat.duration',
  'frames.reports.stat.maxCpuTemp',
  'frames.reports.stat.maxGpuTemp',
  'frames.reports.stat.started',
  'frames.session.displayMode',
  'frames.session.frameCap',
  'frames.session.fullscreen',
  'frames.session.uncapped',
  'frames.session.windowed',
  'frames.drill.timeline',
  'frames.timeline.noData',
  'monitoring.fpsOverlay.tooltip',
  'monitoring.history.avg',
  'monitoring.history.download',
  'monitoring.history.brushAriaLabel',
  'monitoring.history.error',
  'monitoring.history.gpuUnavailable',
  'monitoring.history.max',
  'monitoring.history.read',
  'monitoring.history.retry',
  'monitoring.history.rpm.hintCpu',
  'monitoring.history.rpm.hintGpu',
  'monitoring.history.rpm.markedFans',
  'monitoring.history.process.clearSnapshot',
  'monitoring.history.process.group.apps',
  'monitoring.history.process.group.background',
  'monitoring.history.process.noMatches',
  'monitoring.history.process.openDetails',
  'monitoring.history.process.searchPlaceholder',
  'monitoring.history.process.sortAriaLabel',
  'monitoring.history.process.sortName',
  'monitoring.history.process.sortRecent',
  'monitoring.history.process.snapshotAt',
  'monitoring.history.process.sortUsage',
  'monitoring.history.unsupported',
  'monitoring.history.upload',
  'monitoring.history.zoomOut',
  'monitoring.history.write',
  'monitoring.processDetail.ariaLabel',
  'monitoring.processDetail.info.description',
  'monitoring.processDetail.info.publisher',
  'monitoring.processDetail.info.title',
  'monitoring.processDetail.info.version',
  'monitoring.processDetail.live.cpu',
  'monitoring.processDetail.live.gpu',
  'monitoring.processDetail.live.memory',
  'monitoring.processDetail.live.vram',
  'monitoring.ranked.empty',
  'monitoring.tab.cpu',
  'monitoring.tab.gpu',
  'monitoring.tab.memory',
  'monitoring.tab.network',
  'monitoring.tab.storage',
  'reportViewer.exportedAt',
  'reportViewer.nexusVersion',
  'reportViewer.specs.title',
  'reportViewer.summary',
  'reportViewer.tabsLabel',
  'reportViewer.title',
  'settings.perfOverlay.item.frametime',
  'steam.fps.capped',
  'steam.stat.fps1pctLow',
  'steam.stat.fpsAvg',
];
