// Pure helpers behind the host renderers: every prop an author sends is
// untrusted, so each of these narrows a raw value to a closed set or a capped
// list before a component sees it. Kept free of React so they test directly.

import { hexTone, toneVar } from './tokens';
import type { TimeSeriesSeries } from '../../components/common/TimeSeriesChart/timeSeriesChartUtils';

/** Caps on author-supplied lists, so a runaway worker cannot flood the host tree. */
export const MAX_ROWS = 100;
export const MAX_SWATCHES = 24;
export const MAX_BULLETS = 20;
export const MAX_ACTIONS = 3;
export const MAX_TEXT = 500;
export const MAX_LINES = 20;
/** Longest unit suffix a slider readout takes. */
export const MAX_UNIT_LENGTH = 8;
export const SPARKLINE_HEIGHT = { min: 8, max: 200, fallback: 24 } as const;
export const SPARKLINE_STROKE = { min: 0.5, max: 6, fallback: 1.5 } as const;
export const SPARKLINE_SAMPLES = { min: 2, max: 500 } as const;
export const AVATAR_SIZE = { min: 12, max: 128 } as const;
/** Caps for the axis-mode chart: a runaway worker cannot flood the SVG. */
export const MAX_CHART_SERIES = 8;
export const MAX_CHART_POINTS = 2000;
/** Candles kept per candle series; the rest are dropped. */
export const MAX_CANDLES = 500;
export const MAX_CHART_THRESHOLDS = 8;
export const MAX_CHART_BANDS = 16;
export const CHART_TICKS = { min: 2, max: 12 } as const;
export const MAX_DECIMALS = 4;
/** Brush and axis chart height limits in pixels (the chart falls back to the fallback). */
export const BRUSH_HEIGHT = { min: 24, max: 120 } as const;
export const CHART_HEIGHT = { min: 40, max: 600, fallback: 160 } as const;
/** Brush silhouette points kept; the rest are dropped. */
export const MAX_SILHOUETTE = 200;
/** How long a local value waits for the worker to change its own before reverting (the app refused it). */
export const OPTIMISTIC_ACK_MS = 2000;
/** Minimum gap between `input` events while a brush is dragged. */
export const BRUSH_INPUT_INTERVAL_MS = 100;
/** Markdown source kept; anything past it is dropped before parsing. */
export const MAX_MARKDOWN_LENGTH = 20000;
export const MAX_PROMPT_LENGTH = 200;
/** Enter and exit animation lengths for the `fast`, `normal` and `slow` tokens, and the longest start delay. */
export const ANIMATE_MS = { fast: 150, normal: 250, slow: 400 } as const;
export const ANIMATE_DELAY_MAX_MS = 2000;
/** Position easing lengths for the `glide` tokens, sized to a 10 Hz tick. */
export const GLIDE_MS = { fast: 80, normal: 140, slow: 240 } as const;

/** `v` as a finite number held inside [min, max], or the fallback when it is not a number. */
export function clampNum(v: unknown, min: number, max: number, fallback?: number): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.min(max, Math.max(min, v));
}

export type SliderFormat = 'percent' | 'int' | 'decimal1' | 'decimal2';
const SLIDER_FORMATS: readonly string[] = ['percent', 'int', 'decimal1', 'decimal2'];

/**
 * The slider's value readout from a declarative format plus a unit suffix; a
 * function cannot cross the worker boundary. Undefined keeps the native default.
 */
export function sliderFormatter(format: unknown, unit: unknown): ((v: number) => string) | undefined {
  const f = typeof format === 'string' && SLIDER_FORMATS.includes(format) ? (format as SliderFormat) : undefined;
  const suffix = typeof unit === 'string' ? unit.slice(0, MAX_UNIT_LENGTH) : '';
  if (!f && !suffix) return undefined;
  return (v: number) => {
    switch (f) {
      case 'percent': return `${Math.round(v)}%${suffix}`;
      case 'decimal1': return `${v.toFixed(1)}${suffix}`;
      case 'decimal2': return `${v.toFixed(2)}${suffix}`;
      default: return `${f === 'int' ? Math.round(v) : v}${suffix}`;
    }
  };
}

export type InputSanitize = 'digits' | 'integer' | 'decimal';

/** What a field accepts, as an enum in place of the native `sanitize` function. */
export function inputSanitizer(kind: unknown): ((value: string) => string) | undefined {
  switch (kind) {
    case 'digits': return (v) => v.replace(/\D/g, '');
    case 'integer': return (v) => {
      const neg = v.startsWith('-');
      return (neg ? '-' : '') + v.replace(/\D/g, '');
    };
    case 'decimal': return (v) => {
      const neg = v.startsWith('-');
      const body = v.replace(/[^\d.]/g, '');
      const dot = body.indexOf('.');
      const clean = dot < 0 ? body : body.slice(0, dot + 1) + body.slice(dot + 1).replace(/\./g, '');
      return (neg ? '-' : '') + clean;
    };
    default: return undefined;
  }
}

