import type {
  PerfOverlayCorner, PerfOverlayHardwareSource, PerfOverlayItem, PerfOverlayLook, PerfOverlayMetricSource, PerfOverlayPatch,
  PerfOverlayPreset, PerfOverlaySensorSource, PerfOverlayShow, PerfOverlaySources, PerfOverlayState,
} from '../../../api/perfOverlay';
import { PERF_OVERLAY_LABEL_MAX } from '../../../api/perfOverlay';

export const PERF_OVERLAY_SCALE = { min: 50, max: 200, step: 5 } as const;
export const PERF_OVERLAY_OFFSET = { min: 0, max: 400, step: 5 } as const;
export const PERF_OVERLAY_OPACITY = { min: 0, max: 100, step: 5 } as const;

/** Swatches the color popover offers; the wheel covers the rest. */
export const PERF_OVERLAY_COLOR_PRESETS: readonly string[] = [
  '#FF9F0A', '#FFD60A', '#30D158', '#64D2FF', '#0A84FF', '#BF5AF2', '#FF375F', '#FFFFFF',
  '#C7C7CC', '#8E8E93',
];

/** The six anchors, in the picker's grid order. */
export const PERF_OVERLAY_CORNERS: ReadonlyArray<{ value: PerfOverlayCorner; labelKey: string }> = [
  { value: 'top-left', labelKey: 'settings.perfOverlay.position.topLeft' },
  { value: 'top-center', labelKey: 'settings.perfOverlay.position.topCenter' },
  { value: 'top-right', labelKey: 'settings.perfOverlay.position.topRight' },
  { value: 'bottom-left', labelKey: 'settings.perfOverlay.position.bottomLeft' },
  { value: 'bottom-center', labelKey: 'settings.perfOverlay.position.bottomCenter' },
  { value: 'bottom-right', labelKey: 'settings.perfOverlay.position.bottomRight' },
];

const ITEM_LABEL_KEYS: Record<string, string> = {
  'fps': 'settings.perfOverlay.item.fps',
  'fps.low1': 'settings.perfOverlay.item.fps.low1',
  'fps.avg': 'settings.perfOverlay.item.fps.avg',
  'frametime': 'settings.perfOverlay.item.frametime',
  'gpu.load': 'settings.perfOverlay.item.gpu.load',
  'gpu.temp': 'settings.perfOverlay.item.gpu.temp',
  'gpu.hotspot': 'settings.perfOverlay.item.gpu.hotspot',
  'gpu.memtemp': 'settings.perfOverlay.item.gpu.memtemp',
  'gpu.clock': 'settings.perfOverlay.item.gpu.clock',
  'gpu.power': 'settings.perfOverlay.item.gpu.power',
  'gpu.vram': 'settings.perfOverlay.item.gpu.vram',
  'gpu.fan': 'settings.perfOverlay.item.gpu.fan',
  'cpu.load': 'settings.perfOverlay.item.cpu.load',
  'cpu.temp': 'settings.perfOverlay.item.cpu.temp',
  'cpu.clock': 'settings.perfOverlay.item.cpu.clock',
  'cpu.power': 'settings.perfOverlay.item.cpu.power',
  'cpu.cores': 'settings.perfOverlay.item.cpu.cores',
  'cores': 'settings.perfOverlay.item.cpu.cores',
  'ram.used': 'settings.perfOverlay.item.ram.used',
  'system.time': 'settings.perfOverlay.item.system.time',
};

const PRESET_NAME_KEYS: Record<string, string> = {
  fps: 'settings.perfOverlay.preset.fps',
  frames: 'settings.perfOverlay.preset.frames',
  strip: 'settings.perfOverlay.preset.strip',
  standard: 'settings.perfOverlay.preset.standard',
  detailed: 'settings.perfOverlay.preset.detailed',
};

const MODE_LABEL_KEYS: Record<PerfOverlayShow, string> = {
  number: 'settings.perfOverlay.mode.number',
  graph: 'settings.perfOverlay.mode.graph',
  bar: 'settings.perfOverlay.mode.bar',
};

/** Null for an id this build has no string for; the caller falls back to the raw id. */
export const itemLabelKey = (id: string): string | null => ITEM_LABEL_KEYS[id] ?? null;
export const presetNameKey = (id: string): string | null => PRESET_NAME_KEYS[id] ?? null;
export const modeLabelKey = (mode: PerfOverlayShow): string => MODE_LABEL_KEYS[mode];

/** The fields a preset covers; the order matches the contract. */
export const PRESET_FIELDS = [
  'layout', 'items', 'valueColor', 'labelColor', 'outline', 'plateOpacity', 'thresholdColors', 'graphSize',
] as const satisfies ReadonlyArray<keyof PerfOverlayLook>;

