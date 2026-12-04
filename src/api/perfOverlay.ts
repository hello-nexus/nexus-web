import { fetchService, postService } from './service';

export type PerfOverlayCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

export interface PerfOverlaySettings {
  enabled: boolean;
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
}

export interface PerfOverlayState extends PerfOverlaySettings {
  supported: boolean;
  captureExclusionSupported: boolean;
}

export type PerfOverlayPatch = Partial<PerfOverlaySettings>;

export const fetchPerfOverlay = () => fetchService<PerfOverlayState>('/perf-overlay');

export const patchPerfOverlay = (patch: PerfOverlayPatch) => postService<PerfOverlayState>('/perf-overlay', patch);