/** The multi-select value after pressing `key`: toggled, in option order. */
export function toggleKey(optionKeys: readonly string[], current: readonly string[], key: string): string[] {
  const next = new Set(current);
  if (next.has(key)) next.delete(key); else next.add(key);
  return optionKeys.filter((k) => next.has(k));
}

/** A string list capped in length and per-entry size; anything that is not a string is dropped. */
export function stringList(raw: unknown, max: number): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((s): s is string => typeof s === 'string').slice(0, max).map((s) => s.slice(0, MAX_TEXT));
}

/** A whole line count for a clamp, or undefined for none. */
export function clampLines(v: unknown): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
  const n = Math.trunc(v);
  return n >= 1 ? Math.min(n, MAX_LINES) : undefined;
}

export type NativeRowTone = 'default' | 'accent' | 'good' | 'warn' | 'bad' | 'dim';

/** The contract's tone tokens mapped onto the six tones an info row has. */
export function infoRowTone(tone: unknown): NativeRowTone {
  switch (typeof tone === 'string' ? tone.toLowerCase() : '') {
    case 'accent': case 'accent-deep': case 'accent-glow': return 'accent';
    case 'good': return 'good';
    case 'warn': return 'warn';
    case 'bad': return 'bad';
    case 'text-dim': case 'text-faded': return 'dim';
    default: return 'default';
  }
}

/** Valid `#rgb` or `#rrggbb` colors only (normalized to `#rrggbb`), capped; an invalid entry keeps its slot as a neutral grey so indices stay aligned. */
export function swatchColors(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_SWATCHES).map((c) => hexTone(c) ?? '#808080');
}

export type NoticeLevel = 'info' | 'warning' | 'critical';
export function noticeLevel(v: unknown, fallback: NoticeLevel = 'info'): NoticeLevel {
  return v === 'info' || v === 'warning' || v === 'critical' ? v : fallback;
}

/** `v` when it is one of `allowed`, else undefined. */
export function oneOf<T extends string>(v: unknown, allowed: readonly T[]): T | undefined {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : undefined;
}

export type SpeedToken = 'fast' | 'normal' | 'slow';
const SPEEDS: readonly SpeedToken[] = ['fast', 'normal', 'slow'];

/** The `glide` easing length in ms for a token, or undefined (no easing). */
export function glideMs(v: unknown): number | undefined {
  const k = oneOf(v, SPEEDS);
  return k ? GLIDE_MS[k] : undefined;
}

/** The animation length in ms for a duration token (normal when absent or unknown). */
export function animateMs(v: unknown): number {
  return ANIMATE_MS[oneOf(v, SPEEDS) ?? 'normal'];
}

// ---- chart axis mode ----

const CHART_UNITS: Record<string, string> = {
  '%': '%', C: '\u00B0C', F: '\u00B0F', W: ' W', RPM: ' RPM', 'B/s': ' B/s', FPS: ' FPS', none: '',
};

/** The suffix for a unit token, or a short literal suffix the author passed. */
export function chartUnitSuffix(unit: unknown): string {
  if (typeof unit !== 'string') return '';
  return Object.prototype.hasOwnProperty.call(CHART_UNITS, unit) ? CHART_UNITS[unit] : unit.slice(0, MAX_UNIT_LENGTH);
}

/** A value readout from declarative `unit` and `decimals` (trailing zeros dropped); a function cannot cross the worker. */
export function chartValueFormatter(unit: unknown, decimals: unknown): (v: number) => string {
  const suffix = chartUnitSuffix(unit);
  const d = clampNum(decimals, 0, MAX_DECIMALS, 2) ?? 2;
  return (v) => `${Number(v.toFixed(Math.trunc(d)))}${suffix}`;
}

export type ChartMode = 'line' | 'bar';
interface RawAxisSeries { values?: unknown; candles?: unknown; x?: unknown; name?: unknown; tone?: unknown; mode?: unknown; area?: unknown }

/** True when an app asked for the native axis chart; every other `ui-chart` keeps the plain look. */
export function wantsAxisChart(p: Record<string, unknown>): boolean {
  if (p.axes === true || p.mode === 'bar') return true;
  return Array.isArray(p.series) && (p.series as RawAxisSeries[]).some((s) => s?.mode === 'bar' || s?.mode === 'candle');
}

