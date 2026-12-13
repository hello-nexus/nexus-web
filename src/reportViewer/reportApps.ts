import type { AppWindowSeries } from '../api/monitoringHistoryApps';
import type { HistoryMetric } from '../panel/widgets/monitoring/page/metricHistoryHelpers';
import type { ProcessUsageValues } from '../panel/widgets/monitoring/page/ProcessDetailView';
import { currentAppValueMap, fillAppGaps, nearestAppValueAt } from '../panel/widgets/monitoring/page/appWindowHelpers';
import { looselyMatchesGame } from './gameMatch';
import type { ProcessListItem } from '../panel/widgets/monitoring/page/ProcessListSection';

// Room for a full-resolution series; the page's own cap would cut a long session short.
const REPORT_MAX_FILLED_POINTS = 10_000;

export const fillReportAppGaps = (points: AppWindowSeries['points']) => fillAppGaps(points, REPORT_MAX_FILLED_POINTS);

/** The list rows as the page builds them: sparkline inside the window, value at the selected frame. */
export function appsInWindow(
  apps: readonly AppWindowSeries[], [from, to]: readonly [number, number], selectedFrameMs: number, gameName: string,
): ProcessListItem[] {
  const values = currentAppValueMap(apps, selectedFrameMs);
  const unflagged = apps.every(a => a.isApp === undefined);
  const gameRow = apps.find(a => looselyMatchesGame(a.name, gameName));
  const items: ProcessListItem[] = [];
  for (const app of apps) {
    const points = app.points.filter(p => p.t >= from && p.t <= to);
    if (points.length === 0) continue;
    items.push({
      name: app.name,
      current: values.get(app.name) ?? app.avg,
      values: points.map(p => p.avg),
      startedAtMs: app.startedAtMs,
      isApp: app.isApp ?? (unflagged && app === gameRow),
    });
  }
  return items;
}

/** The installed RAM in MiB from the specs line ("32 GB DDR5..."), which rescales a memory app's MB onto the chart's percent axis. */
export function memoryTotalMbOf(memorySpec: string | undefined): number | null {
  const gb = memorySpec?.match(/^\s*(\d+(?:[.,]\d+)?)\s*GB/i)?.[1];
  return gb ? parseFloat(gb.replace(',', '.')) * 1024 : null;
}

const TAB_VALUE: Partial<Record<HistoryMetric, keyof ProcessUsageValues>> = { cpu: 'cpu', memory: 'memory', gpu: 'gpu', storage: 'storage', network: 'network' };

/** One app's usage figures at the selected frame, on each tab that lists it; a tab without it gives no figure. */
export function appUsageValues(apps: Partial<Record<HistoryMetric, AppWindowSeries[]>>, name: string, selectedFrameMs: number): ProcessUsageValues {
  const values: ProcessUsageValues = {};
  for (const [metric, key] of Object.entries(TAB_VALUE) as [HistoryMetric, keyof ProcessUsageValues][]) {
    const app = apps[metric]?.find(a => a.name === name);
    if (!app) continue;
    const value = nearestAppValueAt(app.points, selectedFrameMs);
    if (value == null) continue;
    values[key] = value;
    if (metric === 'gpu' && app.vramAvgMb != null) values.vram = app.vramAvgMb;
  }
  return values;
}

/** Mean and peak of the app's series inside the window, as a window fetch reports them. */
export function appWindowStats(points: AppWindowSeries['points'], [from, to]: readonly [number, number]): { points: AppWindowSeries['points']; avg: number; max: number } {
  const inside = points.filter(p => p.t >= from && p.t <= to);
  const sum = inside.reduce((acc, p) => acc + p.avg, 0);
  return { points: inside, avg: inside.length ? sum / inside.length : 0, max: inside.reduce((m, p) => Math.max(m, p.avg), 0) };
}
