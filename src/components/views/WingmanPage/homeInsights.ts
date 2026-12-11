import type { AppWindowSeries } from '../../../api/monitoringHistoryApps';
import type { DiagnosticsSmartResponse, DiagnosticsSystemResponse, DiagnosticsTemperaturesResponse, DiagnosticsTemperatureKind } from '../../../api/diagnostics';
import type { DayBreakdown, DayTotal } from '../../../hooks/useScreenTimeBrowse';
import type { FpsRangeSession } from '../../../api/fps';
import type { GuardResponse } from '../../../api/cooling';
import type { TemperatureAppUsage } from '../../../api/homeInsights';
import { convertTemperature, tempUnitSymbol, type DateFormat, type TempUnit } from '../../../lib/units';
import { formatDuration } from '../../../lib/formatDuration';
import { formatBillingDate } from '../SettingsView/Account/billingUtils';
import { gamingWeek, guardCatch, longestSession } from './homeSummary';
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
  bootId: string | null;
  system: DiagnosticsSystemResponse | null;
  smart: DiagnosticsSmartResponse | null;
}

export const EMPTY_HOME_INPUTS: HomeInputs = {
  nowMs: 0, fromMs: 0, apps: null, temps: null, tempApps: null, guard: null, sessions: [], days: [], range: [], bootId: null, system: null, smart: null,
};

export type HomeCardId =
  | 'hotApp' | 'peakTemp' | 'appPeak' | 'busiestHour' | 'longestSession' | 'mostPlayed'
  | 'activeDay' | 'uptime' | 'guard' | 'stability' | 'powerOn';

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
  uptime(ms: number): string;
  date(ms: number): string;
}

