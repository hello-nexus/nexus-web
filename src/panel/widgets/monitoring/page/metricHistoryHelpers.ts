// Pure helpers for the monitoring tabs' history chart (MetricHistorySection).
// Kept side-effect-free (no i18n context, no fetch) so they're covered
// directly by metricHistoryHelpers.test.ts instead of through component
// rendering. Mirrors the Cooling tab's temperatureHelpers.ts.
import { nearestPoint, type TimeSeriesPoint } from '../../../../components/common/TimeSeriesChart/timeSeriesChartUtils';
import type { TimeSeriesSeries } from '../../../../components/common/TimeSeriesChart/TimeSeriesChart';
import { MIN_BOX_WINDOW_MS } from '../../../../components/common/TimelineBrush/timelineBrushUtils';
import type { TimelineBrushEdgeLabel } from '../../../../components/common/TimelineBrush/TimelineBrush';
import type { MetricHistoryPoint, MetricHistorySeries } from '../../../../api/monitoringHistory';
import type { AppWindowSeries } from '../../../../api/monitoringHistoryApps';
import type { FanRole } from '../../../../api/cooling';
import type { FpsRangeSession } from '../../../../api/fps';
import { formatDate, hour12OptionFor, resolveHour12, type DateFormat, type TimeFormat } from '../../../../lib/units';

export type HistoryMetric = 'cpu' | 'memory' | 'storage' | 'network' | 'gpu';

export function seriesQueryFor(metric: HistoryMetric): string {
  switch (metric) {
    case 'cpu': return 'cpu,cpu-temp,fan';
    case 'memory': return 'memory,mem-temp';
    case 'storage': return 'disk-read,disk-write';
    case 'network': return 'net-in,net-out';
    case 'gpu': return 'gpu,gpu-temp,fan';
  }
}

/**
 * The `series` param for the window-scoped per-app apps endpoint (GET
 * /monitoring/history/apps). The GPU case requests the bare `gpu` kind
 * rather than a specific `gpu:<adapterLuid>` id (item 51) - the web has no
 * reliable adapter-scoped id to construct here, and the service aggregates
 * per-process GPU usage across every adapter under the bare kind.
 */
export function appsSeriesParamFor(metric: HistoryMetric): string {
  switch (metric) {
    case 'cpu': return 'cpu';
    case 'memory': return 'memory';
    case 'storage': return 'storage';
    case 'network': return 'net';
    case 'gpu': return 'gpu';
  }
}

export type RangeKey = '30m' | '3h' | '24h' | '3d' | '7d' | '30d' | '90d' | '6mo' | '1y' | 'custom';
export type PresetKey = Exclude<RangeKey, 'custom'>;

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export interface RangeOption {
  key: PresetKey;
  windowMs: number;
  labelKey: string;
}

export const RANGE_OPTIONS: readonly RangeOption[] = [
  { key: '30m', windowMs: 30 * MINUTE_MS, labelKey: 'monitoring.history.range.30m' },
  { key: '3h', windowMs: 3 * HOUR_MS, labelKey: 'monitoring.history.range.3h' },
  { key: '24h', windowMs: DAY_MS, labelKey: 'monitoring.history.range.24h' },
  { key: '3d', windowMs: 3 * DAY_MS, labelKey: 'monitoring.history.range.3d' },
  { key: '7d', windowMs: 7 * DAY_MS, labelKey: 'monitoring.history.range.7d' },
  { key: '30d', windowMs: 30 * DAY_MS, labelKey: 'monitoring.history.range.30d' },
  { key: '90d', windowMs: 90 * DAY_MS, labelKey: 'monitoring.history.range.90d' },
  // These two presets equal the service's longest retention choices.
  { key: '6mo', windowMs: 182 * DAY_MS, labelKey: 'monitoring.history.range.6mo' },
  { key: '1y', windowMs: 365 * DAY_MS, labelKey: 'monitoring.history.range.1y' },
];

/** The presets that fit inside the service's history retention. */
export function rangeOptionsWithin(retentionDays: number): readonly RangeOption[] {
  return RANGE_OPTIONS.filter(o => o.windowMs <= retentionDays * DAY_MS);
}

const DEFAULT_RANGE_KEY: PresetKey = '30m';

