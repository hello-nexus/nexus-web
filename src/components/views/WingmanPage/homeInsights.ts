import type { AppWindowSeries } from '../../../api/monitoringHistoryApps';
import type { DiagnosticsSmartResponse, DiagnosticsSystemResponse, DiagnosticsTemperaturesResponse, DiagnosticsTemperatureKind } from '../../../api/diagnostics';
import type { DayBreakdown, DayTotal } from '../../../hooks/useScreenTimeBrowse';
import type { FpsRangeSession } from '../../../api/fps';
import type { GuardResponse } from '../../../api/cooling';
import type { UpdateStatus } from '../../../api/update';
import type { TemperatureAppUsage } from '../../../api/homeInsights';
import { convertTemperature, tempUnitSymbol, type DateFormat, type TempUnit } from '../../../lib/units';
import { formatDuration } from '../../../lib/formatDuration';
import { formatBillingDate } from '../SettingsView/Account/billingUtils';
import { gamingWeek, guardCatch, longestSession, type HomeExampleContext } from './homeSummary';
import type { HomeTarget } from './homeTargets';

/** How many insight cards Home shows: the most interesting ones that have data. */
export const HOME_CARD_COUNT = 6;
const MIN_APP_PEAK_PERCENT = 1;

/** Everything the cards read, fetched once. A source that is missing, unsupported or sample data is null or empty. */
export interface HomeInputs {
  nowMs: number;
  fromMs: number;
  apps: readonly AppWindowSeries[] | null;
  temps: DiagnosticsTemperaturesResponse | null;
  tempApps: TemperatureAppUsage | null;
  guard: GuardResponse | null;
  sessions: readonly FpsRangeSession[];
  days: readonly DayBreakdown[];
  range: readonly DayTotal[];
  system: DiagnosticsSystemResponse | null;
  smart: DiagnosticsSmartResponse | null;
  update: UpdateStatus | null;
  /** Every source has answered (or failed), so a verdict built from them will not change when the rest arrives. */
  loaded?: boolean;
}

export const EMPTY_HOME_INPUTS: HomeInputs = {
  nowMs: 0, fromMs: 0, apps: null, temps: null, tempApps: null, guard: null, sessions: [], days: [], range: [], system: null, smart: null, update: null,
};

export type HomeCardId =
  | 'hotApp' | 'peakTemp' | 'appPeak' | 'busiestHour' | 'longestSession' | 'mostPlayed'
  | 'activeDay' | 'guard' | 'stability' | 'powerOn';

export interface HomeCard {
  id: HomeCardId;
  /** Big text: a number, duration, time or weekday, already formatted for the locale. */
  value: string;
  /** Translation key of the sentence under the value; params may carry community text (app and game names). */
  detailKey: string;
  detailParams: Record<string, string>;
  target: HomeTarget;
}

export interface HomeFormat {
  whole(n: number): string;
  percent(fraction: number): string;
  temp(c: number): string;
  duration(ms: number): string;
  weekday(ms: number): string;
  hour(h: number): string;
  days(n: number): string;
  date(ms: number): string;
  /** "5 minutes ago" style, relative to nowMs. */
  ago(ms: number, nowMs: number): string;
}

export function makeHomeFormat(language: string, tempUnit: TempUnit, dateFormat: DateFormat): HomeFormat {
  const whole = new Intl.NumberFormat(language, { maximumFractionDigits: 0 });
  const percent = new Intl.NumberFormat(language, { style: 'percent', maximumFractionDigits: 0 });
  const day = new Intl.NumberFormat(language, { style: 'unit', unit: 'day', unitDisplay: 'long', maximumFractionDigits: 0 });
  const weekday = new Intl.DateTimeFormat(language, { weekday: 'long' });
  const hour = new Intl.DateTimeFormat(language, { hour: 'numeric' });
  const relative = new Intl.RelativeTimeFormat(language, { numeric: 'auto' });
  return {
    whole: n => whole.format(n),
    percent: f => percent.format(f),
    temp: c => `${whole.format(convertTemperature(c, tempUnit))}${tempUnitSymbol(tempUnit)}`,
    duration: formatDuration,
    weekday: ms => weekday.format(new Date(ms)),
    hour: h => hour.format(new Date(2000, 0, 1, h)),
    days: n => day.format(n),
    date: ms => formatBillingDate(new Date(ms).toISOString(), dateFormat, language),
    ago: (ms, nowMs) => {
      const sec = Math.round((ms - nowMs) / 1000);
      const abs = Math.abs(sec);
      if (abs < 60) return relative.format(Math.min(sec, 0), 'second');
      if (abs < 3600) return relative.format(Math.round(sec / 60), 'minute');
      if (abs < 86_400) return relative.format(Math.round(sec / 3600), 'hour');
      return relative.format(Math.round(sec / 86_400), 'day');
    },
  };
}

