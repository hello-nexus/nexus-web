import type { GameReport } from '../api/fps';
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

export interface ReportPayload {
  /** Bumped when the shape changes incompatibly. */
  version: 1;
  /** Language code of `strings`. */
  language: string;
  strings: Record<string, string>;
  prefs: { timeFormat: TimeFormat; dateFormat: DateFormat; numberFormat: NumberFormat; tempUnit: TempUnit };
  gameName: string;
  exportedUtcMs: number;
  session: ReportSession;
  /** The full report, or null for a recording that only has its FPS timeline. */
  report: GameReport | null;
  /** The FPS timeline of a recording with no report. */
  fpsPoints: FpsPoint[] | null;
  /** The PC's specs at export time; null when the service could not provide them. */
  specs: ReportSpecs | null;
}

/**
 * Every translation key the viewer reads. The exporter resolves these in the user's language and embeds
 * them, so the viewer carries no locale files. Keys read by the shared chart and tab components are
 * listed here too; a test keeps that list in step with their source.
 */
export const VIEWER_STRING_KEYS: readonly string[] = [
  'chart.addEvent',
  'chart.waiting',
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
  'monitoring.history.avg',
  'monitoring.history.max',
  'monitoring.tab.cpu',
  'monitoring.tab.gpu',
  'monitoring.tab.memory',
  'reportViewer.madeWith',
  'reportViewer.specs.asOf',
  'reportViewer.specs.title',
  'reportViewer.summary',
  'reportViewer.tab.overview',
  'reportViewer.tabsLabel',
  'settings.perfOverlay.item.frametime',
  'steam.fps.capped',
  'steam.stat.fps1pctLow',
  'steam.stat.fpsAvg',
];
