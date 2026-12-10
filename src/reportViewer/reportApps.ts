import type { AppWindowSeries } from '../api/monitoringHistoryApps';
import type { ProcessListItem } from '../panel/widgets/monitoring/page/ProcessListSection';

/** The apps list for the visible window: each app's mean over the points inside it, as the page's window query returns. */
export function appsInWindow(apps: readonly AppWindowSeries[], [from, to]: readonly [number, number]): ProcessListItem[] {
  const items: ProcessListItem[] = [];
  for (const app of apps) {
    const points = app.points.filter(p => p.t >= from && p.t <= to);
    if (points.length === 0) continue;
    const values = points.map(p => p.avg);
    items.push({ name: app.name, current: values.reduce((a, b) => a + b, 0) / values.length, values });
  }
  return items;
}

/** The installed RAM in MiB from the specs line ("32 GB DDR5..."), which rescales a memory app's MB onto the chart's percent axis. */
export function memoryTotalMbOf(memorySpec: string | undefined): number | null {
  const gb = memorySpec?.match(/^\s*(\d+(?:[.,]\d+)?)\s*GB/i)?.[1];
  return gb ? parseFloat(gb.replace(',', '.')) * 1024 : null;
}
