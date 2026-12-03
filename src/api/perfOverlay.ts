import { deleteService, fetchService, patchService, postService } from './service';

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
  /** Percent, 0-100. */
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
  config: PerfOverlayLook;
}

export interface PerfOverlaySettings extends PerfOverlayLook {
  enabled: boolean;
  /** Empty means automatic: the display the game is on, else the primary. */
  displayId: string;
  hideFromCapture: boolean;
  corner: PerfOverlayCorner;
  /** Pixels inward from the anchored edges at 100% scale, 0-400. */
  offsetX: number;
  offsetY: number;
  scalePercent: number;
  /** Id of the last applied preset, or `custom`. */
  preset: string;
  presetModified: boolean;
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

export type PerfOverlayPatch =
  Partial<Omit<PerfOverlaySettings, 'presetModified'>> & { resetPreset?: boolean };

export const PERF_OVERLAY_PRESET_CAP = 20;
export const PERF_OVERLAY_PRESET_NAME_MAX = 40;

export const fetchPerfOverlay = () => fetchService<PerfOverlayState>('/perf-overlay');

export const patchPerfOverlay = (patch: PerfOverlayPatch) => postService<PerfOverlayState>('/perf-overlay', patch);

export const savePerfOverlayPreset = (name: string) =>
  postService<PerfOverlayState>('/perf-overlay/presets', { name });

export const renamePerfOverlayPreset = (id: string, name: string) =>
  patchService<PerfOverlayState>(`/perf-overlay/presets/${encodeURIComponent(id)}`, { name });

export const deletePerfOverlayPreset = (id: string) =>
  deleteService<PerfOverlayState>(`/perf-overlay/presets/${encodeURIComponent(id)}`);
