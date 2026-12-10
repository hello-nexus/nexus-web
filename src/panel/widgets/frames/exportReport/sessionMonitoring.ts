import { fetchFpsSessionsInRange } from '../../../../api/fps';
import { fetchFanChannels } from '../../../../api/cooling';
import { fetchMonitoringHistory, type MetricHistoryFetchResult, type MetricHistorySeries } from '../../../../api/monitoringHistory';
import { fetchMonitoringHistoryApps } from '../../../../api/monitoringHistoryApps';
import { fetchMonitoringProcessInfo } from '../../../../api/monitoringProcessInfo';
import type { AppWindowSeries } from '../../../../api/monitoringHistoryApps';
import type { AppInfo, PackedMonitoring, ReportMonitoring } from '../../../../reportViewer/payload';
import { packMonitoring } from '../../../../reportViewer/historyPack';
import { monitoringViewerTabs } from '../../../../reportViewer/viewerTabs';
import { fillAppGaps } from '../../monitoring/page/appWindowHelpers';
import { appsSeriesParamFor, seriesQueryFor, type HistoryMetric } from '../../monitoring/page/metricHistoryHelpers';
import { looselyMatchesGame, normalizeName } from '../../../../reportViewer/gameMatch';
import { scrub } from './reportSpecs';

/** The service's ceiling on points per history response (its MaxMaxPoints): the finest step it will give a span. */
export const FINEST_MAX_POINTS = 2_000;
// The page's own ask for the per-app windows.
const APPS_MAX_POINTS = 100;
// The page's own ask for the sessions that mask the FPS overlay.
const SESSION_LIMIT = 5_000;

const METRICS: readonly HistoryMetric[] = ['cpu', 'gpu', 'memory', 'storage', 'network'];

// Apps kept beside the game for each tab's hover rows.
export const TOP_OTHER_APPS = 5;


/** The game's own process plus the busiest few others by the tab metric; every other process name is dropped. */
export function trimApps(apps: readonly AppWindowSeries[], gameName: string): AppWindowSeries[] {
  const game = normalizeName(gameName);
  const exact = apps.filter(a => game.length > 0 && normalizeName(a.name) === game);
  // Without an exact match the busiest process whose name contains the game's (or the reverse) stands in,
  // never several, so a short or generic title cannot pull unrelated processes in.
  const loose = apps.filter(a => looselyMatchesGame(a.name, gameName)).sort((x, y) => y.avg - x.avg);
  const gameApp = exact[0] ?? loose[0];
  const others = apps.filter(a => a !== gameApp).sort((x, y) => y.avg - x.avg).slice(0, TOP_OTHER_APPS);
  return gameApp ? [{ ...gameApp, isApp: true }, ...others] : others;
}

export interface SessionMonitoringDeps {
  history: typeof fetchMonitoringHistory;
  apps: typeof fetchMonitoringHistoryApps;
  sessions: typeof fetchFpsSessionsInRange;
  fans: typeof fetchFanChannels;
  processInfo: typeof fetchMonitoringProcessInfo;
}

const DEFAULT_DEPS: SessionMonitoringDeps = {
  history: fetchMonitoringHistory,
  apps: fetchMonitoringHistoryApps,
  sessions: fetchFpsSessionsInRange,
  fans: fetchFanChannels,
  processInfo: fetchMonitoringProcessInfo,
};

// A mocked answer is dev-build fixture data, never the machine's own.
const usable = (result: MetricHistoryFetchResult) => (result.data && !result.mocked && result.data.supported ? result.data : null);

/**
 * The Monitoring history for exactly [from, to], fetched the way the Monitoring page fetches it for each
 * tab (same series lists, the same apps and FPS-session calls) at the finest step the service offers, and
 * scrubbed of the PC name, addresses and paths in every name it carries. Null when the service holds no
 * history for the span (older than its retention, or Monitoring off), so the report is Summary alone.
 */