export function presetFieldsOf(look: PerfOverlayLook): PerfOverlayLook {
  return {
    layout: look.layout, items: look.items, valueColor: look.valueColor, labelColor: look.labelColor,
    outline: look.outline, plateOpacity: look.plateOpacity,
    thresholdColors: look.thresholdColors, graphSize: look.graphSize,
  };
}

export function setItemMode(items: readonly PerfOverlayItem[], id: string, show: PerfOverlayShow): PerfOverlayItem[] {
  return items.map(i => (i.id === id ? { ...i, show } : i));
}

export function setItemColor(items: readonly PerfOverlayItem[], id: string, color: string | null): PerfOverlayItem[] {
  return items.map(i => (i.id === id ? { ...i, color } : i));
}

/** Items in the given id order; an id with no item is skipped, an item missing from `order` keeps its place at the end. */
/** One item with some fields replaced. */
export const updateItem = (items: readonly PerfOverlayItem[], id: string, patch: Partial<PerfOverlayItem>): PerfOverlayItem[] =>
  items.map(i => (i.id === id ? { ...i, ...patch } : i));

export const removeItem = (items: readonly PerfOverlayItem[], id: string): PerfOverlayItem[] => items.filter(i => i.id !== id);

export function reorderItems(items: readonly PerfOverlayItem[], order: readonly string[]): PerfOverlayItem[] {
  const byId = new Map(items.map(i => [i.id, i]));
  const out: PerfOverlayItem[] = [];
  for (const id of order) {
    const it = byId.get(id);
    if (it) { out.push(it); byId.delete(id); }
  }
  return [...out, ...byId.values()];
}

export function builtInFirst(presets: readonly PerfOverlayPreset[]): PerfOverlayPreset[] {
  return [...presets.filter(p => p.builtIn), ...presets.filter(p => !p.builtIn)];
}

/** The parts of the overlay a patch touches, for the optimistic Reset to defaults flags. */
const POSITION_FIELDS = ['displayId', 'corner', 'offsetX', 'offsetY', 'scalePercent'] as const;
const LOOK_FIELDS = PRESET_FIELDS.filter(f => f !== 'items');

/**
 * The state a patch will produce, before the service answers, so a control moves at once. The service's reply replaces it.
 * Selecting a preset applies its effective look; any other look edit goes into the selected preset, so its card follows.
 */
export function applyPatchLocally(state: PerfOverlayState, patch: PerfOverlayPatch): PerfOverlayState {
  let next: PerfOverlayState = { ...state, ...patch };
  if (patch.preset !== undefined) {
    const preset = state.presets.find(p => p.id === patch.preset);
    if (preset) next = { ...next, ...preset.config, items: preset.config.items.map(i => ({ ...i })), preset: preset.id };
    return next;
  }
  const resettable = { ...state.resettable };
  if ('items' in patch) resettable.data = true;
  if (LOOK_FIELDS.some(f => f in patch)) resettable.look = true;
  if (POSITION_FIELDS.some(f => f in patch)) resettable.position = true;
  next.resettable = resettable;
  if (PRESET_FIELDS.some(f => f in patch)) {
    next.presets = state.presets.map(p => (p.id !== state.preset ? p : { ...p, config: presetFieldsOf(next) }));
  }
  return next;
}

/** A client-made id for a new row; the service keeps it. */
export function newItemId(taken: readonly string[]): string {
  for (let n = taken.length + 1; ; n += 1) {
    const id = `i${n}`;
    if (!taken.includes(id)) return id;
  }
}

/** The label a metric starts with: its group, as the overlay's built-in presets label it. */
const METRIC_GROUP_LABELS: Record<string, string> = { fps: 'FPS', gpu: 'GPU', cpu: 'CPU', memory: 'RAM', system: 'TIME' };

export function clampLabel(text: string): string {
  return text.trim().slice(0, PERF_OVERLAY_LABEL_MAX);
}

export const defaultMetricLabel = (metric: Pick<PerfOverlayMetricSource, 'group'>): string =>
  METRIC_GROUP_LABELS[metric.group] ?? clampLabel(metric.group).toUpperCase();

/** A new sensor item starts with its hardware's short group, as the service names it. */
export const defaultSensorLabel = (hardware: Pick<PerfOverlayHardwareSource, 'group'>): string => clampLabel(hardware.group);

/** The small tag a bar or graph of a sensor carries ahead of its track. */
const SENSOR_TYPE_TAGS: Record<string, string> = {
  temperature: 'TEMP', load: 'LOAD', control: 'LOAD', level: 'LOAD', clock: 'CLK', power: 'PWR', fan: 'FAN',
  voltage: 'VOLT', data: 'DATA', smalldata: 'DATA', flow: 'FLOW',
};

