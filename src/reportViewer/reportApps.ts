import type { AppWindowSeries } from '../api/monitoringHistoryApps';
import type { HistoryMetric } from '../panel/widgets/monitoring/page/metricHistoryHelpers';
import type { ProcessUsageValues } from '../panel/widgets/monitoring/page/ProcessDetailView';
import { looselyMatchesGame } from './gameMatch';
import type { ProcessListItem } from '../panel/widgets/monitoring/page/ProcessListSection';

/** The apps list for the visible window: each app's mean over the points inside it, as the page's window query returns. A report from before the flag was exported counts the session's game as an app. */
export function appsInWindow(apps: readonly AppWindowSeries[], [from, to]: readonly [number, number], gameName: string): ProcessListItem[] {
  const items: ProcessListItem[] = [];
  // Without flags the game is the process matching its name, else the exporter's first slot, which it reserves for the game.
  const unflagged = apps.every(a => a.isApp === undefined);
  const gameRow = apps.find(a => looselyMatchesGame(a.name, gameName)) ?? apps[0];
  for (const app of apps) {
    const points = app.points.filter(p => p.t >= from && p.t <= to);
    if (points.length === 0) continue;
    const values = points.map(p => p.avg);
    const isApp = app.isApp ?? (unflagged && app === gameRow);
    items.push({ name: app.name, current: values.reduce((a, b) => a + b, 0) / values.length, values, isApp });
  }
  return items;
}

/** The installed RAM in MiB from the specs line ("32 GB DDR5..."), which rescales a memory app's MB onto the chart's percent axis. */
export function memoryTotalMbOf(memorySpec: string | undefined): number | null {
  const gb = memorySpec?.match(/^\s*(\d+(?:[.,]\d+)?)\s*GB/i)?.[1];
  return gb ? parseFloat(gb.replace(',', '.')) * 1024 : null;
}

const TAB_VALUE: Partial<Record<HistoryMetric, keyof ProcessUsageValues>> = { cpu: 'cpu', memory: 'memory', gpu: 'gpu', storage: 'storage', network: 'network' };

/** One app's usage figures for the detail panel: its mean over the window on each tab that lists it; a tab without it gives no figure. */
export function appUsageValues(apps: Partial<Record<HistoryMetric, AppWindowSeries[]>>, name: string, window: readonly [number, number]): ProcessUsageValues {
  const values: ProcessUsageValues = {};
  for (const [metric, key] of Object.entries(TAB_VALUE) as [HistoryMetric, keyof ProcessUsageValues][]) {
    const app = apps[metric]?.find(a => a.name === name);
    const item = app && appsInWindow([app], window, '')[0];
    if (!item) continue;
    values[key] = item.current;
    if (metric === 'gpu' && app.vramAvgMb != null) values.vram = app.vramAvgMb;
  }
  return values;
}
