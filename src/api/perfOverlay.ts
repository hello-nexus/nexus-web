import { authFetchWithStatus, fetchService, postService } from './service';

export type PerfOverlayCorner =
  | 'top-left' | 'top-center' | 'top-right'
  | 'bottom-left' | 'bottom-center' | 'bottom-right';

export type PerfOverlayLayout = 'stacked' | 'strip';
export type PerfOverlayShow = 'number' | 'graph' | 'bar';
export type PerfOverlayGraphSize = 'small' | 'medium' | 'large';

export interface PerfOverlayItem {
  /** Catalog id, e.g. `gpu.load`. */
  id: string;
  show: PerfOverlayShow;
  /** Null uses the overlay's value color. */
  color: string | null;
  /** Shown on the overlay. `items` holds every catalog id in the user's order; only the `on` ones are drawn. */
  on: boolean;
}

export interface PerfOverlayCatalogEntry {
  id: string;
  group: string;
  /** Allowed modes; the first is the default. */
  modes: PerfOverlayShow[];
  /** False when this PC's sensors cannot supply the metric. */
  available: boolean;
}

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
  /** The effective look: a built-in's stored edits if it has any, else its own; a saved preset's current look. Only the `on` items. */
  config: PerfOverlayLook;
  /** Built-ins only: the user's edits differ from the built-in look, so Reset to defaults has something to undo. */
  customized?: boolean;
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

export interface PerfOverlayState extends PerfOverlaySettings {
  supported: boolean;
  captureExclusionSupported: boolean;
  catalog: PerfOverlayCatalogEntry[];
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

/** Drops a built-in's stored edits; if it is the selected preset its built-in look applies again. Built-in ids only. */
export const resetPerfOverlayPreset = (id: string) =>
  presetRequest('POST', `/perf-overlay/presets/${encodeURIComponent(id)}/reset`);
