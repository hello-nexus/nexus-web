import type {
  PerfOverlayCatalogEntry, PerfOverlayCorner, PerfOverlayItem, PerfOverlayLook, PerfOverlayPatch,
  PerfOverlayPreset, PerfOverlayShow, PerfOverlayState,
} from '../../../api/perfOverlay';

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

/** The short row tag the overlay itself draws for a group. */
const GROUP_TAG_KEYS: Record<string, string> = {
  fps: 'settings.perfOverlay.metric.fps',
  gpu: 'settings.perfOverlay.metric.gpu',
  cpu: 'settings.perfOverlay.metric.cpu',
  memory: 'settings.perfOverlay.metric.ram',
  system: 'settings.perfOverlay.group.system',
};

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
  'ram.used': 'settings.perfOverlay.item.ram.used',
  'system.time': 'settings.perfOverlay.item.system.time',
};

const PRESET_NAME_KEYS: Record<string, string> = {
  fps: 'settings.perfOverlay.preset.fps',
  frames: 'settings.perfOverlay.preset.frames',
  strip: 'settings.perfOverlay.preset.strip',
  standard: 'settings.perfOverlay.preset.standard',
  detailed: 'settings.perfOverlay.preset.detailed',
  custom: 'settings.perfOverlay.preset.custom',
};

const MODE_LABEL_KEYS: Record<PerfOverlayShow, string> = {
  number: 'settings.perfOverlay.mode.number',
  graph: 'settings.perfOverlay.mode.graph',
  bar: 'settings.perfOverlay.mode.bar',
};

/** Null for an id this build has no string for; the caller falls back to the raw id. */
export const groupTagKey = (group: string): string | null => GROUP_TAG_KEYS[group] ?? null;
export const itemLabelKey = (id: string): string | null => ITEM_LABEL_KEYS[id] ?? null;
export const presetNameKey = (id: string): string | null => PRESET_NAME_KEYS[id] ?? null;
export const modeLabelKey = (mode: PerfOverlayShow): string => MODE_LABEL_KEYS[mode];

/** The fields a preset covers; the order matches the contract. */
export const PRESET_FIELDS = [
  'layout', 'items', 'valueColor', 'labelColor', 'outline', 'plate', 'plateOpacity', 'plateColor',
  'thresholdColors', 'graphSize',
] as const satisfies ReadonlyArray<keyof PerfOverlayLook>;

export function presetFieldsOf(look: PerfOverlayLook): PerfOverlayLook {
  return {
    layout: look.layout, items: look.items, valueColor: look.valueColor, labelColor: look.labelColor,
    outline: look.outline, plate: look.plate, plateOpacity: look.plateOpacity, plateColor: look.plateColor,
    thresholdColors: look.thresholdColors, graphSize: look.graphSize,
  };
}

/** Turns one metric on or off in place; the list always holds every catalog item, so nothing is added or removed. */
export function toggleItem(items: readonly PerfOverlayItem[], id: string, on: boolean): PerfOverlayItem[] {
  return items.map(i => (i.id === id ? { ...i, on } : i));
}

/** The items the overlay draws: the `on` ones, in order. */
export const shownItems = (items: readonly PerfOverlayItem[]): PerfOverlayItem[] => items.filter(i => i.on);

/** A preset's items as the full list the service holds: its own on items in its order, then every other catalog item off. */
export function fullItemsFromPreset(
  presetItems: readonly PerfOverlayItem[], catalog: readonly PerfOverlayCatalogEntry[],
): PerfOverlayItem[] {
  const on = presetItems.filter(i => i.on !== false).map(i => ({ ...i, on: true }));
  const taken = new Set(on.map(i => i.id));
  const rest = catalog
    .filter(e => !taken.has(e.id))
    .map((e): PerfOverlayItem => ({ id: e.id, show: e.modes[0] ?? 'number', color: null, on: false }));
  return [...on, ...rest];
}

export function setItemMode(items: readonly PerfOverlayItem[], id: string, show: PerfOverlayShow): PerfOverlayItem[] {
  return items.map(i => (i.id === id ? { ...i, show } : i));
}

