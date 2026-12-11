import type { AppWindowSeries } from '../../../api/monitoringHistoryApps';
import type { DiagnosticsTemperaturesResponse, DiagnosticsTemperatureKind } from '../../../api/diagnostics';
import type { FpsGameSummary } from '../../../api/fps';
import type { GuardResponse } from '../../../api/cooling';

export const HOME_WINDOW_DAYS = 7;
export const HOME_TEMPERATURE_HOURS = HOME_WINDOW_DAYS * 24;
const GUARD_RECENT_DAYS = 30;
const DAY_MS = 86_400_000;

export interface HomeApp { name: string; percent: number }

/** The apps that used the most CPU over the window, busiest first; apps that rounded to nothing are left out. */
export function topApps(apps: readonly AppWindowSeries[], limit = 3): HomeApp[] {
  return apps
    .map(a => ({ name: a.name, percent: Math.round(a.avg) }))
    .filter(a => Number.isFinite(a.percent) && a.percent > 0)
    .sort((a, b) => b.percent - a.percent)
    .slice(0, limit);
}

export interface HomeHottest { kind: DiagnosticsTemperatureKind; peakC: number; episodes: number }

/** The hottest CPU or GPU reading of the window, plus how many overheating episodes the service logged. Null when nothing was recorded. */
export function hottestMoment(temps: DiagnosticsTemperaturesResponse | null): HomeHottest | null {
  if (!temps || !temps.supported) return null;
  let best: { kind: DiagnosticsTemperatureKind; peakC: number } | null = null;
  for (const series of temps.series) {
    if (series.kind !== 'cpu' && series.kind !== 'gpu') continue;
    for (const p of series.points) {
      if (Number.isFinite(p.max) && p.max > 0 && (best === null || p.max > best.peakC)) best = { kind: series.kind, peakC: p.max };
    }
  }
  return best ? { ...best, peakC: Math.round(best.peakC), episodes: temps.episodes.length } : null;
}

export interface HomeGuardCatch { peakC: number; atUtcMs: number }

/** A recent thermal guard trip that has ended: the guard stepped in and the PC recovered. */
export function guardCatch(guard: GuardResponse | null, nowMs: number): HomeGuardCatch | null {
  const trip = guard?.lastTrip;
  if (!trip || trip.endedAtUtcMs == null) return null;
  if (nowMs - trip.atUtcMs > GUARD_RECENT_DAYS * DAY_MS) return null;
  return { peakC: Math.round(trip.peakC), atUtcMs: trip.atUtcMs };
}

export interface HomeGaming { hours: number; sessions: number; topGame: string; topAvgFps: number }

/** Time played and the most played game, from the recorded sessions. Null when nothing was recorded. */
export function gamingTotals(games: Iterable<FpsGameSummary>): HomeGaming | null {
  let seconds = 0;
  let sessions = 0;
  let top: FpsGameSummary | null = null;
  for (const g of games) {
    seconds += g.focusedSec;
    sessions += g.sessions;
    if (top === null || g.focusedSec > top.focusedSec) top = g;
  }
  if (!top || sessions <= 0 || seconds <= 0) return null;
  return { hours: Math.round(seconds / 360) / 10, sessions, topGame: top.name, topAvgFps: Math.round(top.avgFps) };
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