// A strip width within this tolerance of a preset's width is still reported
// as that preset (retention-clamp rounding), not 'custom'.
const RANGE_MATCH_TOLERANCE_MS = 1_000;

// The seek-bar strip is this many times wider than the chart-window (box) it
// contains by default, so the box highlights only the most recent sixth of
// the strip - floored by MIN_BOX_WINDOW_MS so a strip narrower than six
// times the floor can still legitimately fill the whole strip instead of
// deriving a sub-floor sixth.
const STRIP_TO_BOX_RATIO = 6;

// A wheel-zoom anchor within this fraction of the box's right end counts as
// "at the live edge" while following, the way TimelineBrush snaps its box
// edge to the strip's live end within SNAP_PX - the cursor is rarely on the
// plot's last pixel, and losing the live slide on every zoom-in would be a
// constant surprise.
const LIVE_EDGE_SNAP_FRACTION = 0.03;

export function windowMsForRangeKey(key: RangeKey): number | null {
  return RANGE_OPTIONS.find(o => o.key === key)?.windowMs ?? null;
}

/** The preset a window width matches, or 'custom' when it matches none. */
export function rangeKeyForWindow(windowMs: number): RangeKey {
  for (const opt of RANGE_OPTIONS) {
    if (Math.abs(opt.windowMs - windowMs) <= RANGE_MATCH_TOLERANCE_MS) return opt.key;
  }
  return 'custom';
}

/** The default chart-window (box) width for a strip of `stripWidthMs`: a
 *  sixth of the strip, floored at MIN_BOX_WINDOW_MS (and re-capped at the
 *  strip width itself, since the floor can exceed a narrow strip - the box
 *  then simply fills it). */
export function defaultBoxWidthMs(stripWidthMs: number): number {
  return Math.min(stripWidthMs, Math.max(MIN_BOX_WINDOW_MS, stripWidthMs / STRIP_TO_BOX_RATIO));
}

/** The box after one wheel-zoom notch over the hero chart: scaled by
 *  `factor` (>1 widens) about `anchorT`, which keeps its fractional position
 *  in the box so the point under the cursor stays under the cursor - the
 *  equivalent of stretching the seek-bar highlight from both ends at once.
 *  Floored at MIN_BOX_WINDOW_MS and capped at the strip, shifting rather
 *  than truncating when the scaled box would overrun either strip edge. */
export function zoomBoxAround(from: number, to: number, stripFrom: number, stripTo: number, anchorT: number, factor: number): [number, number] {
  const width = to - from;
  const nextWidth = Math.round(Math.min(stripTo - stripFrom, Math.max(MIN_BOX_WINDOW_MS, width * factor)));
  const anchor = Math.min(Math.max(anchorT, from), to);
  const fraction = width > 0 ? (anchor - from) / width : 0.5;
  const nextFrom = Math.round(anchor - fraction * nextWidth);
  return clampSpanShift(nextFrom, nextFrom + nextWidth, stripFrom, stripTo);
}

export interface ViewportState {
  /** The hero chart's plotted window - always within [stripFrom, stripTo]. */
  from: number;
  to: number;
  /** The seek-bar strip's own span - exactly the active preset's width while
   *  rangeKey names one; re-derived around the selection once a chart
   *  drag-select breaks the preset (rangeKey becomes 'custom'). */
  stripFrom: number;
  stripTo: number;
  rangeKey: RangeKey;
  /** The last non-custom preset - lets the range control offer a one-click
   *  way back to it once a chart drag-select goes custom. */
  lastPresetKey: PresetKey;
  /** True while the viewport tracks the live edge (to === now, slides on tick). */
  following: boolean;
}

export type ViewportAction =
  | { type: 'init'; now: number }
  | { type: 'setRange'; key: PresetKey; now: number; fillBox?: boolean }
  | { type: 'brushChange'; from: number; to: number; now: number }
  | { type: 'chartDragSelect'; from: number; to: number; now: number; retentionMs: number }
  | { type: 'wheelZoom'; anchorT: number; factor: number; now: number }
  | { type: 'tick'; now: number }
  | { type: 'retentionClamp'; retentionMs: number; now: number }
  | { type: 'backToLive'; now: number }
  | { type: 'detach' };

