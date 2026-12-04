import { authFetchWithStatus, fetchService, postService } from './service';

export type PerfOverlayCorner =
  | 'top-left' | 'top-center' | 'top-right'
  | 'bottom-left' | 'bottom-center' | 'bottom-right';

export type PerfOverlayLayout = 'stacked' | 'strip';
export type PerfOverlayShow = 'number' | 'graph' | 'bar';
export type PerfOverlayGraphSize = 'small' | 'medium' | 'large';

/** What an item draws: exactly one of `metric` (a metric the service resolves) or `sensor` (a hardware sensor id). */
export interface PerfOverlayItem {
  /** A stable short row id. */
  id: string;
  /** The line label, 1-6 characters. Consecutive items with the same label share a line. */
  label: string;
  /** A metric id: frame stats, cores, or an auto-resolved hardware metric such as `gpu.temp`. */
  metric?: string;
  /** A hardware sensor id, from any hardware. */
  sensor?: string;
  show: PerfOverlayShow;
  /** Null uses the overlay's value color. */
  color: string | null;
}

/** A metric the picker offers. */
export interface PerfOverlayMetricSource {
  id: string;
  group: string;
  /** Allowed modes; the first is the default. */
  modes: PerfOverlayShow[];
  /** The sensor an auto metric resolves to right now, so Auto is never a mystery. Absent for frame stats. */
  resolvedName?: string | null;
  /** False when this PC cannot supply the metric. */
  available: boolean;
}

/** A hardware sensor the picker offers. */
export interface PerfOverlaySensorSource {
  id: string;
  name: string;
  /** Temperature, Load, Clock, Power, Fan, Voltage, Data, SmallData, Throughput, Flow, Frequency, Control, Level... */
  type: string;
  /** The hardware's display name; the picker groups by it. */
  hardware: string;
  /** The hardware kind: cpu, gpu, memory, motherboard, storage, network, controller... */
  hardwareType: string;
  unit: string;
  modes: PerfOverlayShow[];
}

export interface PerfOverlaySources {
  metrics: PerfOverlayMetricSource[];
  sensors: PerfOverlaySensorSource[];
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
  plate: boolean;
  /** Percent. */
  plateOpacity: number;
  plateColor: string;
  thresholdColors: boolean;
  graphSize: PerfOverlayGraphSize;
}

export interface PerfOverlayPreset {
  /** A built-in id (`fps`, `frames`, ...) or `u-<guid>` for a saved one. */
  id: string;
  builtIn: boolean;
  /** Null for a built-in: the web localizes its name from the id. */
  name: string | null;
  /** The effective look: a built-in's stored edits if it has any, else its own; a saved preset's current look. */
  config: PerfOverlayLook;
}

export interface PerfOverlaySettings extends PerfOverlayLook {
  enabled: boolean;
  /** Empty means automatic: the display the game is on, else the primary. */
  displayId: string;
  hideFromCapture: boolean;
  corner: PerfOverlayCorner;
  /** Pixels inward from the anchored edges at full scale. */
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

export const fetchPerfOverlay = () => fetchService<PerfOverlayState>('/perf-overlay');

/**
 * The editing lease: true while the customization modal is open and visible, so the overlay draws every item.
 * `client` names the holder (one id per modal open); the lease expires without a heartbeat.
 */
export const setPerfOverlayEditing = (editing: boolean, client: string, keepalive = false) =>
  authFetchWithStatus('/perf-overlay/editing', { method: 'POST', body: { editing, client }, ...(keepalive ? { keepalive: true } : {}) });

export const patchPerfOverlay = (patch: PerfOverlayPatch) => postService<PerfOverlayState>('/perf-overlay', patch);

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
    state = await response.json().catch(() => null) as PerfOverlayState | null;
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
