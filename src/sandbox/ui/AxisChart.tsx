// The axis mode of `ui-chart`: the native time-series chart (axes, hover tooltip, legend,
// thresholds, bands, bars) driven by declarative props. Formatters are enums plus a unit, since a
// function cannot cross the worker boundary.

import { useMemo } from 'react';
import { TimeSeriesChart } from '../../components/common/TimeSeriesChart/TimeSeriesChart';
import { useUnitPrefs } from '../../hooks/useUiSettings';
import { formatDate, formatDateTime, hour12OptionFor, type DateFormat, type TimeFormat } from '../../lib/units';
import { xTickFormatForWindow } from '../../panel/widgets/monitoring/page/metricHistoryHelpers';
import type { HostProps } from './components';
import {
  CHART_HEIGHT, barDomains, chartBands, chartThresholds, chartTicks, chartValueFormatter, clampNum, nullableRange, oneOf, toAxisSeries,
} from './hostHelpers';

export type ChartXFormat = 'time' | 'date' | 'datetime' | 'number';
const SECONDS_SPAN_MS = 10 * 60 * 1000;
const X_FORMATS = ['time', 'date', 'datetime', 'number'] as const;

/** The x tick label for a format token. `span` is the visible window in ms, which picks the time granularity. */
export function xTickFormatter(kind: ChartXFormat, span: number, timeFormat: TimeFormat, dateFormat: DateFormat): (t: number) => string {
  switch (kind) {
    case 'time': {
      // Minute labels repeat across a short window, so under this span the labels carry seconds.
      if (span <= SECONDS_SPAN_MS) return (t) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: hour12OptionFor(timeFormat) });
      return xTickFormatForWindow(span, timeFormat, dateFormat);
    }
    case 'date': return (t) => formatDate(new Date(t), dateFormat, { variant: 'short', system: { month: 'short', day: 'numeric' } });
    case 'datetime': return (t) => formatDateTime(
      new Date(t), dateFormat,
      { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: hour12OptionFor(timeFormat) },
    );
    default: return (t) => String(Math.round(t * 100) / 100);
  }
}

export function AxisChart(p: HostProps) {
  const { timeFormat, dateFormat } = useUnitPrefs();
  const defaultMode = p.mode === 'bar' ? 'bar' : 'line';
  const baseline = clampNum(p.baseline, -Infinity, Infinity, 0) ?? 0;
  const yDomainProp = useMemo(() => nullableRange(p.yDomain), [p.yDomain]);
  const thresholds = useMemo(() => chartThresholds(p.thresholds), [p.thresholds]);
  const bands = useMemo(() => chartBands(p.bands), [p.bands]);
  const { series, hasX } = useMemo(() => toAxisSeries(p.series, defaultMode, p.tone), [p.series, defaultMode, p.tone]);
  const bars = useMemo(() => barDomains(series, yDomainProp, baseline), [series, yDomainProp, baseline]);
  const valueFormat = useMemo(() => chartValueFormatter(p.unit, p.decimals), [p.unit, p.decimals]);

  const dataSpan = useMemo(() => {
    const ts = series.flatMap((s) => s.points.map((pt) => pt.t));
    return ts.length ? Math.max(...ts) - Math.min(...ts) : 0;
  }, [series]);
  const kind = oneOf(p.xFormat, X_FORMATS) ?? (hasX ? 'time' : 'number');
  const xTickFormat = useMemo(
    () => xTickFormatter(kind, bars ? bars.domain[1] - bars.domain[0] : dataSpan, timeFormat, dateFormat),
    [kind, bars, dataSpan, timeFormat, dateFormat],
  );

  const yDomain = useMemo(
    () => bars?.yDomain ?? yDomainProp ?? (p.min != null || p.max != null ? [clampNum(p.min, -Infinity, Infinity) ?? null, clampNum(p.max, -Infinity, Infinity) ?? null] as const : undefined),
    [bars, yDomainProp, p.min, p.max],
  );
  const events = p.__events;
  const selectedT = typeof p.selectedT === 'number' && Number.isFinite(p.selectedT) ? p.selectedT : undefined;
  return (
    <TimeSeriesChart
      series={series}
      height={clampNum(p.height, CHART_HEIGHT.min, CHART_HEIGHT.max, CHART_HEIGHT.fallback)}
      valueFormat={valueFormat}
      xTickFormat={xTickFormat}
      xTickCount={chartTicks(p.xTicks)}
      yTickCount={chartTicks(p.yTicks)}
      avgLabel=""
      maxLabel=""
      singleValueTooltip
      // A clock time keeps the native stamp; any other x reads in the chosen format, not as 1970.
      tooltipTimeFormat={kind === 'time' ? undefined : xTickFormat}
      integerXTicks={!hasX}
      showLegend={typeof p.legend === 'boolean' ? p.legend : series.length > 1}
      yDomain={yDomain}
      domain={bars?.domain}
      barBaseline={baseline}
      thresholds={thresholds}
      bands={bands}
      yAxisSide={p.yAxisSide === 'right' ? 'right' : 'left'}
      fillGradient={!!p.fillGradient}
      selectedT={selectedT}
      onPointClick={events?.pointclick ? (t) => events.pointclick?.(t) : undefined}
      onRangeSelect={events?.rangeselect ? (from, to) => events.rangeselect?.([from, to]) : undefined}
    />
  );
}