/** `fillBox` makes the chart window the whole strip instead of its default sixth. */
export function initViewport(now: number, fillBox = false): ViewportState {
  const stripWidth = windowMsForRangeKey(DEFAULT_RANGE_KEY) ?? 30 * MINUTE_MS;
  const boxWidth = fillBox ? stripWidth : defaultBoxWidthMs(stripWidth);
  return {
    from: now - boxWidth, to: now,
    stripFrom: now - stripWidth, stripTo: now,
    rangeKey: DEFAULT_RANGE_KEY, lastPresetKey: DEFAULT_RANGE_KEY, following: true,
  };
}

/** Centers [start, end] (preserving its span where possible) inside
 *  [floor, ceiling], shifting rather than truncating. */
function clampSpanShift(start: number, end: number, floor: number, ceiling: number): [number, number] {
  let s = start;
  let e = end;
  if (e > ceiling) { s -= e - ceiling; e = ceiling; }
  if (s < floor) { e += floor - s; s = floor; }
  return [Math.max(floor, s), Math.min(ceiling, e)];
}

/**
 * Owns the history chart's visible state: a chart WINDOW ("box", from/to -
 * what TimeSeriesChart plots) nested inside a seek-bar STRIP (stripFrom/
 * stripTo - what TimelineBrush's track spans). A named preset sets the
 * strip's span exactly and right-edge-anchors it; the box defaults to a
 * sixth of that (defaultBoxWidthMs), also right-anchored. Dragging/resizing
 * the box within the strip (brushChange) only ever touches the box - the
 * strip, and therefore rangeKey, is untouched, since the preset still
 * truthfully describes the strip. Only a chart drag-select breaks the
 * preset: it sets the box to the exact selection and re-derives a strip
 * around it, going 'custom'. A live tick slides both box and strip by the
 * same delta while following, keeping both widths.
 */
