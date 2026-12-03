import type { PerfOverlayCatalogEntry, PerfOverlayItem, PerfOverlayLayout, PerfOverlayShow } from '../../../api/perfOverlay';

interface Sample {
  value: string;
  unit: string;
  /** 0-1, for a bar. */
  fraction?: number;
  /** Past its warning level in the sample, so threshold colors show. */
  hot?: boolean;
}

/** One made-up reading per metric, enough to show how a row reads. */
const SAMPLES: Record<string, Sample> = {
  'fps': { value: '144', unit: '' },
  'fps.low1': { value: '118', unit: '' },
  'fps.avg': { value: '136', unit: '' },
  'frametime': { value: '6.9', unit: 'ms' },
  'gpu.load': { value: '97', unit: '%', fraction: 0.97 },
  'gpu.temp': { value: '84', unit: '°C', hot: true },
  'gpu.hotspot': { value: '96', unit: '°C', hot: true },
  'gpu.memtemp': { value: '78', unit: '°C' },
  'gpu.clock': { value: '2640', unit: 'MHz' },
  'gpu.power': { value: '312', unit: 'W' },
  'gpu.vram': { value: '9.4', unit: 'GB', fraction: 0.59 },
  'gpu.fan': { value: '1850', unit: 'RPM' },
  'cpu.load': { value: '42', unit: '%', fraction: 0.42 },
  'cpu.temp': { value: '68', unit: '°C' },
  'cpu.clock': { value: '5120', unit: 'MHz' },
  'cpu.power': { value: '96', unit: 'W' },
  'cpu.cores': { value: '', unit: '', fraction: 0.5 },
  'ram.used': { value: '21.8', unit: 'GB', fraction: 0.68 },
  'system.time': { value: '14:32', unit: '' },
};

const CORE_BARS = [0.82, 0.35, 0.61, 0.2, 0.9, 0.44, 0.15, 0.7] as const;

/** A frame-time trace: a flat run with a couple of spikes. */
export const PREVIEW_TRACE = [0.4, 0.42, 0.38, 0.41, 0.4, 0.85, 0.43, 0.39, 0.4, 0.41, 0.62, 0.4, 0.38, 0.4, 0.41, 0.4] as const;

export interface PreviewCell {
  id: string;
  group: string;
  mode: PerfOverlayShow;
  value: string;
  unit: string;
  fraction: number;
  hot: boolean;
  /** Per-item override; null uses the overlay's value color. */
  color: string | null;
  /** Per-core fractions for `cpu.cores`. */
  cores: readonly number[];
}

export interface PreviewRow {
  /** The group the row's cells share; a graph row carries its own metric's group. */
  group: string;
  cells: PreviewCell[];
}

export function previewCell(item: PerfOverlayItem, group: string): PreviewCell {
  const s = SAMPLES[item.id] ?? { value: '0', unit: '' };
  return {
    id: item.id,
    group,
    mode: item.show,
    value: s.value,
    unit: s.unit,
    fraction: s.fraction ?? 0.5,
    hot: s.hot === true,
    color: item.color,
    cores: item.id === 'cpu.cores' ? CORE_BARS : [],
  };
}

/**
 * The rows the overlay draws for an item list. Stacked: neighbours of one group share a row and a graph
 * takes its own. Strip: one row, so the group tags still show where the group changes.
 * An item the catalog does not know is skipped, as the overlay does.
 */
export function buildPreviewRows(
  items: readonly PerfOverlayItem[], catalog: readonly PerfOverlayCatalogEntry[], layout: PerfOverlayLayout,
): PreviewRow[] {
  const groupOf = new Map(catalog.map(e => [e.id, e.group]));
  const known = items.filter(i => groupOf.has(i.id));
  if (layout === 'strip') {
    return known.length === 0 ? [] : [{ group: groupOf.get(known[0]!.id)!, cells: known.map(i => previewCell(i, groupOf.get(i.id)!)) }];
  }
  const rows: PreviewRow[] = [];
  for (const item of known) {
    const group = groupOf.get(item.id)!;
    const cell = previewCell(item, group);
    const last = rows[rows.length - 1];
    const lastIsGraph = last?.cells[0]?.mode === 'graph';
    if (item.show === 'graph' || !last || last.group !== group || lastIsGraph) {
      rows.push({ group, cells: [cell] });
    } else {
      last.cells.push(cell);
    }
  }
  return rows;
}

/** Points for an SVG polyline of the trace inside a width by height box, newest on the right. */
export function tracePoints(trace: readonly number[], width: number, height: number): string {
  const step = trace.length > 1 ? width / (trace.length - 1) : 0;
  return trace.map((v, i) => `${(i * step).toFixed(1)},${(height - v * height).toFixed(1)}`).join(' ');
}