/** A local calendar day key, as the screen time routes take it. */
export function localDateKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** The local midnight of a screen time day key, in ms. */
function dayKeyMs(key: string): number {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}

const RANGE = '7d' as const;

/** Episode spans merged into disjoint intervals, so a bucket shared by two episodes is counted once. */
function mergedSpans(spans: Array<[number, number]>): Array<[number, number]> {
  const sorted = spans.filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a).sort((x, y) => x[0] - y[0]);
  const out: Array<[number, number]> = [];
  for (const [a, b] of sorted) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/**
 * Overheating episodes this week, and the app that was in the foreground for most of them. A bucket's app time is
 * weighted by how much of the bucket the episodes cover (the end of an episode is exclusive).
 */
export function hotAppCard(temps: DiagnosticsTemperaturesResponse | null, tempApps: TemperatureAppUsage | null, fmt: HomeFormat): HomeCard | null {
  if (!temps || !temps.supported) return null;
  const count = temps.episodeTotal ?? temps.episodes.length;
  if (!(count > 0)) return null;
  const perApp = new Map<string, { name: string; ms: number }>();
  if (tempApps?.supported && tempApps.bucketMinutes > 0) {
    const widthMs = tempApps.bucketMinutes * 60_000;
    const spans = mergedSpans(temps.episodes.map(e => [Date.parse(e.startUtc), Date.parse(e.endUtc)]));
    for (const b of tempApps.buckets) {
      const bucketEnd = b.startUtcMs + widthMs;
      let covered = 0;
      for (const [a, z] of spans) covered += Math.max(0, Math.min(z, bucketEnd) - Math.max(a, b.startUtcMs));
      if (covered <= 0) continue;
      const weight = Math.min(1, covered / widthMs);
      for (const a of b.apps) {
        const prev = perApp.get(a.appId);
        perApp.set(a.appId, { name: a.appName, ms: (prev?.ms ?? 0) + a.ms * weight });
      }
    }
  }
  let top: { name: string; ms: number } | null = null;
  for (const a of perApp.values()) if (a.ms > 0 && (top === null || a.ms > top.ms)) top = a;
  return {
    id: 'hotApp',
    value: fmt.whole(count),
    detailKey: top ? 'wingman.home.card.hotApp.detail' : 'wingman.home.card.hotApp.detailNoApp',
    detailParams: top ? { app: top.name } : {},
    target: { place: 'diagnostics', with: { sub: 'cooling', range: RANGE, app: top?.name } },
  };
}

interface PeakReading { kind: DiagnosticsTemperatureKind; c: number; t: number }

function peakReading(temps: DiagnosticsTemperaturesResponse | null): PeakReading | null {
  if (!temps || !temps.supported) return null;
  let best: PeakReading | null = null;
  for (const s of temps.series) {
    if (s.kind !== 'cpu' && s.kind !== 'gpu') continue;
    for (const p of s.points) {
      if (Number.isFinite(p.max) && p.max > 0 && Number.isFinite(p.t) && (best === null || p.max > best.c)) best = { kind: s.kind, c: p.max, t: p.t };
    }
  }
  return best;
}

