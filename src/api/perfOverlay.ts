import { authFetchWithStatus, fetchService, postService } from './service';

export type PerfOverlayCorner =
  | 'top-left' | 'top-center' | 'top-right'
  | 'bottom-left' | 'bottom-center' | 'bottom-right';

export type PerfOverlayMode = 'off' | 'always' | 'games';
export type PerfOverlayLayout = 'stacked' | 'strip';
export type PerfOverlayShow = 'number' | 'graph' | 'bar';
export type PerfOverlayGraphSize = 'small' | 'medium' | 'large';

/**
 * What an item draws: a `metric` the service resolves on its own, a hardware `sensor` id, or both, where the
 * sensor overrides the metric and the metric is the Auto fallback. A null `sensor` clears the override.
 */
export interface PerfOverlayItem {
  /** A stable short row id. */
  id: string;
  /** The line label, up to 6 characters (empty for an unlabeled line). Consecutive items with the same label share a line. */
  label: string;
  /** A metric id: frame stats, cores, or an auto-resolved hardware metric such as `gpu.temp`. */
  metric?: string;
  /** A hardware sensor id, from any hardware; it wins over `metric`. Null or absent means the metric alone. */
  sensor?: string | null;
  show: PerfOverlayShow;
  /** Omitted (or null) uses the overlay's value color. */
  color?: string | null;
}

/** A metric the picker offers: a frame stat or an auto-resolved hardware metric. */
export interface PerfOverlayMetricSource {
  /** The metric id an item carries. */
  metric: string;
  name: string;
  group: string;
  unit: string;
  /** Allowed modes; the first is the default. */
  modes: PerfOverlayShow[];
  /** False when this PC cannot supply the metric. */
  available: boolean;
  /** For a smart metric, the sensor it resolves to right now, so Auto is never a mystery. */
  resolvedName?: string | null;
}

/** A hardware sensor the picker offers. */
export interface PerfOverlaySensorSource {
  id: string;
  name: string;
  /** Temperature, Load, Clock, Power, Fan, Voltage, Data, SmallData, Throughput, Rate, Flow, Frequency, Control, Level... */
  type: string;
  unit: string;
  modes: PerfOverlayShow[];
  /** The sensor's parent name (a drive's mount); absent from an older service. */
  parent?: string;
}

/** One piece of hardware and its sensors; the picker groups by it. */
export interface PerfOverlayHardwareSource {
  id: string;
  name: string;
  /** cpu, gpu, memory, motherboard, storage, network, controller... */
  kind: string;
  /** The short group a new item's label starts with: GPU, CPU, RAM, MB, DISK, NET, else the first 6 characters of the name. */
  group: string;
  sensors: PerfOverlaySensorSource[];
}

export interface PerfOverlaySources {
  frame: PerfOverlayMetricSource[];
  metrics: PerfOverlayMetricSource[];
  hardware: PerfOverlayHardwareSource[];
}

/** The most items the overlay holds. */
export const PERF_OVERLAY_ITEM_CAP = 32;
export const PERF_OVERLAY_LABEL_MAX = 6;

/** The fields a preset covers. Everything else on the overlay belongs to the user. */
export interface PerfOverlayLook {
  layout: PerfOverlayLayout;
  items: PerfOverlayItem[];
  valueColor: string;
  labelColor: string;
  outline: boolean;
  /** Opacity of the dark backing plate, as a percent. Zero draws no plate. */
  plateOpacity: number;
  thresholdColors: boolean;
  graphSize: PerfOverlayGraphSize;
}

export interface PerfOverlayPreset {
  /** A built-in id (`fps`, `frames`, ...) or `u-<guid>` for a saved one. */
  id: string;
  builtIn: boolean;
  /** Omitted for a built-in the user has not renamed: the web localizes its name from the id. */
  name?: string;
  /** The effective look: a built-in's stored edits if it has any, else its own; a saved preset's current look. */
  config: PerfOverlayLook;
}