export function makeHomeFormat(language: string, tempUnit: TempUnit, dateFormat: DateFormat): HomeFormat {
  const whole = new Intl.NumberFormat(language, { maximumFractionDigits: 0 });
  const percent = new Intl.NumberFormat(language, { style: 'percent', maximumFractionDigits: 0 });
  const day = new Intl.NumberFormat(language, { style: 'unit', unit: 'day', unitDisplay: 'long', maximumFractionDigits: 0 });
  const dayShort = new Intl.NumberFormat(language, { style: 'unit', unit: 'day', unitDisplay: 'narrow', maximumFractionDigits: 0 });
  const hourShort = new Intl.NumberFormat(language, { style: 'unit', unit: 'hour', unitDisplay: 'narrow', maximumFractionDigits: 0 });
  const weekday = new Intl.DateTimeFormat(language, { weekday: 'long' });
  const hour = new Intl.DateTimeFormat(language, { hour: 'numeric' });
  return {
    whole: n => whole.format(n),
    percent: f => percent.format(f),
    temp: c => `${whole.format(convertTemperature(c, tempUnit))}${tempUnitSymbol(tempUnit)}`,
    duration: formatDuration,
    weekday: ms => weekday.format(new Date(ms)),
    hour: h => hour.format(new Date(2000, 0, 1, h)),
    days: n => day.format(n),
    uptime: ms => {
      const hours = Math.floor(ms / 3_600_000);
      return hours >= 24 ? `${dayShort.format(Math.floor(hours / 24))} ${hourShort.format(hours % 24)}` : hourShort.format(hours);
    },
    date: ms => formatBillingDate(new Date(ms).toISOString(), dateFormat, language),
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

/** Overheating episodes this week, and the app that was in the foreground for most of them. */
export function hotAppCard(temps: DiagnosticsTemperaturesResponse | null, tempApps: TemperatureAppUsage | null): HomeCard | null {
  if (!temps || !temps.supported) return null;
  const count = temps.episodeTotal ?? temps.episodes.length;
  if (!(count > 0)) return null;
  const perApp = new Map<string, { name: string; ms: number }>();
  if (tempApps?.supported) {
    const widthMs = tempApps.bucketMinutes * 60_000;
    for (const e of temps.episodes) {
      const start = Date.parse(e.startUtc);
      const end = Date.parse(e.endUtc);
      if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
      for (const b of tempApps.buckets) {
        if (b.startUtcMs + widthMs <= start || b.startUtcMs > end) continue;
        for (const a of b.apps) {
          const prev = perApp.get(a.appId);
          perApp.set(a.appId, { name: a.appName, ms: (prev?.ms ?? 0) + a.ms });
        }
      }
    }
  }
  let top: { name: string; ms: number } | null = null;
  for (const a of perApp.values()) if (a.ms > 0 && (top === null || a.ms > top.ms)) top = a;
  return {
    id: 'hotApp',
    value: String(count),
    detailKey: top ? 'wingman.home.card.hotApp.detail' : 'wingman.home.card.hotApp.detailNoApp',
    detailParams: top ? { app: top.name } : {},
    target: { place: 'diagnostics', with: { sub: 'cooling', range: RANGE, app: top?.name } },
  };
}

/** The hottest CPU or GPU reading of the week and the weekday it happened. */
export function peakTempCard(temps: DiagnosticsTemperaturesResponse | null, fmt: HomeFormat): HomeCard | null {
  if (!temps || !temps.supported) return null;
  let best: { kind: DiagnosticsTemperatureKind; c: number; t: number } | null = null;
  for (const s of temps.series) {
    if (s.kind !== 'cpu' && s.kind !== 'gpu') continue;
    for (const p of s.points) {
      if (Number.isFinite(p.max) && p.max > 0 && Number.isFinite(p.t) && (best === null || p.max > best.c)) best = { kind: s.kind, c: p.max, t: p.t };
    }
  }
  if (!best) return null;
  return {
    id: 'peakTemp',
    value: fmt.temp(best.c),
    detailKey: 'wingman.home.card.peakTemp.detail',
    detailParams: { part: best.kind.toUpperCase(), day: fmt.weekday(best.t) },
    target: { place: 'diagnostics', with: { sub: 'cooling', range: RANGE } },
  };
}

/** The app that reached the highest share of the CPU this week. */
export function appPeakCard(apps: readonly AppWindowSeries[] | null, fmt: HomeFormat): HomeCard | null {
  if (!apps) return null;
  let top: AppWindowSeries | null = null;
  for (const a of apps) if (Number.isFinite(a.max) && a.max >= MIN_APP_PEAK_PERCENT && (top === null || a.max > top.max)) top = a;
  if (!top) return null;
  return {
    id: 'appPeak',
    value: fmt.percent(top.max / 100),
    detailKey: 'wingman.home.card.appPeak.detail',
    detailParams: { app: top.name },
    target: { place: 'monitoring', with: { sub: 'cpu', range: RANGE, app: top.name } },
  };
}

/** The clock hour that holds the largest share of this week's screen time. */
export function busiestHourCard(days: readonly DayBreakdown[], fmt: HomeFormat): HomeCard | null {
  const hours = new Array<number>(24).fill(0);
  for (const d of days) d.hourlyMs?.forEach((ms, h) => { if (h < 24 && Number.isFinite(ms) && ms > 0) hours[h] += ms; });
  const total = hours.reduce((a, b) => a + b, 0);
  if (!(total > 0)) return null;
  const best = hours.indexOf(Math.max(...hours));
  return {
    id: 'busiestHour',
    value: fmt.hour(best),
    detailKey: 'wingman.home.card.busiestHour.detail',
    detailParams: { share: fmt.percent(hours[best] / total) },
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
    target: { place: 'frames', with: { range: RANGE, app: s.game } },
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
    target: { place: 'frames', with: { range: RANGE, app: g.topGame } },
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

/** How long the PC has run since its last restart; the boot id is the quantized boot time in seconds. */
export function uptimeCard(bootId: string | null, nowMs: number, fmt: HomeFormat): HomeCard | null {
  const bootMs = bootId ? Number(bootId) * 1000 : Number.NaN;
  if (!Number.isFinite(bootMs) || bootMs <= 0 || bootMs >= nowMs) return null;
  const up = nowMs - bootMs;
  if (up < 3_600_000) return null;
  return {
    id: 'uptime',
    value: fmt.uptime(up),
    detailKey: 'wingman.home.card.uptime.detail',
    detailParams: {},
    target: { place: 'diagnostics', with: { sub: 'system' } },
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
    hotAppCard(inputs.temps, inputs.tempApps),
    appPeakCard(inputs.apps, fmt),
    peakTempCard(inputs.temps, fmt),
    busiestHourCard(inputs.days, fmt),
    longestSessionCard(inputs.sessions, fromMs, nowMs, fmt),
    mostPlayedCard(inputs.sessions, fromMs, nowMs, fmt),
    activeDayCard(inputs.range, fmt),
    guardCard(inputs.guard, nowMs, fmt),
    uptimeCard(inputs.bootId, nowMs, fmt),
    stabilityCard(inputs.system, fmt),
    powerOnCard(inputs.smart, fmt),
  ];
  return candidates.filter((c): c is HomeCard => c !== null).slice(0, HOME_CARD_COUNT);
}