export function viewportReducer(state: ViewportState, action: ViewportAction): ViewportState {
  switch (action.type) {
    case 'init':
      return initViewport(action.now);
    case 'setRange': {
      const stripWidth = windowMsForRangeKey(action.key) ?? (state.stripTo - state.stripFrom);
      const boxWidth = action.fillBox ? stripWidth : defaultBoxWidthMs(stripWidth);
      return {
        from: action.now - boxWidth, to: action.now,
        stripFrom: action.now - stripWidth, stripTo: action.now,
        rangeKey: action.key, lastPresetKey: action.key, following: true,
      };
    }
    case 'brushChange': {
      // A detached strip only slides on a live 'tick' (following===true), so
      // it's frozen at whatever stripTo was when the user detached - as real
      // time keeps advancing, `action.now` grows past that frozen edge and
      // `to >= action.now` can never trigger again, even after the user
      // drags/resizes/keys the box back to what TimelineBrush's own
      // SNAP_PX visually presents as "the live edge" (stripTo). Treat that
      // as reattach intent instead: re-anchor the whole viewport to now.
      if (action.to >= state.stripTo) {
        const boxWidth = action.to - action.from;
        const stripWidth = state.stripTo - state.stripFrom;
        return {
          ...state,
          from: action.now - boxWidth, to: action.now,
          stripFrom: action.now - stripWidth, stripTo: action.now,
          following: true,
        };
      }
      const following = action.to >= action.now;
      const to = following ? action.now : action.to;
      return { ...state, from: action.from, to, following };
    }
    case 'chartDragSelect': {
      const rawFrom = Math.min(action.from, action.to);
      const rawTo = Math.max(action.from, action.to);
      // Floored the same as a TimelineBrush drag (MIN_BOX_WINDOW_MS), so a
      // few-pixel drag on even the narrowest default box (the 30m preset's
      // own 5-minute box) can't produce a near-empty, practically
      // un-scrubbable selection; grown forward from the selection's start
      // and then pulled back under the live edge if that overshoots.
      const boxWidth = Math.max(MIN_BOX_WINDOW_MS, rawTo - rawFrom);
      let boxFrom = rawFrom;
      let boxTo = boxFrom + boxWidth;
      if (boxTo > action.now) { boxTo = action.now; boxFrom = boxTo - boxWidth; }
      const stripWidth = Math.min(action.retentionMs, boxWidth * STRIP_TO_BOX_RATIO);
      const center = (boxFrom + boxTo) / 2;
      const [stripFrom, stripTo] = clampSpanShift(
        center - stripWidth / 2, center + stripWidth / 2,
        action.now - action.retentionMs, action.now,
      );
      return {
        from: boxFrom, to: boxTo,
        stripFrom, stripTo,
        rangeKey: 'custom', lastPresetKey: state.lastPresetKey,
        following: boxTo >= action.now,
      };
    }
    case 'wheelZoom': {
      let [from, to] = zoomBoxAround(state.from, state.to, state.stripFrom, state.stripTo, action.anchorT, action.factor);
      if (state.following && state.to - action.anchorT <= (state.to - state.from) * LIVE_EDGE_SNAP_FRACTION) {
        from = state.to - (to - from);
        to = state.to;
      }
      if (from === state.from && to === state.to) return state;
      // Landing on the strip's right edge is where a zoom-out ends up by
      // construction (the box is capped at the strip), not the reattach
      // intent brushChange reads into it - a detached strip stays put.
      return { ...state, from, to, following: to >= action.now };
    }
    case 'tick': {
      if (!state.following) return state;
      const boxWidth = state.to - state.from;
      const stripWidth = state.stripTo - state.stripFrom;
      return {
        ...state,
        from: action.now - boxWidth, to: action.now,
        stripFrom: action.now - stripWidth, stripTo: action.now,
      };
    }
    case 'retentionClamp': {
      const floor = action.now - action.retentionMs;
      if (state.stripFrom >= floor) return state;
      // A detached box can sit entirely below floor (its `to` as well as its
      // `from`) - clamping `from` alone while leaving `to` untouched would
      // then invert the domain. clampSpanShift moves the whole box up to
      // the floor, preserving its width. `ceiling` guards the (pathological)
      // case where the strip's own `stripTo` already sits at or below floor:
      // floored at MIN_BOX_WINDOW_MS above `floor` (not just `floor` itself)
      // so clampSpanShift's own final Math.min/max never collapses the box
      // to a zero-width point - and `stripTo` is carried forward to match, or
      // the strip itself would end up inverted (stripFrom > stripTo) even
      // though the box came out fine.
      const ceiling = Math.max(state.stripTo, floor + MIN_BOX_WINDOW_MS);
      const [boxFrom, boxTo] = clampSpanShift(state.from, state.to, floor, ceiling);
      return {
        ...state,
        stripFrom: floor,
        stripTo: ceiling,
        from: boxFrom,
        to: boxTo,
        rangeKey: rangeKeyForWindow(ceiling - floor),
      };
    }
    case 'backToLive': {
      const boxWidth = state.to - state.from;
      const stripWidth = state.stripTo - state.stripFrom;
      return {
        ...state,
        from: action.now - boxWidth, to: action.now,
        stripFrom: action.now - stripWidth, stripTo: action.now,
        following: true,
      };
    }
    // Stops the live edge from advancing without otherwise touching the
    // viewport - a plain chart click's own detach (unlike chartDragSelect,
    // which also redefines the box/strip to the clicked selection). A no-op
    // when already detached.
    case 'detach':
      return state.following ? { ...state, following: false } : state;
    default:
      return state;
  }
}

// A span past this many days is long enough that month and day alone are ambiguous.
const YEAR_LABEL_SPAN_DAYS = 180;
const YEAR_DATE_OPTS: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'short', day: 'numeric' };

/** True when date labels over [fromMs, toMs] need a year: a long span or a year boundary inside it. */
export function spanNeedsYear(fromMs: number, toMs: number): boolean {
  return toMs - fromMs > YEAR_LABEL_SPAN_DAYS * DAY_MS || new Date(fromMs).getFullYear() !== new Date(toMs).getFullYear();
}

/** X-axis tick label granularity appropriate to the visible window width.
 *  `withYear` adds the year to date ticks (see spanNeedsYear). */
