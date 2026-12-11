import type { AppWindowSeries } from '../../../api/monitoringHistoryApps';
import type { DiagnosticsTemperaturesResponse, DiagnosticsTemperatureKind } from '../../../api/diagnostics';
import type { FpsRangeSession } from '../../../api/fps';
import type { GuardResponse } from '../../../api/cooling';

export const HOME_WINDOW_DAYS = 7;
export const HOME_TEMPERATURE_HOURS = HOME_WINDOW_DAYS * 24;
const DAY_MS = 86_400_000;
// Below this a share would show as zero at the displayed precision, so the app is left out.
const MIN_APP_PERCENT = 0.05;

export interface HomeApp { name: string; percent: number }

/**
 * The apps with the largest share of the machine's CPU over the window, busiest first. A share is averaged over
 * every tick, so it is small: ranking uses the unrounded value and the caller shows one decimal.
 */
export function topApps(apps: readonly AppWindowSeries[], limit = 3): HomeApp[] {
  return apps
    .map(a => ({ name: a.name, percent: a.avg }))
    .filter(a => Number.isFinite(a.percent) && a.percent >= MIN_APP_PERCENT)
    .sort((a, b) => b.percent - a.percent)
    .slice(0, limit);
}

export interface HomeHottest { kind: DiagnosticsTemperatureKind; peakC: number; episodes: number | null }

/**
 * The hottest CPU or GPU reading of the window, with the overheating episodes of that same component kind.
 * The episode list is cut by the service: when it was cut and holds other kinds too, the count is unknown (null)
 * rather than an undercount. Null when nothing was recorded.
 */
export function hottestMoment(temps: DiagnosticsTemperaturesResponse | null): HomeHottest | null {
  if (!temps || !temps.supported) return null;
  let best: { kind: DiagnosticsTemperatureKind; peakC: number } | null = null;
  for (const series of temps.series) {
    if (series.kind !== 'cpu' && series.kind !== 'gpu') continue;
    for (const p of series.points) {
      if (Number.isFinite(p.max) && p.max > 0 && (best === null || p.max > best.peakC)) best = { kind: series.kind, peakC: p.max };
    }
  }
  if (!best) return null;
  // An older service sends no episode kind: the count is then unknown, never a guess.
  const known = temps.episodes.every(e => e.kind !== undefined);
  const own = temps.episodes.filter(e => e.kind === best.kind);
  const cut = temps.episodeTotal !== undefined && temps.episodeTotal > temps.episodes.length;
  const episodes = !known ? null : !cut ? own.length : own.length === temps.episodes.length ? temps.episodeTotal! : null;
  return { ...best, episodes };
}

export interface HomeGuardCatch { peakC: number; atUtcMs: number }

/** A thermal guard trip inside the window that has ended: the guard stepped in and the PC recovered. */
export function guardCatch(guard: GuardResponse | null, nowMs: number): HomeGuardCatch | null {
  const trip = guard?.lastTrip;
  if (!trip || trip.endedAtUtcMs == null || !Number.isFinite(trip.peakC)) return null;
  if (nowMs - trip.atUtcMs > HOME_WINDOW_DAYS * DAY_MS) return null;
  return { peakC: trip.peakC, atUtcMs: trip.atUtcMs };
}

export interface HomeGaming { ms: number; topGame: string; topAvgFps: number | null }

/**
 * Time played in the window (wall clock from start to end; the sessions route has no focused seconds), the most
 * played game and its time-weighted average FPS. A session that began before the window counts only the part
 * inside it. A session reporting no FPS keeps its time but is left out of the average. Null when nothing was played.
 */
export function gamingWeek(sessions: readonly FpsRangeSession[], fromMs: number, toMs: number): HomeGaming | null {
  const perGame = new Map<string, { name: string; ms: number; fpsMs: number; fpsTime: number }>();
  let total = 0;
  for (const s of sessions) {
    const ms = Math.min(s.endedUtcMs, toMs) - Math.max(s.startedUtcMs, fromMs);
    if (!(ms > 0)) continue;
    total += ms;
    const g = perGame.get(s.gameKey) ?? { name: s.name, ms: 0, fpsMs: 0, fpsTime: 0 };
    g.ms += ms;
    if (Number.isFinite(s.avgFps) && s.avgFps > 0) { g.fpsMs += s.avgFps * ms; g.fpsTime += ms; }
    perGame.set(s.gameKey, g);
  }
  let top: { name: string; ms: number; fpsMs: number; fpsTime: number } | null = null;
  for (const g of perGame.values()) if (top === null || g.ms > top.ms) top = g;
  if (!top || total <= 0) return null;
  return { ms: total, topGame: top.name, topAvgFps: top.fpsTime > 0 ? top.fpsMs / top.fpsTime : null };
}

export type HomeExampleGroup = 'analyze' | 'report' | 'build';

export interface HomeExample {
  id: string;
  group: HomeExampleGroup;
  /** Translation key of the ready prompt. */
  key: string;
  params?: Record<string, string>;
}

/** The one-click prompts; the first analysis names the busiest app when one is known. */
export function homeExamples(topApp: string | null): HomeExample[] {
  return [
    topApp
      ? { id: 'appCpu', group: 'analyze', key: 'wingman.home.example.appCpu', params: { app: topApp } }
      : { id: 'heavyApps', group: 'analyze', key: 'wingman.home.example.heavyApps' },
    { id: 'hot', group: 'analyze', key: 'wingman.home.example.hot' },
    { id: 'health', group: 'analyze', key: 'wingman.home.example.health' },
    { id: 'week', group: 'report', key: 'wingman.home.example.week' },
    { id: 'cooling', group: 'report', key: 'wingman.home.example.cooling' },
    { id: 'tempsWidget', group: 'build', key: 'wingman.home.example.tempsWidget' },
    { id: 'appsWidget', group: 'build', key: 'wingman.home.example.appsWidget' },
  ];
}