/** The hottest CPU or GPU reading of the week and the weekday it happened. */
export function peakTempCard(temps: DiagnosticsTemperaturesResponse | null, fmt: HomeFormat): HomeCard | null {
  const best = peakReading(temps);
  if (!best) return null;
  return {
    id: 'peakTemp',
    value: fmt.temp(best.c),
    detailKey: 'wingman.home.card.peakTemp.detail',
    detailParams: { part: best.kind.toUpperCase(), day: fmt.weekday(best.t) },
    target: { place: 'diagnostics', with: { sub: 'cooling', range: RANGE } },
  };
}

function topPeakApp(apps: readonly AppWindowSeries[] | null): AppWindowSeries | null {
  let top: AppWindowSeries | null = null;
  for (const a of apps ?? []) if (Number.isFinite(a.max) && a.max >= MIN_APP_PEAK_PERCENT && (top === null || a.max > top.max)) top = a;
  return top;
}

/** The app that reached the highest share of the CPU this week. */
export function appPeakCard(apps: readonly AppWindowSeries[] | null, fmt: HomeFormat): HomeCard | null {
  const top = topPeakApp(apps);
  if (!top) return null;
  return {
    id: 'appPeak',
    value: fmt.percent(top.max / 100),
    detailKey: 'wingman.home.card.appPeak.detail',
    detailParams: { app: top.name },
    target: { place: 'monitoring', with: { sub: 'cpu', range: RANGE, app: top.name } },
  };
}

/**
 * The clock hour in which most of this week's screen time starts. The service files a focus session's whole duration
 * under the hour it began, so this reads as when sessions usually start, not where the time is spent.
 */
export function busiestHourCard(days: readonly DayBreakdown[], fmt: HomeFormat): HomeCard | null {
  const hours = new Array<number>(24).fill(0);
  for (const d of days) d.hourlyMs?.forEach((ms, h) => { if (h < 24 && Number.isFinite(ms) && ms > 0) hours[h] += ms; });
  if (!(hours.some(ms => ms > 0))) return null;
  const best = hours.indexOf(Math.max(...hours));
  return {
    id: 'busiestHour',
    value: fmt.hour(best),
    detailKey: 'wingman.home.card.busiestHour.detail',
    detailParams: {},
    target: { place: 'screentime', with: { sub: 'week', range: RANGE } },
  };
}

/** The longest single play session of the week. */
export function longestSessionCard(sessions: readonly FpsRangeSession[], fromMs: number, toMs: number, fmt: HomeFormat): HomeCard | null {
  const s = longestSession(sessions, fromMs, toMs);
  if (!s) return null;
  return {
    id: 'longestSession',
    value: fmt.duration(s.ms),
    detailKey: 'wingman.home.card.longestSession.detail',
    detailParams: { game: s.game },
    target: { place: 'frames', with: { range: RANGE, game: s.gameKey } },
  };
}

/** Total time played this week, the most played game and its average FPS. */
export function mostPlayedCard(sessions: readonly FpsRangeSession[], fromMs: number, toMs: number, fmt: HomeFormat): HomeCard | null {
  const g = gamingWeek(sessions, fromMs, toMs);
  if (!g) return null;
  return {
    id: 'mostPlayed',
    value: fmt.duration(g.ms),
    detailKey: g.topAvgFps !== null ? 'wingman.home.card.mostPlayed.detail' : 'wingman.home.card.mostPlayed.detailNoFps',
    detailParams: g.topAvgFps !== null ? { game: g.topGame, fps: fmt.whole(g.topAvgFps) } : { game: g.topGame },
    target: { place: 'frames', with: { range: RANGE, game: g.topGameKey } },
  };
}

/** The weekday with the most screen time. */
export function activeDayCard(range: readonly DayTotal[], fmt: HomeFormat): HomeCard | null {
  let best: DayTotal | null = null;
  for (const d of range) if (d.totalMs > 0 && (best === null || d.totalMs > best.totalMs)) best = d;
  if (!best) return null;
  return {
    id: 'activeDay',
    value: fmt.weekday(dayKeyMs(best.date)),
    detailKey: 'wingman.home.card.activeDay.detail',
    detailParams: { duration: fmt.duration(best.totalMs) },
    target: { place: 'screentime', with: { sub: 'week', range: RANGE } },
  };
}

