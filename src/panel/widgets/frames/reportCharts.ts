import { axisGutterPx, yAxisTicks, type TimeSeriesPoint } from '../../../components/common/TimeSeriesChart/timeSeriesChartUtils';
import type { GameReport } from '../../../api/fps';
import {
  convertTemperature, localizeNumbers, tempUnitSymbol,
  type NumberFormat, type TempUnit,
} from '../../../lib/units';
import { formatClockGhz, formatFrametimeMs } from './framesFormat';

// The chart specs and series shaping behind a game report's graphs. Shared by the in-app Session Captures
// and the standalone report viewer, so both draw the same charts from the same series.

export interface ChartSpec {
  titleKey: string;
  /** Set for a full-width chart (its pixel height); unset charts sit in the two-column grid. */
  height?: number;
  series: { id: string; nameKey: string; color: string }[];
  format: (v: number) => string;
  convert?: (v: number) => number;
  yDomain?: readonly [number | null, number | null];
}

export function pointsOf(report: GameReport, id: string, convert?: (v: number) => number): TimeSeriesPoint[] {
  const values = report.series[id] ?? [];
  const stepMs = report.stepSec * 1000;
  const points: TimeSeriesPoint[] = [];
  values.forEach((v, i) => {
    if (v === null) return;
    const value = convert ? convert(v) : v;
    points.push({ t: report.startedUtcMs + i * stepMs, avg: value, max: value });
  });
  return points;
}

export const REPORT_TICKS = 3;
// Matches TimeSeriesChart's own default y tick count, stated so the shared lane is measured on the ticks the charts draw.
export const REPORT_Y_TICKS = 5;
export const GRID_CHART_HEIGHT = 160;

export function chartSpecs(numberFormat: NumberFormat, tempUnit: TempUnit): ChartSpec[] {
  const unit = (suffix: string, digits = 0) => (v: number) =>
    localizeNumbers(`${v.toFixed(digits)} ${suffix}`, numberFormat);
  return [
    {
      titleKey: 'frames.reports.chart.fps',
      height: 200,
      series: [
        { id: 'fps', nameKey: 'frames.reports.series.fps', color: 'var(--accent)' },
        { id: 'fps.low1', nameKey: 'steam.stat.fps1pctLow', color: 'var(--warn)' },
      ],
      format: unit('FPS'),
      yDomain: [0, null],
    },
    {
      titleKey: 'settings.perfOverlay.item.frametime',
      series: [
        { id: 'frametime', nameKey: 'frames.reports.series.average', color: 'var(--accent)' },
        { id: 'frametime.max', nameKey: 'frames.reports.series.worstFrame', color: 'var(--warn)' },
      ],
      format: v => localizeNumbers(formatFrametimeMs(v), numberFormat),
      yDomain: [0, null],
    },
    {
      titleKey: 'frames.reports.chart.load',
      series: [
        { id: 'cpu.load', nameKey: 'frames.reports.series.cpu', color: 'var(--accent)' },
        { id: 'gpu.load', nameKey: 'frames.reports.series.gpu', color: 'var(--chart-line-alt)' },
      ],
      format: unit('%'),
      yDomain: [0, 100],
    },
    {
      titleKey: 'frames.reports.chart.temp',
      series: [
        { id: 'cpu.temp', nameKey: 'frames.reports.series.cpu', color: 'var(--accent)' },
        { id: 'gpu.temp', nameKey: 'frames.reports.series.gpu', color: 'var(--chart-line-alt)' },
      ],
      format: v => localizeNumbers(`${Math.round(v)}${tempUnitSymbol(tempUnit)}`, numberFormat),
      convert: v => convertTemperature(v, tempUnit),
    },
    {
      titleKey: 'frames.reports.chart.clock',
      series: [
        { id: 'cpu.clock', nameKey: 'frames.reports.series.cpu', color: 'var(--accent)' },
        { id: 'gpu.clock', nameKey: 'frames.reports.series.gpu', color: 'var(--chart-line-alt)' },
      ],
      format: v => localizeNumbers(formatClockGhz(v), numberFormat),
      yDomain: [0, null],
    },
    {
      titleKey: 'frames.reports.chart.power',
      series: [
        { id: 'cpu.power', nameKey: 'frames.reports.series.cpu', color: 'var(--accent)' },
        { id: 'gpu.power', nameKey: 'frames.reports.series.gpu', color: 'var(--chart-line-alt)' },
      ],
      format: unit('W'),
      yDomain: [0, null],
    },
    {
      titleKey: 'frames.reports.chart.memory',
      series: [
        { id: 'ram.used', nameKey: 'frames.reports.series.ram', color: 'var(--accent)' },
        { id: 'gpu.vram', nameKey: 'frames.reports.series.vram', color: 'var(--chart-line-alt)' },
      ],
      format: v => localizeNumbers(`${(v / 1024).toFixed(1)} GB`, numberFormat),
      yDomain: [0, null],
    },
  ];
}

export function formatTemp(celsius: number, unit: TempUnit, numberFormat: NumberFormat): string {
  return localizeNumbers(`${Math.round(convertTemperature(celsius, unit))}${tempUnitSymbol(unit)}`, numberFormat);
}

/** The series a spec draws for this report, named through `t`; a series with no readings is dropped. */
export function reportChartSeries(report: GameReport, spec: ChartSpec, t: (key: string) => string) {
  return spec.series
    .map(s => ({ id: s.id, name: t(s.nameKey), color: s.color, points: pointsOf(report, s.id, spec.convert) }))
    .filter(s => s.points.length > 0);
}

/** One left lane for every chart shown, sized to the widest tick label among them, so the plot edges line up. */
export function reportLeftLanePx(report: GameReport, shown: ChartSpec[]): number {
  return axisGutterPx(shown.flatMap(spec => {
    const series = spec.series.map(s => ({ id: s.id, name: s.id, color: s.color, points: pointsOf(report, s.id, spec.convert) })).filter(s => s.points.length > 0);
    return yAxisTicks(series, spec.yDomain, REPORT_Y_TICKS).map(spec.format);
  }), 0);
}
