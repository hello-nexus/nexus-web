import type { PerfOverlayCatalogEntry, PerfOverlayItem, PerfOverlayShow } from '../../../api/perfOverlay';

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

export interface PreviewCell {
  id: string;
  group: string;
  mode: PerfOverlayShow;
  value: string;
  unit: string;
  prefix: string;
  fraction: number;
  hot: boolean;
  /** Per-item override; null uses the overlay's value color. */
  color: string | null;
  /** Per-core fractions for `cpu.cores`. */
  cores: readonly number[];
}

export function previewCell(item: PerfOverlayItem, group: string): PreviewCell {
  const s = item.id === 'system.time' ? { value: sampleClock(), unit: '' } : (SAMPLES[item.id] ?? { value: '0', unit: '' });
  return {
    id: item.id,
    group,
    mode: item.show,
    value: s.value,
    unit: s.unit,
    prefix: 'prefix' in s && s.prefix ? s.prefix : '',
    fraction: s.fraction ?? 0.5,
    hot: s.hot === true,
    color: item.color,
    cores: item.id === 'cpu.cores' ? CORE_BARS : [],
  };
}

/** Most number cells one stacked line holds before it wraps. */
export const MAX_NUMBER_CELLS = 4;

/** The short muted label ahead of a bar or graph, as the overlay itself draws it (not localized, like the group tags). */
const SUB_LABELS: Record<string, string> = {
  'gpu.load': 'LOAD',
  'gpu.vram': 'VRAM',
  'cpu.load': 'LOAD',
  'cpu.cores': 'CORES',
  'ram.used': 'USED',
  'frametime': 'FRAME',
};

export const subLabelFor = (id: string): string => SUB_LABELS[id] ?? (id.split('.').pop() ?? id).toUpperCase();

/** A configuration with a bar draws a muted sub-label before every bar and graph; one without does not. */
export const usesSubLabels = (items: readonly PerfOverlayItem[]): boolean => items.some(i => i.on && i.show === 'bar');

export interface PreviewLine {
  kind: 'numbers' | 'bar' | 'graph' | 'time';
  group: string;
  /** The group label shows on a block's first line only; a time line never has one. */
  labeled: boolean;
  /** Set on a bar or graph line when the configuration uses sub-labels. */
  subLabel?: string;
  cells: PreviewCell[];
}

/**
 * The lines the stacked layout draws. A block is consecutive items of one group: its label shows once, on its
 * first line. Number items fill a line up to the cap, then wrap. A bar or graph takes its own line with a sub-label.
 * The clock (the `system` group) is one unlabeled line. An id the catalog does not know is skipped.
 */
export function buildStackedLines(allItems: readonly PerfOverlayItem[], catalog: readonly PerfOverlayCatalogEntry[]): PreviewLine[] {
  const items = allItems.filter(i => i.on);
  const groupOf = new Map(catalog.map(e => [e.id, e.group]));
  const subLabeled = usesSubLabels(items);
  const lines: PreviewLine[] = [];
  let blockGroup: string | null = null;
  for (const item of items) {
    const group = groupOf.get(item.id);
    if (group === undefined) continue;
    const cell = previewCell(item, group);
    if (group === TIME_GROUP) {
      lines.push({ kind: 'time', group, labeled: false, cells: [cell] });
      blockGroup = null;
      continue;
    }
    const labeled = group !== blockGroup;
    blockGroup = group;
    if (item.show === 'number') {
      const last = lines[lines.length - 1];
      if (!labeled && last?.kind === 'numbers' && last.group === group && last.cells.length < MAX_NUMBER_CELLS) {
        last.cells.push(cell);
      } else {
        lines.push({ kind: 'numbers', group, labeled, cells: [cell] });
      }
    } else {
      lines.push({ kind: item.show, group, labeled, ...(subLabeled ? { subLabel: subLabelFor(item.id) } : {}), cells: [cell] });
    }
  }
  return lines;
}

const TIME_GROUP = 'system';

/** The strip: one line of cells. A cell's `segment` names its tag; video memory carries its own, not a second GPU tag. */
export function buildStripCells(items: readonly PerfOverlayItem[], catalog: readonly PerfOverlayCatalogEntry[]): PreviewCell[] {
  const groupOf = new Map(catalog.map(e => [e.id, e.group]));
  return items.filter(i => i.on && groupOf.has(i.id)).map(i => previewCell(i, groupOf.get(i.id)!));
}

export const stripSegment = (cell: PreviewCell): string => (cell.id === 'gpu.vram' ? STRIP_VRAM_SEGMENT : cell.group);
export const STRIP_VRAM_SEGMENT = 'vram';

/** Points for an SVG polyline of the trace inside a width by height box, newest on the right. */
export function tracePoints(trace: readonly number[], width: number, height: number): string {
  const step = trace.length > 1 ? width / (trace.length - 1) : 0;
  return trace.map((v, i) => `${(i * step).toFixed(1)},${(height - v * height).toFixed(1)}`).join(' ');
}