/**
 * `{ t?, o, h, l, c }` candles, capped and narrowed. Every candle carries `t` or none does: when any candle
 * lacks it the index is the x for all of them. A swapped high and low are put right, and both are widened
 * to hold open and close.
 */
export function candlePoints(raw: unknown): { points: TimeSeriesSeries['points']; hasX: boolean } {
  if (!Array.isArray(raw)) return { points: [], hasX: false };
  const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const rows = raw.slice(0, MAX_CANDLES).filter((c): c is { t?: unknown; o: number; h: number; l: number; c: number } => !!c && fin(c.o) && fin(c.h) && fin(c.l) && fin(c.c));
  const hasX = rows.length > 0 && rows.every((c) => fin(c.t));
  const points = rows.map((c, i) => {
    const hi = Math.max(c.h, c.l, c.o, c.c);
    const lo = Math.min(c.h, c.l, c.o, c.c);
    return { t: hasX ? (c.t as number) : i, avg: c.c, max: hi, ohlc: { o: c.o, h: hi, l: lo, c: c.c } };
  });
  points.sort((a, b) => a.t - b.t);
  return { points, hasX };
}

/**
 * Author series narrowed to the native chart's shape. `x` is epoch ms per value; without it the
 * index is the x. Non-finite values are dropped with their x, and counts are capped.
 */
export function toAxisSeries(raw: unknown, defaultMode: ChartMode, fallbackTone: unknown): { series: TimeSeriesSeries[]; hasX: boolean } {
  if (!Array.isArray(raw)) return { series: [], hasX: false };
  let hasX = false;
  const out: TimeSeriesSeries[] = [];
  (raw as RawAxisSeries[]).slice(0, MAX_CHART_SERIES).forEach((s, i) => {
    if (!s) return;
    if (s.mode === 'candle') {
      const candles = candlePoints(s.candles);
      hasX = hasX || candles.hasX;
      out.push({
        id: `s${i}`,
        name: typeof s.name === 'string' ? s.name.slice(0, MAX_TEXT) : String(i + 1),
        color: toneVar('good', 'var(--good)'),
        points: candles.points,
        mode: 'candle',
      });
      return;
    }
    if (!Array.isArray(s.values)) return;
    const xs = Array.isArray(s.x) ? (s.x as unknown[]) : undefined;
    if (xs) hasX = true;
    const points: TimeSeriesSeries['points'] = [];
    (s.values as unknown[]).slice(0, MAX_CHART_POINTS).forEach((v, j) => {
      const t = xs ? xs[j] : j;
      if (typeof v !== 'number' || !Number.isFinite(v) || typeof t !== 'number' || !Number.isFinite(t)) return;
      points.push({ t, avg: v, max: v });
    });
    points.sort((a, b) => a.t - b.t);
    out.push({
      id: `s${i}`,
      name: typeof s.name === 'string' ? s.name.slice(0, MAX_TEXT) : String(i + 1),
      color: toneVar(typeof s.tone === 'string' ? s.tone : (fallbackTone as string | undefined), 'var(--accent, currentColor)'),
      points,
      mode: oneOf(s.mode, ['line', 'bar'] as const) ?? defaultMode,
    });
  });
  return { series: out, hasX };
}

/**
 * Domains that keep bars whole: the x domain gains half a point spacing each side (a bar is centered
 * on its time), and the y floor falls to the baseline unless the author fixed it. Undefined when
 * there is no bar series, so a line chart keeps its data-driven domains.
 */
export function barDomains(
  series: readonly TimeSeriesSeries[],
  yDomain: readonly [number | null, number | null] | undefined,
  baseline: number,
): { domain: readonly [number, number]; yDomain: readonly [number | null, number | null] } | undefined {
  const hasBar = series.some((s) => s.mode === 'bar');
  if (!hasBar && !series.some((s) => s.mode === 'candle')) return undefined;
  const ts = [...new Set(series.flatMap((s) => s.points.map((p) => p.t)))].sort((a, b) => a - b);
  if (ts.length === 0) return undefined;
  let spacing = Infinity;
  for (let i = 1; i < ts.length; i++) spacing = Math.min(spacing, ts[i] - ts[i - 1]);
  const half = Number.isFinite(spacing) ? spacing / 2 : 0.5;
  const fixed = yDomain ?? [null, null];
  // Candles alone keep the data-driven y range (their wicks set it); bars pull it down to the baseline.
  if (!hasBar) return { domain: [ts[0] - half, ts[ts.length - 1] + half], yDomain: fixed };
  const vals = series.flatMap((s) => s.points.flatMap((p) => (p.ohlc ? [p.ohlc.l, p.ohlc.h] : [p.avg])));
  const lo = Math.min(baseline, ...vals);
  const hi = Math.max(baseline, ...vals);
  return { domain: [ts[0] - half, ts[ts.length - 1] + half], yDomain: [fixed[0] ?? lo, fixed[1] ?? (hi === lo ? hi + 1 : null)] };
}

