import type { PerfOverlayItem, PerfOverlaySensorSource, PerfOverlayShow } from '../../../api/perfOverlay';
import { sensorOf, sensorTypeTag } from './perfOverlayMetrics';

interface Sample {
  value: string;
  unit: string;
  /** A small muted tag hugging the value, as the overlay draws ahead of a hotspot or memory temperature. */
  prefix?: string;
  /** Share of the bar filled, for a bar. */
  fraction?: number;
  /** Past its warning level in the sample, so threshold colors show. */
  hot?: boolean;
}

/** One made-up reading per metric, enough to show how a row reads. */
const SAMPLES: Record<string, Sample> = {
  'fps': { value: '144', unit: '' },
  'fps.low1': { value: '118', unit: '1%' },
  'fps.avg': { value: '136', unit: 'AVG' },
  'frametime': { value: '6.9', unit: 'ms' },
  'gpu.load': { value: '97', unit: '%', fraction: 0.97 },
  'gpu.temp': { value: '84', unit: '°C', hot: true },
  'gpu.hotspot': { value: '96', unit: '°C', prefix: 'HOT' },
  'gpu.memtemp': { value: '78', unit: '°C', prefix: 'MEM' },
  'gpu.clock': { value: '2640', unit: 'MHz' },
  'gpu.power': { value: '312', unit: 'W' },
  'gpu.vram': { value: '9400', unit: 'MB', fraction: 0.59 },
  'gpu.fan': { value: '1850', unit: 'RPM' },
  'cpu.load': { value: '42', unit: '%', fraction: 0.42 },
  'cpu.temp': { value: '68', unit: '°C' },
  'cpu.clock': { value: '5120', unit: 'MHz' },
  'cpu.power': { value: '96', unit: 'W' },
  'cpu.cores': { value: '', unit: '', fraction: 0.5 },
  'ram.used': { value: '21800', unit: 'MB', fraction: 0.68 },
};

/** The clock in the user's own short time format, as the overlay draws it. */
export function sampleClock(locale?: string): string {
  return new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(new Date(2000, 0, 1, 14, 32));
}

const CORE_BARS = [0.82, 0.35, 0.61, 0.2, 0.9, 0.44, 0.15, 0.7, 0.5, 0.3, 0.66, 0.25] as const;

/** A frame-time trace: a flat run with a couple of spikes. */
export const PREVIEW_TRACE = [0.4, 0.42, 0.38, 0.41, 0.4, 0.85, 0.43, 0.39, 0.4, 0.41, 0.62, 0.4, 0.38, 0.4, 0.41, 0.4] as const;

/** A sensor's type and unit by id, so a sensor item can be drawn with the right unit and sub-label. */
export type SensorInfo = ReadonlyMap<string, Pick<PerfOverlaySensorSource, 'type' | 'unit'>>;

export interface PreviewCell {
  id: string;
  /** The item's line label. */
  label: string;
  mode: PerfOverlayShow;
  value: string;
  unit: string;
  prefix: string;
  fraction: number;
  hot: boolean;
  /** Per-item override; null uses the overlay's value color. */
  color: string | null;
  /** Per-core fractions for the cores metric. */
  cores: readonly number[];
  /** Whether this is the clock, which the overlay draws on a line of its own with no label. */
  isTime: boolean;
  /** The tag a bar or graph carries when the configuration uses sub-labels. */
  subLabel: string;
}

const isCores = (metric: string | undefined) => metric === 'cores' || metric === 'cpu.cores';
const isTime = (metric: string | undefined) => metric === 'system.time';

export function previewCell(item: PerfOverlayItem, sensors?: SensorInfo): PreviewCell {
  const key = item.metric;
  const sensorId = sensorOf(item);
  const sensor = sensorId !== null ? sensors?.get(sensorId) : undefined;
  const sample: Sample = key === 'system.time' ? { value: sampleClock(), unit: '' }
    : key !== undefined ? (SAMPLES[key === 'cores' ? 'cpu.cores' : key] ?? { value: '0', unit: '' })
      : { value: '42', unit: sensor?.unit ?? '', fraction: 0.42 };
  return {
    id: item.id,
    label: item.label,
    mode: item.show,
    value: sample.value,
    unit: sample.unit,
    prefix: sample.prefix ?? '',
    fraction: sample.fraction ?? 0.5,
    hot: sample.hot === true,
    color: item.color,
    cores: isCores(key) ? CORE_BARS : [],
    isTime: isTime(key),
    subLabel: key !== undefined ? subLabelFor(key) : sensorTypeTag(sensor?.type ?? ''),
  };
}

/** Most number cells one stacked line holds before it wraps. */
export const MAX_NUMBER_CELLS = 4;

/** The short muted label ahead of a bar or graph of a metric, as the overlay itself draws it. */
const SUB_LABELS: Record<string, string> = {
  'gpu.load': 'LOAD',
  'gpu.vram': 'VRAM',
  'cpu.load': 'LOAD',
  'cpu.cores': 'CORES',
  'cores': 'CORES',
  'ram.used': 'USED',
  'frametime': 'FRAME',
};

export const subLabelFor = (metric: string): string => SUB_LABELS[metric] ?? (metric.split('.').pop() ?? metric).toUpperCase();

/** A configuration with a bar draws a muted sub-label before every bar and graph; one without does not. */
export const usesSubLabels = (items: readonly PerfOverlayItem[]): boolean => items.some(i => i.show === 'bar');

export interface PreviewLine {
  kind: 'numbers' | 'bar' | 'graph' | 'time';
  /** The line label; empty on a continuation line and on the clock. */
  label: string;
  /** Set on a bar or graph line when the configuration uses sub-labels. */
  subLabel?: string;
  cells: PreviewCell[];
}

/**
 * The lines the stacked layout draws. A block is consecutive items with the same label: the label shows once, on its
 * first line. Number items fill a line up to the cap, then wrap. A bar or graph takes its own line with a sub-label.
 * The clock is one unlabeled line.
 */
export function buildStackedLines(items: readonly PerfOverlayItem[], sensors?: SensorInfo): PreviewLine[] {
  const subLabeled = usesSubLabels(items);
  const lines: PreviewLine[] = [];
  let blockLabel: string | null = null;
  for (const item of items) {
    const cell = previewCell(item, sensors);
    if (cell.isTime) {
      lines.push({ kind: 'time', label: '', cells: [cell] });
      blockLabel = null;
      continue;
    }
    const starts = item.label !== blockLabel;
    blockLabel = item.label;
    const label = starts ? item.label : '';
    if (item.show === 'number') {
      const last = lines[lines.length - 1];
      if (!starts && last?.kind === 'numbers' && last.cells.length < MAX_NUMBER_CELLS) last.cells.push(cell);
      else lines.push({ kind: 'numbers', label, cells: [cell] });
    } else {
      lines.push({ kind: item.show, label, ...(subLabeled ? { subLabel: cell.subLabel } : {}), cells: [cell] });
    }
  }
  return lines;
}

/** The strip: one line of cells; a tag shows where the label changes. */
export function buildStripCells(items: readonly PerfOverlayItem[], sensors?: SensorInfo): PreviewCell[] {
  return items.map(i => previewCell(i, sensors));
}

/** Points for an SVG polyline of the trace inside a width by height box, newest on the right. */
export function tracePoints(trace: readonly number[], width: number, height: number): string {
  const step = trace.length > 1 ? width / (trace.length - 1) : 0;
  return trace.map((v, i) => `${(i * step).toFixed(1)},${(height - v * height).toFixed(1)}`).join(' ');
}
