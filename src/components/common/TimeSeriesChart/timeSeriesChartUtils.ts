// Pure geometry/data helpers for TimeSeriesChart, kept side-effect-free (no
// React, no i18n) so they're covered directly by timeSeriesChartUtils.test.ts
// instead of through component rendering.

import { formatDate, formatDateTime, hour12OptionFor, type DateFormat, type TimeFormat } from '../../../lib/units';

export interface TimeSeriesPoint {
  t: number;
  avg: number;
  max: number;
  /** Open, high, low and close of a candle series point (avg is the close, max the high). */
  ohlc?: { o: number; h: number; l: number; c: number };
}

export interface TimeSeriesSeries {
  id: string;
  name: string;
  color: string;
  points: TimeSeriesPoint[];
  /** Skips this series' own gradient-fill area when the chart-wide
   *  fillGradient prop is on (the stroked line still renders) - for a series
   *  overlaid on top of others (e.g. a highlighted selection), where a second
   *  translucent fill layer would wash out what's underneath it. */
  noFill?: boolean;
  /** Suppresses the isolated single-point-segment circle marker for this
   *  series; a multi-point segment's stroked line still renders. */
  noDots?: boolean;
  /** Renders this series against its own [min, max] instead of the chart's
   *  shared yDomain - for an overlay whose unit/scale is unrelated to the
   *  primary series (e.g. an FPS line on a percent-load chart), so its
   *  pixel height stays constant regardless of what else is plotted. */
  fixedYDomain?: readonly [number, number];
  /** 'bar' draws one column per point (the avg) from the chart's baseline instead of a line; several bar
   *  series sit side by side at each point. Omit for the line. */
  mode?: 'line' | 'bar' | 'candle';
}

// A gap wider than this multiple of the actual median point spacing renders
// as a line break (and the hover tooltip stops attaching a series' value).
// Derived from the data itself, not a nominal bucket size: server-side
// decimation widens real point spacing well past the source bucket at wide
// ranges, so a caller-supplied nominal size would flag every decimated point
// as a gap and render the whole chart blank. Exported so companion visuals
// sharing the same underlying data (e.g. TimelineBrush's seek-bar
// silhouette) apply the identical gap-vs-interpolation rule.
export const GAP_MULTIPLIER = 1.5;

function pooledMedianDelta(pointArrays: readonly (readonly { t: number }[])[]): number | null {
  const deltas: number[] = [];
  for (const points of pointArrays) {
    for (let i = 1; i < points.length; i++) {
      deltas.push(points[i].t - points[i - 1].t);
    }
  }
  if (deltas.length === 0) return null;
  deltas.sort((a, b) => a - b);
  const mid = Math.floor(deltas.length / 2);
  return deltas.length % 2 === 0 ? (deltas[mid - 1] + deltas[mid]) / 2 : deltas[mid];
}

/**
 * Median gap between consecutive points, pooled across every series, or
 * null when there are fewer than two points anywhere to measure a gap from.
 * Server-side decimation widens the actual point spacing well past the
 * source bucket size at wide ranges, so gap/hover thresholds must derive
 * from this instead of a caller-supplied nominal bucket size - otherwise
 * every decimated point looks like an isolated gap and the chart renders
 * blank.
 */
export function medianSpacingMs(series: readonly TimeSeriesSeries[]): number | null {
  return pooledMedianDelta(series.map(s => s.points));
}

/** Same median-gap algorithm as medianSpacingMs, generalized to a single
 *  ascending point list (any shape carrying `t`) - lets a companion visual
 *  fed a different point shape (TimelineBrush's { t, v } silhouette) share
 *  the exact gap-detection math instead of reimplementing it. */
export function medianSpacingOfPoints(points: readonly { t: number }[]): number | null {
  return pooledMedianDelta([points]);
}

// A gap at or below this floor always bridges - see gapThresholdMs.
export const GAP_BRIDGE_FLOOR_MS = 5000;