export function xTickFormatForWindow(windowMs: number, timeFormat: TimeFormat, dateFormat: DateFormat, withYear = false): (t: number) => string {
  const hour12 = resolveHour12(timeFormat);
  if (windowMs <= DAY_MS) return (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', hour12 });
  if (windowMs < 7 * DAY_MS) return (t: number) => new Date(t).toLocaleDateString(undefined, { weekday: 'short', hour: 'numeric', hour12 });
  if (withYear) return (t: number) => formatDate(new Date(t), dateFormat, { variant: 'year', system: YEAR_DATE_OPTS });
  return (t: number) => formatDate(new Date(t), dateFormat, { variant: 'short', system: { month: 'short', day: 'numeric' } });
}

/** Clock time for the paused (detached) selection chip. The selected frame is a
 *  specific instant, so it always carries seconds - finer than the x-axis ticks.
 *  A window wider than a day prepends the date so the viewed moment stays
 *  unambiguous across days. */
export function formatSelectedFrameTime(t: number, windowMs: number, timeFormat: TimeFormat, dateFormat: DateFormat): string {
  const d = new Date(t);
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: hour12OptionFor(timeFormat) });
  if (windowMs > DAY_MS) {
    return `${formatDate(d, dateFormat, { variant: 'short', system: { month: 'short', day: 'numeric' } })} ${time}`;
  }
  return time;
}

/** Maps the API's history series onto TimeSeriesChart's generic shape. */
export function toHistoryChartSeries(series: readonly MetricHistorySeries[], colorFor: (id: string) => string): TimeSeriesSeries[] {
  return series.map(s => ({
    id: s.id,
    name: s.name,
    color: colorFor(s.id),
    points: s.points.map(p => ({ t: p.t, avg: p.avg, max: p.max })),
  }));
}

/**
 * Total system RAM in MB. No sensor reports this directly, so it's backed
 * out from the Used-GB sensor and the memory tab's own Load percent (both
 * already read by the caller for other purposes) - `usedMb / (percent/100)`.
 * Null when either input is missing or the percent is non-positive, since
 * the division would be meaningless.
 */
export function deriveMemoryTotalMb(usedGb: number | undefined, usedPercent: number): number | null {
  if (usedGb === undefined || usedPercent <= 0) return null;
  return (usedGb * 1024 * 100) / usedPercent;
}

/**
 * The selected process's own usage series for the active metric tab, shaped
 * for TimeSeriesChart so it can be appended directly to the main chart's own
 * series list AS AN OVERLAY - the base metric line(s) stay on the chart
 * underneath it (see MetricHistorySection's chartSeries), so this carries
 * noFill: true (leaving only the base series' own gradient fill visible
 * instead of stacking a second translucent layer over it) and noDots: true
 * (this overlay samples far sparser than the base series, so most of its
 * points would otherwise render as isolated circle markers rather than a
 * line - see TimeSeriesChart's segment rendering). Every metric except
 * memory already shares its main line's unit (percent for cpu/gpu, a byte
 * rate for network/storage) and passes through unscaled; memory's per-app
 * values arrive in MB (see AppWindowSeries) while the memory tab's own line
 * is percent-of-RAM, so they're rescaled by memoryTotalMb here to ride the
 * same 0-100 axis. Returns null when memory can't be scaled (memoryTotalMb
 * unavailable) - an unscaled MB value on a percent axis would render as
 * visual nonsense.
 */
export function buildSelectedAppSeries(
  app: AppWindowSeries,
  metric: HistoryMetric,
  memoryTotalMb: number | null,
  color: string,
): TimeSeriesSeries | null {
  if (metric === 'memory' && !memoryTotalMb) return null;
  const points: TimeSeriesPoint[] = app.points.map(p => {
    const avg = metric === 'memory' && memoryTotalMb ? (p.avg / memoryTotalMb) * 100 : p.avg;
    return { t: p.t, avg, max: avg };
  });
  return { id: `app:${app.name}`, name: app.name, color, points, noFill: true, noDots: true };
}

/** The largest plotted (avg) value across every series/point - matches what
 *  TimeSeriesChart's own line actually draws (its y-scale is avg-only, see
 *  timeSeriesChartUtils.valueDomain), so the adaptive axis below sizes
 *  itself around what's visibly on screen, not the tooltip-only max stat. */
export function maxAvgValue(series: readonly TimeSeriesSeries[]): number {
  let max = 0;
  for (const s of series) {
    for (const p of s.points) {
      if (p.avg > max) max = p.avg;
    }
  }
  return max;
}

type MaskableFpsSession = FpsRangeSession & { inProgress?: boolean };