export function setItemColor(items: readonly PerfOverlayItem[], id: string, color: string | null): PerfOverlayItem[] {
  return items.map(i => (i.id === id ? { ...i, color } : i));
}

/** Items in the given id order; an id with no item is skipped, an item missing from `order` keeps its place at the end. */
export function reorderItems(items: readonly PerfOverlayItem[], order: readonly string[]): PerfOverlayItem[] {
  const byId = new Map(items.map(i => [i.id, i]));
  const out: PerfOverlayItem[] = [];
  for (const id of order) {
    const it = byId.get(id);
    if (it) { out.push(it); byId.delete(id); }
  }
  return [...out, ...byId.values()];
}

/** The modes a row offers, in a fixed order: the catalog's allowed ones, with a stored mode that fell outside them kept so it still reads as selected. */
export function modesFor(entry: PerfOverlayCatalogEntry | undefined, current: PerfOverlayShow): PerfOverlayShow[] {
  const modes = entry?.modes ?? [current];
  const all = modes.includes(current) ? modes : [current, ...modes];
  return MODE_ORDER.filter(m => all.includes(m));
}

/** The order modes are always offered in, whatever order the catalog lists them. */
const MODE_ORDER: readonly PerfOverlayShow[] = ['number', 'bar', 'graph'];

export function builtInFirst(presets: readonly PerfOverlayPreset[]): PerfOverlayPreset[] {
  return [...presets.filter(p => p.builtIn), ...presets.filter(p => !p.builtIn)];
}

const sameItems = (a: readonly PerfOverlayItem[], b: readonly PerfOverlayItem[]) =>
  a.length === b.length && a.every((x, i) => x.id === b[i]!.id && x.show === b[i]!.show && x.color === b[i]!.color);

/** Whether the overlay's covered fields differ from a preset's config. Only the items that are on count, so moving an off item is no edit. */
export function differsFromPreset(state: PerfOverlayLook, config: PerfOverlayLook): boolean {
  return PRESET_FIELDS.some(f => (f === 'items' ? !sameItems(shownItems(state.items), shownItems(config.items)) : state[f] !== config[f]));
}

/**
 * The state a patch will produce, before the service answers, so a control moves at once. The service's reply replaces it;
 * a preset change is the one case it computes, so the local guess only mirrors the contract.
 */
export function applyPatchLocally(state: PerfOverlayState, patch: PerfOverlayPatch): PerfOverlayState {
  const { resetPreset, ...fields } = patch;
  let next: PerfOverlayState = { ...state, ...fields };
  const target = fields.preset ?? (resetPreset ? state.preset : null);
  if (target !== null) {
    const preset = state.presets.find(p => p.id === target);
    if (preset) {
      next = { ...next, ...preset.config, items: fullItemsFromPreset(preset.config.items, state.catalog), preset: preset.id, presetModified: false };
    }
    return next;
  }
  const touched = PRESET_FIELDS.some(f => f in fields);
  if (touched) {
    const current = state.presets.find(p => p.id === state.preset);
    next.presetModified = current ? differsFromPreset(next, current.config) : false;
  }
  return next;
}

export function hexToRgba(hex: string, alphaPercent: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return `rgba(0, 0, 0, ${Math.min(100, Math.max(0, alphaPercent)) / 100})`;
  const n = parseInt(m[1]!, 16);
  const a = Math.min(100, Math.max(0, alphaPercent)) / 100;
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

/** A preset name checked against the user's own presets and the localized built-in names, ignoring case and edges. */
export function presetNameTaken(
  presets: readonly PerfOverlayPreset[], name: string, builtInNames: readonly string[], excludeId?: string,
): boolean {
  const key = name.trim().toLowerCase();
  if (!key) return false;
  if (builtInNames.some(n => n.trim().toLowerCase() === key)) return true;
  return presets.some(p => !p.builtIn && p.id !== excludeId && (p.name ?? '').trim().toLowerCase() === key);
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