/**
 * The gap threshold (ms) above which two consecutive points render as a
 * broken run instead of a connected one. Derived from the points' own
 * median spacing (GAP_MULTIPLIER times it) so it self-calibrates to
 * whatever decimation cadence is actually in view, then floored at
 * GAP_BRIDGE_FLOOR_MS so a small real-time gap always bridges even when the
 * local median is tiny. Does not affect the hover tooltip's own
 * nearest-point attachment distance - that stays derived straight from the
 * data's median spacing, unchanged.
 */
export function gapThresholdMs(points: readonly { t: number }[]): number {
  const median = medianSpacingOfPoints(points);
  const relative = median === null ? Infinity : median * GAP_MULTIPLIER;
  return Math.max(relative, GAP_BRIDGE_FLOOR_MS);
}

/**
 * Splits a series' points into runs with no gap wider than maxGapMs, so a
 * missing bucket renders as a broken line instead of an interpolated one.
 * Points are assumed sorted ascending by t.
 */
export function splitIntoSegments(points: readonly TimeSeriesPoint[], maxGapMs: number): TimeSeriesPoint[][] {
  if (points.length === 0) return [];
  const segments: TimeSeriesPoint[][] = [[points[0]]];
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const cur = points[i];
    if (cur.t - prev.t > maxGapMs) segments.push([cur]);
    else segments[segments.length - 1].push(cur);
  }
  return segments;
}

/** A cluster of near-coincident events collapsed into one marker. `x` is the
 *  pixel position shared by every member (the earliest member's own
 *  xFor(t)), not each member's individual x, since that's the point of
 *  merging them; `t` is that same earliest member's own timestamp, for
 *  keying/sorting alongside x. */
export interface EventCluster<T extends { t: number }> {
  x: number;
  t: number;
  events: T[];
}

/**
 * Greedily merges events whose xFor(t) pixel positions collide into a single
 * cluster, so a dense run of markers renders as one "+N" marker instead of
 * an unreadable stack. Processes events in ascending t order so every
 * cluster covers a contiguous time range; a cluster's anchor is fixed at its
 * first (earliest) member's position rather than drifting as later nearby
 * events keep merging in. Generic over any event shape carrying `t`, so a
 * caller (e.g. TimeSeriesChart, with TimelineEvent) needs no adapter type.
 */
export function clusterChartEvents<T extends { t: number }>(
  events: readonly T[],
  xFor: (t: number) => number,
  thresholdPx: number,
): EventCluster<T>[] {
  const sorted = [...events].sort((a, b) => a.t - b.t);
  const clusters: EventCluster<T>[] = [];
  for (const event of sorted) {
    const x = xFor(event.t);
    const current = clusters[clusters.length - 1];
    if (current && x - current.x <= thresholdPx) {
      current.events.push(event);
    } else {
      clusters.push({ x, t: event.t, events: [event] });
    }
  }
  return clusters;
}