export const sensorTypeTag = (type: string): string =>
  SENSOR_TYPE_TAGS[type.toLowerCase()] ?? clampLabel(type).toUpperCase();

/** The sensor types an auto metric can be pointed at, so its picker lists only fitting sensors. Null: any sensor. */
const METRIC_SENSOR_TYPES: Record<string, readonly string[]> = {
  'gpu.temp': ['temperature'], 'gpu.hotspot': ['temperature'], 'gpu.memtemp': ['temperature'], 'cpu.temp': ['temperature'],
  'gpu.load': ['load'], 'cpu.load': ['load'], 'gpu.clock': ['clock'], 'cpu.clock': ['clock'],
  'gpu.power': ['power'], 'cpu.power': ['power'], 'gpu.fan': ['fan'],
  'gpu.vram': ['data', 'smalldata'], 'ram.used': ['data', 'smalldata'],
};

export const matchingSensorTypes = (metric: string): readonly string[] | null => METRIC_SENSOR_TYPES[metric] ?? null;

/** Every metric the picker offers: frame stats first, then the hardware metrics. */
export const allMetricSources = (sources: PerfOverlaySources): PerfOverlayMetricSource[] => [...sources.frame, ...sources.metrics];

/** A sensor by id, with the hardware it belongs to. */
export function findSensor(sources: PerfOverlaySources, id: string): { sensor: PerfOverlaySensorSource; hardware: PerfOverlayHardwareSource } | null {
  for (const hardware of sources.hardware) {
    const sensor = hardware.sensors.find(s => s.id === id);
    if (sensor) return { sensor, hardware };
  }
  return null;
}

/** The modes an item may show, from its source; with no source data yet, only the one it has. */
export function allowedModes(item: PerfOverlayItem, sources: PerfOverlaySources | null): PerfOverlayShow[] {
  const found = !sources ? undefined
    : item.sensor !== undefined ? findSensor(sources, item.sensor)?.sensor.modes
      : allMetricSources(sources).find(m => m.metric === item.metric)?.modes;
  const modes = found && found.length > 0 ? found : [item.show];
  return MODE_ORDER.filter(m => modes.includes(m) || m === item.show);
}

/** The order modes are always offered in. */
export const MODE_ORDER: readonly PerfOverlayShow[] = ['number', 'bar', 'graph'];

/** Whether an item's source is missing on this PC: a metric with no reading, or a sensor id the hardware list lacks. */
export function sourceMissing(item: PerfOverlayItem, sources: PerfOverlaySources | null): boolean {
  if (!sources) return false;
  if (item.sensor !== undefined) return findSensor(sources, item.sensor) === null;
  const metric = allMetricSources(sources).find(m => m.metric === item.metric);
  return metric ? !metric.available : false;
}

export function hexToRgba(hex: string, alphaPercent: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return `rgba(0, 0, 0, ${Math.min(100, Math.max(0, alphaPercent)) / 100})`;
  const n = parseInt(m[1]!, 16);
  const a = Math.min(100, Math.max(0, alphaPercent)) / 100;
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

/** Whether a name is already shown by another preset, ignoring case and edges. `otherNames` are the names the other presets display. */
export function presetNameTaken(otherNames: readonly string[], name: string): boolean {
  const key = name.trim().toLowerCase();
  if (!key) return false;
  return otherNames.some(n => n.trim().toLowerCase() === key);
}

/** The native overlay ignores the horizontal offset for a centered anchor. */
export const usesHorizontalOffset = (corner: PerfOverlayCorner): boolean => !corner.endsWith('center');

const ANCHOR_COLUMNS = 3;

/** The anchor an arrow key moves to on the picker's grid, staying put at an edge. Other keys return null. */
export function nextAnchor(corner: PerfOverlayCorner, key: string): PerfOverlayCorner | null {
  const at = PERF_OVERLAY_CORNERS.findIndex(c => c.value === corner);
  if (at === -1) return null;
  const col = at % ANCHOR_COLUMNS;
  let target = at;
  if (key === 'ArrowRight' && col < ANCHOR_COLUMNS - 1) target = at + 1;
  else if (key === 'ArrowLeft' && col > 0) target = at - 1;
  else if (key === 'ArrowDown' && at + ANCHOR_COLUMNS < PERF_OVERLAY_CORNERS.length) target = at + ANCHOR_COLUMNS;
  else if (key === 'ArrowUp' && at - ANCHOR_COLUMNS >= 0) target = at - ANCHOR_COLUMNS;
  else if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(key)) return null;
  return PERF_OVERLAY_CORNERS[target]!.value;
}