/** A point in time is "in a game" only while it falls inside a Frames
 *  session's own [startedUtcMs, endedUtcMs] - desktop apps present frames
 *  too, so an unmasked fps series would draw between games as well. A session
 *  flagged in progress is open-ended: its reported end is only the snapshot
 *  time of the last fetch. */
export function findFpsSessionAt<T extends MaskableFpsSession>(sessions: readonly T[], t: number): T | null {
  return sessions.find(s => t >= s.startedUtcMs && (s.inProgress === true || t <= s.endedUtcMs)) ?? null;
}

/** Drops every fps point that falls outside every known session's range.
 *  Points before `completeFromMs` (the sessions list was cut at a limit there)
 *  are kept, since no session list can rule them out. */
export function maskFpsPointsToSessions(
  points: readonly MetricHistoryPoint[],
  sessions: readonly MaskableFpsSession[],
  completeFromMs: number | null = null,
): MetricHistoryPoint[] {
  if (sessions.length === 0) return [];
  return points.filter(p => (completeFromMs !== null && p.t < completeFromMs) || findFpsSessionAt(sessions, p.t) !== null);
}

/**
 * The FPS overlay line, on its own y-domain (TimeSeriesChart's fixedYDomain)
 * adaptive to the fps window's own peak - so the highest fps in view fills
 * the chart height, while staying independent of the tab's primary series
 * axis, so the same fps renders at the same height on every tab. Computed
 * from the fps points alone, so it is identical across tabs for the same
 * window.
 */
export function buildFpsOverlaySeries(
  maskedPoints: readonly MetricHistoryPoint[],
  color: string,
): TimeSeriesSeries | null {
  if (maskedPoints.length === 0) return null;
  let observedMax = 0;
  for (const p of maskedPoints) {
    if (p.max > observedMax) observedMax = p.max;
  }
  const domainMax = Math.max(1, Math.ceil(observedMax));
  const points: TimeSeriesPoint[] = maskedPoints.map(p => ({ t: p.t, avg: p.avg, max: p.max }));
  return { id: 'fps-overlay', name: 'FPS', color, points, noFill: true, noDots: true, fixedYDomain: [0, domainMax] };
}

// Round, human-legible ceilings for a 0-100 percent axis (cpu/gpu/memory) -
// deliberately coarser than niceTicks' generic 1/2/5 ladder so the axis
// reads as one of these five familiar marks instead of an arbitrary number.
const PERCENT_Y_MAX_STEPS = [10, 20, 25, 50, 100];

// Headroom above the window's own observed peak (item R5-2), so the plotted
// line never touches the very top of the chart.
const PERCENT_Y_HEADROOM = 1.15;

/**
 * Adaptive y-axis ceiling for a 0-100 percent metric (item R5-2): the
 * window's own observed peak (see maxAvgValue) with headroom, snapped UP to
 * the nearest PERCENT_Y_MAX_STEPS mark - never below the ladder's own
 * floor, so a flat idle line doesn't fill the whole chart height as
 * noise, and never above 100, since a percent metric can't exceed it. The
 * ceiling selection (not nearest, not rounded down) guarantees the axis
 * always clears the padded peak, so quantizing to a round mark never clips
 * the line it was sized around.
 */
export function adaptivePercentYMax(windowMaxPercent: number): number {
  const target = Math.max(0, windowMaxPercent) * PERCENT_Y_HEADROOM;
  for (const step of PERCENT_Y_MAX_STEPS) {
    if (target <= step) return step;
  }
  return 100;
}

/** The temperature point nearest hovered timestamp `t`, for the chart's tooltipExtra row. */
export function nearestTempAt(points: readonly TimeSeriesPoint[], t: number, maxDeltaMs: number): TimeSeriesPoint | null {
  return nearestPoint(points, t, maxDeltaMs);
}

/** Sums matching-timestamp points across series into one silhouette line -
 *  the TimelineBrush minimap shows one backdrop even for a two-series metric
 *  (net-in + net-out). */