/** A two-number `[lo, hi]` pair where either end may be null (a free side); anything else is undefined. */
export function nullableRange(raw: unknown): readonly [number | null, number | null] | undefined {
  if (!Array.isArray(raw) || raw.length !== 2) return undefined;
  const end = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return [end(raw[0]), end(raw[1])];
}

/** Tick counts held to a drawable range. */
export function chartTicks(v: unknown): number | undefined {
  const n = clampNum(v, CHART_TICKS.min, CHART_TICKS.max);
  return n === undefined ? undefined : Math.trunc(n);
}

/** `{ value, tone }` thresholds, capped and narrowed. */
export function chartThresholds(raw: unknown): { value: number; color: string }[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_CHART_THRESHOLDS)
    .filter((t): t is { value: number; tone?: string } => typeof t?.value === 'number' && Number.isFinite(t.value))
    .map((t) => ({ value: t.value, color: toneVar(t.tone, 'var(--bad)') }));
}

/** `{ from, to, tone }` bands, capped and narrowed. */
export function chartBands(raw: unknown): { startT: number; endT: number; color: string }[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_CHART_BANDS)
    .filter((b) => typeof b?.from === 'number' && Number.isFinite(b.from) && typeof b?.to === 'number' && Number.isFinite(b.to))
    .map((b: { from: number; to: number; tone?: string }) => ({
      startT: Math.min(b.from, b.to), endT: Math.max(b.from, b.to), color: toneVar(b.tone, 'var(--bad)'),
    }));
}

/** A `[from, to]` epoch pair in ascending order, or undefined when either end is not a finite number. */
export function epochPair(raw: unknown): readonly [number, number] | undefined {
  if (!Array.isArray(raw) || raw.length !== 2) return undefined;
  const [a, b] = raw;
  if (typeof a !== 'number' || typeof b !== 'number' || !Number.isFinite(a) || !Number.isFinite(b)) return undefined;
  return a <= b ? [a, b] : [b, a];
}

/** Brush silhouette points, capped. */
export function silhouettePoints(raw: unknown): { t: number; v: number }[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_SILHOUETTE)
    .filter((p) => typeof p?.t === 'number' && Number.isFinite(p.t) && typeof p?.v === 'number' && Number.isFinite(p.v))
    .map((p: { t: number; v: number }) => ({ t: p.t, v: p.v }));
}

// ---- calendar ----

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Local midnight of a `YYYY-MM-DD` day, or undefined for anything else (including a date that does not exist). */
export function parseIsoDay(raw: unknown): number | undefined {
  if (typeof raw !== 'string') return undefined;
  const m = ISO_DAY.exec(raw);
  if (!m) return undefined;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(y, mo - 1, d);
  return date.getFullYear() === y && date.getMonth() === mo - 1 && date.getDate() === d ? date.getTime() : undefined;
}

/** `YYYY-MM-DD` of a local-midnight epoch. */
export function toIsoDay(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number, w: number) => String(n).padStart(w, '0');
  return `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1, 2)}-${pad(d.getDate(), 2)}`;
}

/** A `{ year, month }` (month 1 to 12) as the local first of that month, or undefined when it is not one. */
export function monthStartOf(raw: unknown): number | undefined {
  const r = raw as { year?: unknown; month?: unknown } | null;
  if (!r || typeof r.year !== 'number' || typeof r.month !== 'number') return undefined;
  if (!Number.isInteger(r.year) || !Number.isInteger(r.month) || r.month < 1 || r.month > 12 || r.year < 1 || r.year > 9999) return undefined;
  return new Date(r.year, r.month - 1, 1).getTime();
}

/** The `{ year, month }` (month 1 to 12) a local-time instant falls in. */
export function monthOf(ms: number): { year: number; month: number } {
  const d = new Date(ms);
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}

// ---- prompt ----

export type PromptCharset = 'any' | 'digits' | 'identifier';

/** The localization key of the rule a value breaks, or undefined when it passes; an empty value always passes (`required` owns that). */
export function promptCharsetError(value: string, charset: unknown): 'sdk.prompt.digitsOnly' | 'sdk.prompt.identifierOnly' | undefined {
  if (value === '') return undefined;
  if (charset === 'digits') return /^\d+$/.test(value) ? undefined : 'sdk.prompt.digitsOnly';
  if (charset === 'identifier') return /^[A-Za-z0-9_-]+$/.test(value) ? undefined : 'sdk.prompt.identifierOnly';
  return undefined;
}