/** [min, max] timestamp across every series, or null when there are no points at all. */
export function timeDomain(series: readonly TimeSeriesSeries[]): [number, number] | null {
  let min = Infinity;
  let max = -Infinity;
  for (const s of series) {
    for (const p of s.points) {
      if (p.t < min) min = p.t;
      if (p.t > max) max = p.t;
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
  return [min, max];
}

/** [min, max] avg value across a raw point list, or null when there are no
 *  points - the single-list counterpart to valueDomain (below), for a ribbon
 *  that derives its own adaptive intensity range from its own points,
 *  independent of the plotted line series it renders under. */
export function avgValueRange(points: readonly TimeSeriesPoint[]): [number, number] | null {
  let min = Infinity;
  let max = -Infinity;
  for (const p of points) {
    if (p.avg < min) min = p.avg;
    if (p.avg > max) max = p.avg;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
  return [min, max];
}

/** [min, max] avg value across every series, padded to a non-zero span. Defaults to [0, 1] when empty. */
export function valueDomain(series: readonly TimeSeriesSeries[]): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const s of series) {
    for (const p of s.points) {
      const lo = p.ohlc ? p.ohlc.l : p.avg;
      const hi = p.ohlc ? p.ohlc.h : p.avg;
      if (lo < min) min = lo;
      if (hi > max) max = hi;
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  if (min === max) return [min - 1, max + 1];
  return [min, max];
}

/**
 * Resolves the chart's y-axis bounds: each side of `forced` (when given)
 * overrides that side of the data-derived valueDomain - null means "derive
 * this side from the data" (e.g. [0, null] pins the floor at zero but still
 * auto-scales the ceiling to the data, [0, 100] pins both for a percent
 * chart). Omitting `forced` entirely keeps today's pure data-driven domain.
 */
export function resolveValueDomain(series: readonly TimeSeriesSeries[], forced?: readonly [number | null, number | null]): [number, number] {
  const [dataMin, dataMax] = valueDomain(series);
  if (!forced) return [dataMin, dataMax];
  const min = forced[0] ?? dataMin;
  const max = forced[1] ?? dataMax;
  if (min === max) return [min - 1, max + 1];
  return [min, max];
}

/**
 * "Nice" round tick values spanning [min, max] with roughly targetCount
 * ticks, d3-style (1/2/5 * 10^n steps).
 */
export function niceTicks(min: number, max: number, targetCount = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max) || min >= max) return [min];
  const span = max - min;
  const rawStep = span / Math.max(1, targetCount);
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const residual = rawStep / magnitude;
  let step: number;
  if (residual >= 5) step = 10 * magnitude;
  else if (residual >= 2) step = 5 * magnitude;
  else if (residual >= 1) step = 2 * magnitude;
  else step = magnitude;

  const niceMin = Math.floor(min / step) * step;
  const niceMax = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = niceMin; v <= niceMax + step * 1e-9; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  return ticks;
}

/**
 * The point nearest targetT, or null when the nearest point is farther than
 * maxDeltaMs away (so a hover between two very different series' buckets
 * doesn't falsely attach a value to a series with no data near the cursor).
 */
export function nearestPoint(points: readonly TimeSeriesPoint[], targetT: number, maxDeltaMs: number): TimeSeriesPoint | null {
  let best: TimeSeriesPoint | null = null;
  let bestDelta = Infinity;
  for (const p of points) {
    const delta = Math.abs(p.t - targetT);
    if (delta < bestDelta) {
      bestDelta = delta;
      best = p;
    }
  }
  return best && bestDelta <= maxDeltaMs ? best : null;
}

/**
 * Linear [0, 1] intensity fraction for `value` within [min, max] - 0 at
 * min, 1 at max - the fraction a ribbon maps onto its own opacity range.
 * The range is the window's own observed min/max (see avgValueRange above),
 * adaptive like the main chart's own y-axis, so there is no fixed scale left
 * to perceptually compensate for. Clamped, so a value outside [min, max]
 * still maps into [0, 1] rather than going out of range. A degenerate range
 * (min === max - a single point, or every point sharing one value) carries
 * no relative signal to encode, so it maps to a constant mid fraction
 * instead of dividing by zero.
 */
export function ribbonOpacityFraction(value: number, min: number, max: number): number {
  const span = max - min;
  if (span <= 0) return 0.5;
  return Math.max(0, Math.min(1, (value - min) / span));
}

/**
 * The full precise timestamp for the hover tooltip header, independent of
 * the caller's xTickFormat axis-tick granularity (which drops the time
 * component entirely past a 7-day range). Day-aware the same way the
 * seek-bar's edge labels are (formatBrushEdgeLabels in
 * metricHistoryHelpers.ts): the date is dropped entirely when t falls on
 * the same calendar day as nowMs, and the year is dropped when it falls in
 * the same year. Seconds appear only when `stepSeconds` (the chart's
 * current effective point spacing) is sub-minute - at a coarse zoom level a
 * seconds digit is meaningless precision the data doesn't actually have.
 */
function tooltipStampFlags(at: Date, nowMs: number, stepSeconds?: number | null) {
  const now = new Date(nowMs);
  const sameYear = at.getFullYear() === now.getFullYear();
  return {
    sameDay: sameYear && at.getMonth() === now.getMonth() && at.getDate() === now.getDate(),
    sameYear,
    showSeconds: stepSeconds != null && stepSeconds < 60,
  };
}

export function formatTooltipTimestamp(t: number, nowMs: number, timeFormat: TimeFormat, dateFormat: DateFormat, locale?: string, stepSeconds?: number | null): string {
  const at = new Date(t);
  const { sameDay, sameYear, showSeconds } = tooltipStampFlags(at, nowMs, stepSeconds);
  const timeOpts: Intl.DateTimeFormatOptions = {
    hour: 'numeric',
    minute: '2-digit',
    second: showSeconds ? '2-digit' : undefined,
    hour12: hour12OptionFor(timeFormat),
  };
  if (sameDay) return at.toLocaleString(locale, timeOpts);
  return formatDateTime(at, dateFormat, {
    year: sameYear ? undefined : 'numeric',
    month: 'short',
    day: 'numeric',
    ...timeOpts,
  }, { variant: sameYear ? 'short' : 'year', locale });
}

export interface TooltipTimestampParts {
  time: string;
  /** The point's calendar day (month + day, plus the year once that differs
   *  too) when it is not today - null on the current day, so the header
   *  carries a date only where one disambiguates. */
  day: string | null;
}

/** formatTooltipTimestamp split into its time and (non-today) day, for a
 *  header that stacks the day under the time as a badge instead of running
 *  the two together in one line. */
export function formatTooltipTimestampParts(t: number, nowMs: number, timeFormat: TimeFormat, dateFormat: DateFormat, locale?: string, stepSeconds?: number | null): TooltipTimestampParts {
  const at = new Date(t);
  const { sameDay, sameYear, showSeconds } = tooltipStampFlags(at, nowMs, stepSeconds);
  const time = at.toLocaleString(locale, {
    hour: 'numeric',
    minute: '2-digit',
    second: showSeconds ? '2-digit' : undefined,
    hour12: hour12OptionFor(timeFormat),
  });
  const day = sameDay ? null : formatDate(at, dateFormat, {
    variant: sameYear ? 'short' : 'year',
    locale,
    system: { year: sameYear ? undefined : 'numeric', month: 'short', day: 'numeric' },
  });
  return { time, day };
}

// Wheel travel per doubling of the window; a mouse notch is under half of it,
// a trackpad's finer deltas scale proportionally.
const WHEEL_ZOOM_PX_PER_DOUBLING = 250;
// Pixel equivalents for the line and page delta modes.
const WHEEL_LINE_PX = 16;
const WHEEL_PAGE_PX = 100;

/** The window scale for one wheel event: >1 (wheel down) widens the window
 *  - zooms out - and <1 (wheel up) narrows it. */
export function wheelZoomFactor(deltaY: number, deltaMode: number): number {
  const px = deltaMode === 1 ? deltaY * WHEEL_LINE_PX : deltaMode === 2 ? deltaY * WHEEL_PAGE_PX : deltaY;
  return 2 ** (px / WHEEL_ZOOM_PX_PER_DOUBLING);
}

/** Drops each tick whose label reads the same as the one kept before it, so a coarse formatter on a short window never prints one label twice. */
export function dropRepeatedLabels(ticks: readonly number[], format: (t: number) => string): number[] {
  const out: number[] = [];
  let last: string | null = null;
  for (const t of ticks) {
    const label = format(t);
    if (label === last) continue;
    out.push(t);
    last = label;
  }
  return out;
}

// Advance per character of the axis label's mono font, and the gap between the
// label's edge and the plot plus the margin on its outer side.
const AXIS_LABEL_CHAR_PX = 6.8;
const AXIS_LABEL_SPACING_PX = 8;

/** The y-axis lane width that fits the widest tick label, never narrower than `minPx`. */
export function axisGutterPx(labels: readonly string[], minPx: number): number {
  const widest = labels.reduce((m, l) => Math.max(m, l.length), 0);
  return Math.max(minPx, Math.ceil(widest * AXIS_LABEL_CHAR_PX) + AXIS_LABEL_SPACING_PX);
}

/** The y-axis tick values a chart draws for these series: nice ticks, minus any that round past the value range (their labels would clip). */
export function yAxisTicks(series: readonly TimeSeriesSeries[], yDomain: readonly [number | null, number | null] | undefined, yTickCount: number): number[] {
  const [min, max] = resolveValueDomain(series, yDomain);
  return niceTicks(min, max, yTickCount).filter(tick => tick >= min && tick <= max);
}