export async function fetchSessionMonitoring(
  from: number,
  to: number,
  hostname: string,
  primaryGpu: string,
  gameName: string,
  deps: SessionMonitoringDeps = DEFAULT_DEPS,
  // Name to foreground-app flag from the live process list, which the history endpoint does not carry.
  appFlags: ReadonlyMap<string, boolean> = new Map(),
): Promise<PackedMonitoring | null> {
  const clean = (name: string) => scrub(name, hostname);

  const [perMetric, fpsResult, sessions, apps, fans] = await Promise.all([
    Promise.all(METRICS.map(metric => deps.history({ from, to, maxPoints: FINEST_MAX_POINTS, series: seriesQueryFor(metric) }))),
    deps.history({ from, to, maxPoints: FINEST_MAX_POINTS, series: 'fps' }),
    deps.sessions(from, to, SESSION_LIMIT).catch(() => null),
    Promise.all(METRICS.map(metric => deps.apps({ from, to, series: appsSeriesParamFor(metric), maxPoints: APPS_MAX_POINTS }))),
    deps.fans().catch(() => null),
  ]);

  const tabs: ReportMonitoring['tabs'] = {};
  // The CPU and GPU tabs each ask for every fan; the same series is kept once.
  const fansById = new Map<string, MetricHistorySeries>();
  let stepSeconds: number | null = null;
  METRICS.forEach((metric, i) => {
    const data = usable(perMetric[i]);
    if (!data) return;
    stepSeconds = stepSeconds ?? data.stepSeconds;
    const series: MetricHistorySeries[] = [];
    for (const s of data.series) {
      if (s.kind === 'fps') continue;
      const cleaned = { ...s, name: clean(s.name) };
      if (s.kind === 'fan') {
        if (!fansById.has(s.id)) fansById.set(s.id, cleaned);
      } else {
        series.push(cleaned);
      }
    }
    if (series.some(s => s.points.length > 0)) tabs[metric] = series;
  });

  const appsByMetric: ReportMonitoring['apps'] = {};
  const infoNames = new Set<string>();
  METRICS.forEach((metric, i) => {
    const data = apps[i].data && !apps[i].mocked && apps[i].data!.supported ? apps[i].data! : null;
    if (!data || !tabs[metric]) return;
    const kept = trimApps(data.apps, gameName);
    for (const app of kept) infoNames.add(app.name);
    appsByMetric[metric] = kept
      .map(app => ({ ...app, isApp: app.isApp ?? appFlags.get(app.name), name: clean(app.name), points: fillAppGaps(app.points) }))
      .filter(app => app.name.length > 0);
  });

  // Only these three fields of the process info are kept: its path, hash and dates identify the machine.
  const appInfo: Record<string, AppInfo> = {};
  await Promise.all([...infoNames].map(async name => {
    const result = await deps.processInfo(name).catch(() => null);
    const data = result?.data;
    if (!data || result.mocked || !data.supported) return;
    const key = clean(name);
    const info: AppInfo = {};
    const version = clean(data.version ?? '');
    const description = clean(data.description ?? '');
    const publisher = clean(data.publisher ?? '');
    if (version) info.version = version;
    if (description) info.description = description;
    if (publisher) info.publisher = publisher;
    if (key && Object.keys(info).length > 0) appInfo[key] = info;
  }));

  const monitoring: ReportMonitoring = {
    stepSeconds,
    tabs,
    fans: [...fansById.values()],
    fps: usable(fpsResult)?.series.find(s => s.kind === 'fps')?.points ?? [],
    fpsSessions: sessions?.sessions ?? [],
    apps: appsByMetric,
    ...(Object.keys(appInfo).length > 0 ? { appInfo } : {}),
    fanRoles: (fans?.channels ?? []).flatMap(ch => {
      const role = ch.role;
      return ch.seriesId && (role === 'cpu' || role === 'gpu') ? [{ id: `fan:${ch.seriesId}`, role, name: clean(ch.name) }] : [];
    }),
    primaryGpu: clean(primaryGpu),
  };
  return monitoringViewerTabs(monitoring).length > 0 ? packMonitoring(monitoring) : null;
}
