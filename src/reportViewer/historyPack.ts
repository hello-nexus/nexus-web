import type { MetricHistoryPoint, MetricHistorySeries } from '../api/monitoringHistory';
import type { AppWindowSeries } from '../api/monitoringHistoryApps';
import type { PackedApp, PackedMonitoring, PackedPoints, PackedSeries, ReportMonitoring } from './payload';

// Packs the embedded history for the report file only; the history API and the service are untouched, and
// the viewer unpacks it before the real Monitoring components see anything.
//   - one column per field, not an object per point;
//   - times as integer steps since the previous point, on the grid the series actually sits on (the
//     greatest common step of its own gaps), so a regular series is a run of ones;
//   - values quantized to the precision the UI can show.

// Significant digits kept; more than the UI can show.
const SIGNIFICANT_DIGITS = 4;

/** A value rounded below the precision any axis, tooltip or readout shows. */
export function quantize(value: number): number {
  return Number.isFinite(value) ? Number(value.toPrecision(SIGNIFICANT_DIGITS)) : 0;
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

function gridStep(times: readonly number[]): number {
  let step = 0;
  for (let i = 1; i < times.length; i++) step = gcd(step, Math.abs(times[i] - times[i - 1]));
  return step > 0 ? step : 1;
}

export function packPoints(points: readonly { t: number; avg: number; max?: number }[]): PackedPoints {
  // Whole milliseconds, so the grid step is exact.
  const times = points.map(p => Math.round(p.t));
  const step = gridStep(times);
  const packed: PackedPoints = {
    t0: times[0] ?? 0,
    step,
    dt: times.map((t, i) => (i === 0 ? 0 : Math.round((t - times[i - 1]) / step))),
    avg: points.map(p => quantize(p.avg)),
  };
  if (points.some(p => p.max !== undefined)) packed.max = points.map(p => quantize(p.max ?? p.avg));
  return packed;
}

export function unpackPoints(packed: PackedPoints): MetricHistoryPoint[] {
  const out: MetricHistoryPoint[] = [];
  let t = packed.t0;
  for (let i = 0; i < packed.avg.length; i++) {
    t += packed.dt[i] * packed.step;
    out.push({ t, avg: packed.avg[i], max: packed.max ? packed.max[i] : packed.avg[i] });
  }
  return out;
}

const packSeries = (s: MetricHistorySeries): PackedSeries => ({ id: s.id, kind: s.kind, name: s.name, adapterLuid: s.adapterLuid, p: packPoints(s.points) });
const unpackSeries = (s: PackedSeries): MetricHistorySeries => ({ id: s.id, kind: s.kind, name: s.name, adapterLuid: s.adapterLuid, points: unpackPoints(s.p) });

// Runs as [-count, value]; values are clamped to zero or more so none reads as a run header.
const MIN_RUN = 3;
export function packRuns(input: readonly number[]): number[] {
  const values = input.map(v => Math.max(0, v));
  const out: number[] = [];
  for (let i = 0; i < values.length;) {
    let j = i;
    while (j < values.length && values[j] === values[i]) j++;
    if (j - i >= MIN_RUN) out.push(-(j - i), values[i]);
    else for (let k = i; k < j; k++) out.push(values[k]);
    i = j;
  }
  return out;
}

export function unpackRuns(packed: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < packed.length; i++) {
    if (packed[i] < 0) {
      const value = packed[++i];
      for (let k = 0; k < -packed[i - 1]; k++) out.push(value);
    } else {
      out.push(packed[i]);
    }
  }
  return out;
}

const packAppPoints = (points: AppWindowSeries['points']): PackedPoints => {
  const p = packPoints(points);
  return { ...p, dt: packRuns(p.dt), avg: packRuns(p.avg), runs: true };
};
const unpackAppPoints = (p: PackedPoints) => unpackPoints(p.runs ? { ...p, dt: unpackRuns(p.dt), avg: unpackRuns(p.avg) } : p);

const packApp = (a: AppWindowSeries): PackedApp => ({ name: a.name, startedAtMs: a.startedAtMs, avg: a.avg, max: a.max, vramAvgMb: a.vramAvgMb, isApp: a.isApp, p: packAppPoints(a.points) });
const unpackApp = (a: PackedApp): AppWindowSeries => ({
  name: a.name, startedAtMs: a.startedAtMs, avg: a.avg, max: a.max, vramAvgMb: a.vramAvgMb, isApp: a.isApp,
  points: unpackAppPoints(a.p).map(p => ({ t: p.t, avg: p.avg })),
});

const mapRecord = <T, U>(rec: Partial<Record<string, T>>, fn: (v: T) => U): Partial<Record<string, U>> =>
  Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, fn(v as T)]));

export function packMonitoring(m: ReportMonitoring): PackedMonitoring {
  return {
    ...m,
    tabs: mapRecord(m.tabs, list => list!.map(packSeries)),
    fans: m.fans.map(packSeries),
    fps: packPoints(m.fps),
    apps: mapRecord(m.apps, list => list!.map(packApp)),
  } as PackedMonitoring;
}

export function unpackMonitoring(m: PackedMonitoring): ReportMonitoring {
  return {
    ...m,
    tabs: mapRecord(m.tabs, list => list!.map(unpackSeries)),
    fans: m.fans.map(unpackSeries),
    fps: unpackPoints(m.fps),
    apps: mapRecord(m.apps, list => list!.map(unpackApp)),
  } as ReportMonitoring;
}