/** A thermal guard trip this week that has ended: the guard stepped in and the PC recovered. */
export function guardCard(guard: GuardResponse | null, nowMs: number, fmt: HomeFormat): HomeCard | null {
  const c = guardCatch(guard, nowMs);
  if (!c) return null;
  return {
    id: 'guard',
    value: fmt.temp(c.peakC),
    detailKey: 'wingman.home.card.guard.detail',
    detailParams: { date: fmt.date(c.atUtcMs) },
    target: { place: 'cooling' },
  };
}

/** Crashes and hardware errors over 30 days; zero is a result worth showing. */
export function stabilityCard(system: DiagnosticsSystemResponse | null, fmt: HomeFormat): HomeCard | null {
  if (!system || !system.supported || !system.counts30d) return null;
  const c = system.counts30d;
  const n = c.whea + c.bugchecks + c.dirtyShutdowns + c.diskErrors + c.tdrs + c.appCrashes;
  if (!Number.isFinite(n)) return null;
  return {
    id: 'stability',
    value: fmt.whole(n),
    detailKey: n === 0 ? 'wingman.home.card.stability.detailClean' : 'wingman.home.card.stability.detail',
    detailParams: {},
    target: { place: 'diagnostics', with: { sub: 'system', range: '30d' } },
  };
}

/** The drive with the most power-on time. */
export function powerOnCard(smart: DiagnosticsSmartResponse | null, fmt: HomeFormat): HomeCard | null {
  if (!smart || !smart.supported) return null;
  let top: { name: string; hours: number } | null = null;
  for (const d of smart.drives) {
    if (d.powerOnHours !== null && Number.isFinite(d.powerOnHours) && d.powerOnHours >= 24 && (top === null || d.powerOnHours > top.hours)) top = { name: d.name, hours: d.powerOnHours };
  }
  if (!top) return null;
  return {
    id: 'powerOn',
    value: fmt.days(Math.floor(top.hours / 24)),
    detailKey: 'wingman.home.card.powerOn.detail',
    detailParams: { drive: top.name },
    target: { place: 'diagnostics', with: { sub: 'storage' } },
  };
}

/** The insight cards in order of interest, the first HOME_CARD_COUNT that have data. */
export function buildHomeCards(inputs: HomeInputs, fmt: HomeFormat): HomeCard[] {
  const { nowMs, fromMs } = inputs;
  const candidates: Array<HomeCard | null> = [
    hotAppCard(inputs.temps, inputs.tempApps, fmt),
    appPeakCard(inputs.apps, fmt),
    peakTempCard(inputs.temps, fmt),
    busiestHourCard(inputs.days, fmt),
    longestSessionCard(inputs.sessions, fromMs, nowMs, fmt),
    mostPlayedCard(inputs.sessions, fromMs, nowMs, fmt),
    activeDayCard(inputs.range, fmt),
    guardCard(inputs.guard, nowMs, fmt),
    stabilityCard(inputs.system, fmt),
    powerOnCard(inputs.smart, fmt),
  ];
  return candidates.filter((c): c is HomeCard => c !== null).slice(0, HOME_CARD_COUNT);
}

/**
 * The last seven local calendar days, newest first. The local year, month and day are stepped as plain calendar
 * numbers (in UTC arithmetic), so a daylight saving change, in any zone, cannot repeat or skip a day.
 */
export function weekDayKeys(toMs: number, count = 7): string[] {
  const end = new Date(toMs);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(end.getFullYear(), end.getMonth(), end.getDate() - i));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  });
}

/** What the examples name, taken from the same logic as the cards so the two agree. */
export function exampleContext(inputs: HomeInputs): HomeExampleContext {
  const peak = peakReading(inputs.temps);
  // Only a part that crossed its hot threshold (the service logged an episode for it) is called hot.
  const hot = peak !== null && (inputs.temps?.episodes ?? []).some(e => e.kind === peak.kind);
  return {
    topApp: topPeakApp(inputs.apps)?.name ?? null,
    hottestPart: hot ? peak.kind.toUpperCase() : null,
    topGame: gamingWeek(inputs.sessions, inputs.fromMs, inputs.nowMs)?.topGame ?? null,
  };
}