export function sumSilhouette(seriesList: readonly MetricHistorySeries[]): TimeSeriesPoint[] {
  const byT = new Map<number, { avg: number; max: number }>();
  for (const s of seriesList) {
    for (const p of s.points) {
      const cur = byT.get(p.t) ?? { avg: 0, max: 0 };
      byT.set(p.t, { avg: cur.avg + p.avg, max: cur.max + p.max });
    }
  }
  return [...byT.entries()].sort((a, b) => a[0] - b[0]).map(([t, v]) => ({ t, avg: v.avg, max: v.max }));
}

/**
 * The Storage tab-chip's live value: disk-read + disk-write summed at the
 * newest timestamp either series has in `series`. Called directly on
 * `history.series` in MonitoringPage while the Storage tab itself is active
 * (its own useMetricHistory instance already fetches disk-read/disk-write
 * for the chart, so this is free) - every other tab reads useDiskIoRate's
 * own independently tracked value instead, since `history.series` there
 * holds a different metric.
 */
export function currentDiskRateBytesPerSec(series: readonly MetricHistorySeries[]): number {
  const read = series.find(s => s.id === 'disk-read');
  const write = series.find(s => s.id === 'disk-write');
  const readVal = read?.points[read.points.length - 1]?.avg ?? 0;
  const writeVal = write?.points[write.points.length - 1]?.avg ?? 0;
  return readVal + writeVal;
}

/**
 * Averages every fan series (kind === 'fan', RPM) into one line: at each
 * timestamp any fan reported a point for, the mean of their avg values
 * (only the fans present at that instant - a fan missing a tick is skipped,
 * not treated as 0) and the max of their max values. Fans share the
 * sampler tick so timestamps normally align exactly, but this aligns by
 * timestamp rather than by array index/fan count, so a momentary mismatch
 * (a fan's point arriving a tick late, a fan added/removed) still produces
 * a correct average instead of pairing the wrong points - and a fan missing
 * from a given tick is simply omitted from that timestamp rather than
 * synthesized, so a gap in one fan's own reporting never drags the average
 * toward zero. Empty input (no fan series, or none with points) returns [].
 */
export function averageRpmSeries(series: readonly MetricHistorySeries[]): TimeSeriesPoint[] {
  const byT = new Map<number, { sum: number; count: number; max: number }>();
  for (const s of series) {
    if (s.kind !== 'fan') continue;
    for (const p of s.points) {
      const cur = byT.get(p.t) ?? { sum: 0, count: 0, max: -Infinity };
      byT.set(p.t, { sum: cur.sum + p.avg, count: cur.count + 1, max: Math.max(cur.max, p.max) });
    }
  }
  return [...byT.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([t, v]) => ({ t, avg: v.sum / v.count, max: v.max }));
}

/** A fan channel's role config, keyed by its monitoring history series id
 *  (`"fan:" + seriesId`, see GET /cooling/fans) - built once on MonitoringPage
 *  and passed down so the CPU/GPU tabs can match a `kind:'fan'` history
 *  series back to the role the user marked it with in Cooling. */
export type FanRoleMap = ReadonlyMap<string, { role: FanRole; name: string }>;

/** The history series ids of every fan marked `role` in `fanRoles`. */
export function fanSeriesIdsForRole(fanRoles: FanRoleMap, role: FanRole): Set<string> {
  const ids = new Set<string>();
  for (const [id, info] of fanRoles) {
    if (info.role === role) ids.add(id);
  }
  return ids;
}

/** The channel names of every fan marked `role` in `fanRoles`, in the same
 *  order the service reported them. */
export function fanNamesForRole(fanRoles: FanRoleMap, role: FanRole): string[] {
  const names: string[] = [];
  for (const info of fanRoles.values()) {
    if (info.role === role) names.push(info.name);
  }
  return names;
}

/**
 * Sums the fan (RPM) series whose id is in `seriesIds` into one line - the
 * CPU/GPU tabs' role-aware ribbon once at least one fan is marked for that
 * role (see MetricHistorySection), in place of averageRpmSeries' all-fans
 * average. Aligns by timestamp like averageRpmSeries: a marked fan missing
 * from a given tick is omitted from that timestamp's sum rather than
 * treated as 0.
 */