export interface PerfOverlaySettings extends PerfOverlayLook {
  mode: PerfOverlayMode;
  /** Empty means automatic: the display the game is on, else the primary. */
  displayId: string;
  hideFromCapture: boolean;
  corner: PerfOverlayCorner;
  /** Percent, 0 to 100, of a quarter of the display's width (X) or height (Y), inward from the anchored edges. */
  offsetX: number;
  offsetY: number;
  scalePercent: number;
  /** Id of the selected preset. Look edits go into it. */
  preset: string;
}

export type PerfOverlayPart = 'data' | 'look' | 'position';
export type PerfOverlayResettable = Record<PerfOverlayPart, boolean>;

export interface PerfOverlayState extends PerfOverlaySettings {
  supported: boolean;
  captureExclusionSupported: boolean;
  /** Per part: true only when it differs from its defaults, so Reset to defaults has something to undo. */
  resettable: PerfOverlayResettable;
  presets: PerfOverlayPreset[];
  /** Present on a refused write. */
  error?: boolean;
  msg?: string;
}

export type PerfOverlayPatch = Partial<PerfOverlaySettings>;

export const PERF_OVERLAY_PRESET_CAP = 20;
export const PERF_OVERLAY_PRESET_NAME_MAX = 40;

/** The service may send a null label for an unlabeled line; the web carries an empty string. */
export function withLabels(state: PerfOverlayState | null): PerfOverlayState | null {
  if (!state || !Array.isArray(state.items)) return state;
  const fix = (items: PerfOverlayItem[]) => items.map(i => (typeof i.label === 'string' ? i : { ...i, label: '' }));
  return {
    ...state,
    items: fix(state.items),
    presets: (state.presets ?? []).map(p => ({ ...p, config: { ...p.config, items: fix(p.config.items ?? []) } })),
  };
}

export const fetchPerfOverlay = () => fetchService<PerfOverlayState>('/perf-overlay').then(withLabels);

/**
 * The editing lease: true while the customization modal is open and visible, so the overlay draws every item.
 * `client` names the holder (one id per modal open); the lease expires without a heartbeat.
 */
export const setPerfOverlayEditing = (editing: boolean, client: string, keepalive = false) =>
  authFetchWithStatus('/perf-overlay/editing', { method: 'POST', body: { editing, client }, ...(keepalive ? { keepalive: true } : {}) });

export const patchPerfOverlay = (patch: PerfOverlayPatch) => postService<PerfOverlayState>('/perf-overlay', patch).then(withLabels);

/** How a saved-preset write ended; the cap, a bad name and a missing preset each have their own status. */
export type PerfOverlayPresetResult =
  | { kind: 'ok'; state: PerfOverlayState }
  | { kind: 'cap' | 'badName' | 'gone' | 'failed' };

export function presetResultFromStatus(status: number, state: PerfOverlayState | null): PerfOverlayPresetResult {
  if (status >= 200 && status < 300 && state && state.error !== true) return { kind: 'ok', state };
  if (status === 409) return { kind: 'cap' };
  if (status === 400) return { kind: 'badName' };
  if (status === 404) return { kind: 'gone' };
  return { kind: 'failed' };
}

async function presetRequest(method: 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<PerfOverlayPresetResult> {
  const { response, status } = await authFetchWithStatus(path, { method, ...(body !== undefined ? { body } : {}) });
  let state: PerfOverlayState | null = null;
  if (response && status >= 200 && status < 300) {
    state = withLabels(await response.json().catch(() => null) as PerfOverlayState | null);
  }
  return presetResultFromStatus(status, state);
}

export const savePerfOverlayPreset = (name: string) => presetRequest('POST', '/perf-overlay/presets', { name });

export const renamePerfOverlayPreset = (id: string, name: string) =>
  presetRequest('PATCH', `/perf-overlay/presets/${encodeURIComponent(id)}`, { name });

export const deletePerfOverlayPreset = (id: string) =>
  presetRequest('DELETE', `/perf-overlay/presets/${encodeURIComponent(id)}`);

/** `data` and `look` restore the selected built-in preset's own values (409 for a saved preset); `position` restores the global defaults. */
export const resetPerfOverlayPart = (part: PerfOverlayPart) =>
  presetRequest('POST', '/perf-overlay/reset', { part });

export const fetchPerfOverlaySources = () => fetchService<PerfOverlaySources>('/perf-overlay/sources');
