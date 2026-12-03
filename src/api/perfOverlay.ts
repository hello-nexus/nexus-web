import { fetchService, postService } from './service';

export type PerfOverlayShow = 'games' | 'always';
export type PerfOverlayCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
export type PerfOverlayHotkeyStatus = '' | 'ok' | 'in-use' | 'failed';
export type PerfOverlayInterval = 250 | 500 | 1000;

export interface PerfOverlaySettings {
  enabled: boolean;
  hidden: boolean;
  show: PerfOverlayShow;
  corner: PerfOverlayCorner;
  /** Empty means automatic: the display the game is on, else the primary. */
  displayId: string;
  scalePercent: number;
  showGpu: boolean;
  showCpu: boolean;
  showRam: boolean;
  showFps: boolean;
  showFrametime: boolean;
  showClock: boolean;
  showPower: boolean;
  plate: boolean;
  hideFromCapture: boolean;
  intervalMs: PerfOverlayInterval;
}

export interface PerfOverlayState extends PerfOverlaySettings {
  supported: boolean;
  captureExclusionSupported: boolean;
  hotkeyStatus: PerfOverlayHotkeyStatus;
}

export type PerfOverlayPatch = Partial<PerfOverlaySettings>;

export const fetchPerfOverlay = () => fetchService<PerfOverlayState>('/perf-overlay');

export const patchPerfOverlay = (patch: PerfOverlayPatch) => postService<PerfOverlayState>('/perf-overlay', patch);

/** Renews (true) or ends (false) the service's short live-preview lease. */
export const setPerfOverlayPreview = (active: boolean) =>
  postService<unknown>('/perf-overlay/preview', { active });