export function sumRpmSeriesForRole(series: readonly MetricHistorySeries[], seriesIds: ReadonlySet<string>): TimeSeriesPoint[] {
  const byT = new Map<number, { sum: number; max: number }>();
  for (const s of series) {
    if (s.kind !== 'fan' || !seriesIds.has(s.id)) continue;
    for (const p of s.points) {
      const cur = byT.get(p.t) ?? { sum: 0, max: -Infinity };
      byT.set(p.t, { sum: cur.sum + p.avg, max: Math.max(cur.max, p.max) });
    }
  }
  return [...byT.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([t, v]) => ({ t, avg: v.sum, max: v.max }));
}

/**
 * Picks the history series for the GPU tab's currently selected adapter:
 * match by adapterLuid, fall back to a name match, then to the lone gpu
 * series when there's only one. Returns nulls when nothing resolves (the
 * caller hides the section rather than showing an unrelated GPU's data).
 */
export function pickGpuHistorySeries(
  series: readonly MetricHistorySeries[],
  adapterLuid: string,
  gpuName: string,
): { load: MetricHistorySeries | null; temp: MetricHistorySeries | null } {
  const loads = series.filter(s => s.kind === 'gpu');
  const temps = series.filter(s => s.kind === 'gpu-temp');
  const load = (adapterLuid ? loads.find(s => s.adapterLuid === adapterLuid) : undefined)
    ?? loads.find(s => s.name === gpuName)
    ?? (loads.length === 1 ? loads[0] : undefined)
    ?? null;
  if (!load) return { load: null, temp: null };
  const temp = (load.adapterLuid ? temps.find(s => s.adapterLuid === load.adapterLuid) : undefined)
    ?? temps.find(s => s.name === load.name)
    ?? (temps.length === 1 ? temps[0] : undefined)
    ?? null;
  return { load, temp };
}

const BRUSH_LABEL_TIME_OPTS: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit', second: '2-digit' };
const BRUSH_LABEL_DAY_OPTS: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };

/**
 * The seek-bar block's two docked edge labels (start/end). Time-only when
 * both edges fall on the same calendar day; a short localized day is set on
 * both when they don't (a strip spanning midnight would otherwise show two
 * same-looking times with no way to tell them apart) - TimelineBrush renders
 * it as a badge stacked above the time. A strip over half a year or across a
 * year boundary adds the year to that day.
 */
export function formatBrushEdgeLabels(startMs: number, endMs: number, timeFormat: TimeFormat, dateFormat: DateFormat, locale?: string): [TimelineBrushEdgeLabel, TimelineBrushEdgeLabel] {
  const start = new Date(startMs);
  const end = new Date(endMs);
  const sameDay = start.getFullYear() === end.getFullYear()
    && start.getMonth() === end.getMonth()
    && start.getDate() === end.getDate();
  const withYear = spanNeedsYear(startMs, endMs);
  const label = (d: Date): TimelineBrushEdgeLabel => ({
    time: d.toLocaleString(locale, { ...BRUSH_LABEL_TIME_OPTS, hour12: hour12OptionFor(timeFormat) }),
    ...(sameDay ? {} : { day: formatDate(d, dateFormat, withYear ? { variant: 'year', locale, system: YEAR_DATE_OPTS } : { variant: 'short', locale, system: BRUSH_LABEL_DAY_OPTS }) }),
  });
  return [label(start), label(end)];
}

export interface SelectedFrame {
  selectedFrameMs: number;
  /** True only while a click-pinned frame is both set and still within the
   *  current window - false whenever falling back to the window's own right
   *  edge, whether because nothing is pinned or a subsequent scrub moved
   *  the window past the pinned point. */
  isPinned: boolean;
}

/**
 * The point-in-time snapshot's effective selected frame (item R7): a clicked
 * timestamp when it falls within [domain[0], domain[1]], otherwise the
 * window's own right edge - real "now" while following, since the box's own
 * `to` tracks the live edge. This is what unifies live and scrubbed browsing
 * into one "selected frame" concept: live is the case where nothing is
 * pinned (or the pin fell out of range, e.g. after backToLive moves the
 * window far past it).
 */
export function resolveSelectedFrame(clickedFrameMs: number | null, domain: readonly [number, number]): SelectedFrame {
  const isPinned = clickedFrameMs !== null && clickedFrameMs >= domain[0] && clickedFrameMs <= domain[1];
  return { selectedFrameMs: isPinned ? (clickedFrameMs as number) : domain[1], isPinned };
}
